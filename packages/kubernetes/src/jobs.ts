import type { V1Job, V1Pod } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError, mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { JOB_CONTAINER, MANAGED_BY, MANAGED_BY_LABEL, jobManifest, jobNameOf } from "./job-manifest.ts"
import type {
    JobListOptions,
    JobLogOptions,
    JobLogs,
    JobPage,
    JobRef,
    JobSpec,
    JobStatus,
    JobWaitOptions,
    JobWatchHandler,
    JobWatchOptions,
    KubernetesJobWatch,
} from "./job-spec.ts"
import { isFinished, jobStatusOf } from "./job-status.ts"
import { DEFAULT_WATCH_BACKOFF_INITIAL_MS, DEFAULT_WATCH_BACKOFF_MAX_MS, DEFAULT_WATCH_TIMEOUT_SECONDS, JobWatcher, asJob, jobsPath } from "./job-watch.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsLabel, requireSelector, requireWhole } from "./policy.ts"

/** The lines `logs` returns when the call names none. */
export const DEFAULT_LOG_TAIL_LINES = 1_000
/** The bytes `logs` returns when the call names none. */
export const DEFAULT_LOG_LIMIT_BYTES = 1_048_576
/** The most bytes one `logs` call may ask for. */
export const MAX_LOG_LIMIT_BYTES = 10_485_760
/** The Jobs one `list` page holds when the call names no limit. */
export const DEFAULT_LIST_LIMIT = 100

/** The label the Job controller puts on every pod of a Job. */
const JOB_NAME_LABEL = "job-name"

/** Cuts a text to at most `limit` UTF-8 bytes without splitting a character. */
export const cutToBytes = (text: string, limit: number): string => {
    const bytes = Buffer.from(text, "utf8")
    if (bytes.byteLength <= limit) return text
    let end = limit
    while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1
    return bytes.subarray(0, end).toString("utf8")
}

/** How one watch of `wait` ended: the Job finished, was deleted, the wait timed out, or the stream was lost (and polling takes over). */
type WaitOutcome =
    | { readonly kind: "finished"; readonly status: JobStatus }
    | { readonly kind: "removed" }
    | { readonly kind: "timeout"; readonly status: JobStatus }
    | { readonly kind: "lost"; readonly status: JobStatus }

const newest = (pods: readonly V1Pod[]): V1Pod | null =>
    pods.reduce<V1Pod | null>((best, pod) => {
        if (best === null) return pod
        return (pod.metadata?.creationTimestamp?.getTime() ?? 0) > (best.metadata?.creationTimestamp?.getTime() ?? 0) ? pod : best
    }, null)

/**
 * One-off Jobs in the module's namespace: `run` creates one from a checked spec with the secure defaults, `status` reads where it is,
 * `wait` watches it (polling when no watch can be had) until it ends, `logs` reads its pod's log within limits, `cancel` deletes it with
 * its pods, `list` pages through the Jobs this package created and `watch` streams their changes. Every failure rejects with a
 * `KubernetesError`. The module stops every watch when it is destroyed.
 */
export class KubernetesJobs {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings
    readonly #watches = new Set<KubernetesJobWatch>()

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    /** Creates the Job of a spec; the spec is checked first and nothing is sent when it breaks a rule. */
    async run(spec: JobSpec): Promise<JobRef> {
        const namespace = this.#settings.namespace
        const name = jobNameOf(spec.namePrefix)
        const body = jobManifest(spec, name, namespace)
        const created = await this.#call("jobs.create", { name }, this.#apis.batch.createNamespacedJob({ namespace, body }))
        return { name: created.metadata?.name ?? name, namespace }
    }

    /** The state of a Job; a Job that does not exist rejects with `KUBERNETES_NOT_FOUND`. */
    async status(name: string): Promise<JobStatus> {
        return jobStatusOf(await this.#read(name), this.#settings.namespace)
    }

    /**
     * Waits until a Job succeeds or fails and answers its final status (a failed Job resolves; read `phase`). It reads the Job, then watches
     * that one Job from the read's resource version; when the stream cannot be opened or ends first, it polls every `pollIntervalMs`.
     * Past `timeoutMs` it rejects with `KUBERNETES_WAIT_TIMEOUT`; a Job deleted meanwhile rejects with `KUBERNETES_NOT_FOUND`.
     */
    async wait(name: string, options: JobWaitOptions): Promise<JobStatus> {
        requireWhole("timeoutMs", options.timeoutMs, 1, 86_400_000)
        const clock = this.#settings.clock
        const deadline = clock.now().getTime() + options.timeoutMs
        let watched = false
        for (;;) {
            const job = await this.#read(name)
            let status = jobStatusOf(job, this.#settings.namespace)
            if (isFinished(status)) return status
            const before = deadline - clock.now().getTime()
            if (!watched && before > 0) {
                watched = true
                const outcome = await this.#watchOne(name, job, before)
                if (outcome.kind === "finished") return outcome.status
                if (outcome.kind === "removed") throw new KubernetesError(KUBERNETES_ERROR_CODES.NotFound, { detail: "the Job was deleted while waiting", context: { operation: "jobs.wait", namespace: this.#settings.namespace, name } })
                status = outcome.status
                if (outcome.kind === "timeout") throw this.#waitTimeout(name, options.timeoutMs, status)
            }
            const left = deadline - clock.now().getTime()
            if (left <= 0) throw this.#waitTimeout(name, options.timeoutMs, status)
            await clock.sleep(Math.min(this.#settings.pollIntervalMs, left))
        }
    }

    /**
     * Watches the Jobs this package created in the namespace, narrowed by `labelSelector`, and calls `handler` per event: first every Job
     * the initial list holds (`added`, then `finished` for one already finished), then each change from the list's resource version on.
     * Resolves once the first list has answered and the stream is asked for; a first list refused for good (`KUBERNETES_OFF`,
     * `KUBERNETES_FORBIDDEN`, a bad selector) rejects, any later failure is retried with backoff and reported through `onError`.
     * Delivery is at least once: a consumer dedupes, and keeps a periodic reconcile by `list` as the safety net.
     */
    async watch(options: JobWatchOptions, handler: JobWatchHandler): Promise<KubernetesJobWatch> {
        const own = `${MANAGED_BY_LABEL}=${MANAGED_BY}`
        const labelSelector = options.labelSelector === undefined ? own : `${own},${requireSelector(options.labelSelector)}`
        const timeoutSeconds = requireWhole("timeoutSeconds", options.timeoutSeconds ?? DEFAULT_WATCH_TIMEOUT_SECONDS, 1, 3_600)
        const initialMs = requireWhole("backoff.initialMs", options.backoff?.initialMs ?? DEFAULT_WATCH_BACKOFF_INITIAL_MS, 1, 600_000)
        const maxMs = requireWhole("backoff.maxMs", options.backoff?.maxMs ?? Math.max(DEFAULT_WATCH_BACKOFF_MAX_MS, initialMs), initialMs, 3_600_000)
        const watcher: JobWatcher = new JobWatcher(this.#apis, this.#settings, {
            labelSelector,
            timeoutSeconds,
            initialMs,
            maxMs,
            handler,
            onError: options.onError,
            onStop: () => {
                this.#watches.delete(handle)
            },
        })
        const handle: KubernetesJobWatch = Object.freeze({ state: () => watcher.state(), stop: () => watcher.stop() })
        this.#watches.add(handle)
        try {
            await watcher.start()
        } catch (error) {
            await watcher.stop()
            throw error
        }
        return handle
    }

    /** Stops every watch this service started; Nest calls it when the module is destroyed (on `app.close()`). */
    async onModuleDestroy(): Promise<void> {
        await Promise.all([...this.#watches].map((watch) => watch.stop()))
    }

    /** The log of the Job's newest pod, at most `tailLines` lines and `limitBytes` bytes; a Job with no pod yet rejects with `KUBERNETES_NOT_FOUND`. */
    async logs(name: string, options: JobLogOptions = {}): Promise<JobLogs> {
        requireDnsLabel("name", name)
        const tailLines = requireWhole("tailLines", options.tailLines ?? DEFAULT_LOG_TAIL_LINES, 1, 10_000)
        const limitBytes = requireWhole("limitBytes", options.limitBytes ?? DEFAULT_LOG_LIMIT_BYTES, 1, MAX_LOG_LIMIT_BYTES)
        const namespace = this.#settings.namespace
        const pods = await this.#call("pods.list", { name }, this.#apis.core.listNamespacedPod({ namespace, labelSelector: `${JOB_NAME_LABEL}=${name}` }))
        const pod = newest(pods.items)?.metadata?.name
        if (pod === undefined) throw new KubernetesError(KUBERNETES_ERROR_CODES.NotFound, { detail: "the Job has no pod yet", context: { operation: "pods.log", name } })
        const text = await this.#call("pods.log", { name, pod }, this.#apis.core.readNamespacedPodLog({ name: pod, namespace, container: JOB_CONTAINER, tailLines, limitBytes }))
        return { pod, text: cutToBytes(text, limitBytes) }
    }

    /** Deletes a Job and, in the foreground, its pods; answers false when there was no such Job. */
    async cancel(name: string): Promise<boolean> {
        requireDnsLabel("name", name)
        const namespace = this.#settings.namespace
        try {
            await this.#call("jobs.delete", { name }, this.#apis.batch.deleteNamespacedJob({ name, namespace, propagationPolicy: "Foreground" }))
            return true
        } catch (error) {
            if (error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.NotFound) return false
            throw error
        }
    }

    /** One page of the Jobs this package created in the namespace, narrowed by `labelSelector`. */
    async list(options: JobListOptions = {}): Promise<JobPage> {
        const namespace = this.#settings.namespace
        const own = `${MANAGED_BY_LABEL}=${MANAGED_BY}`
        const labelSelector = options.labelSelector === undefined ? own : `${own},${requireSelector(options.labelSelector)}`
        const limit = requireWhole("limit", options.limit ?? DEFAULT_LIST_LIMIT, 1, 500)
        const page = await this.#call(
            "jobs.list",
            {},
            this.#apis.batch.listNamespacedJob({ namespace, labelSelector, limit, ...(options.continueFrom === undefined ? {} : { _continue: options.continueFrom }) }),
        )
        const next = page.metadata?._continue
        return { items: page.items.map((job) => jobStatusOf(job, namespace)), next: next === undefined || next === "" ? null : next }
    }

    async #read(name: string): Promise<V1Job> {
        requireDnsLabel("name", name)
        const namespace = this.#settings.namespace
        return this.#call("jobs.read", { name }, this.#apis.batch.readNamespacedJob({ name, namespace }))
    }

    #waitTimeout(name: string, timeoutMs: number, status: JobStatus): KubernetesError {
        return new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, { detail: `the Job did not finish within ${String(timeoutMs)} ms`, context: { operation: "jobs.wait", name, phase: status.phase } })
    }

    /** One stream of one Job (`metadata.name=<name>`) from the resource version of its read, until it ends, the Job ends, or `milliseconds` pass. */
    #watchOne(name: string, job: V1Job, milliseconds: number): Promise<WaitOutcome> {
        const namespace = this.#settings.namespace
        const resourceVersion = job.metadata?.resourceVersion ?? ""
        let last = jobStatusOf(job, namespace)
        return new Promise<WaitOutcome>((resolve) => {
            let settled = false
            let controller: AbortController | null = null
            let cancel = (): void => undefined
            const settle = (outcome: WaitOutcome): void => {
                if (settled) return
                settled = true
                cancel()
                controller?.abort()
                resolve(outcome)
            }
            cancel = this.#settings.timer.schedule(() => {
                settle({ kind: "timeout", status: last })
            }, milliseconds)
            const query = {
                fieldSelector: `metadata.name=${name}`,
                allowWatchBookmarks: true,
                timeoutSeconds: Math.min(3_600, Math.ceil(milliseconds / 1_000)),
                ...(resourceVersion === "" ? {} : { resourceVersion }),
            }
            const onEvent = (type: string, object: unknown): void => {
                const seen = type === "ERROR" ? null : asJob(object)
                if (type === "ERROR") settle({ kind: "lost", status: last })
                if (seen === null) return
                last = jobStatusOf(seen, namespace)
                if (isFinished(last)) settle({ kind: "finished", status: last })
                else if (type === "DELETED") settle({ kind: "removed" })
            }
            this.#apis.watch.watch(jobsPath(namespace), query, onEvent, () => {
                settle({ kind: "lost", status: last })
            }).then(
                (opened) => {
                    controller = opened
                    if (settled) opened.abort()
                },
                () => {
                    settle({ kind: "lost", status: last })
                },
            )
        })
    }

    async #call<T>(operation: string, context: Readonly<Record<string, unknown>>, call: Promise<T>): Promise<T> {
        try {
            return await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: false, context: { namespace: this.#settings.namespace, ...context } })
        }
    }
}
