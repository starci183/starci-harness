import type { V1Job, V1Pod } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError, isTransient, mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { JOB_CONTAINER, MANAGED_BY, MANAGED_BY_LABEL, SPEC_HASH_ANNOTATION, jobManifest, jobNameOf } from "./job-manifest.ts"
import type {
    JobFollowOptions,
    JobListOptions,
    JobPod,
    JobLogOptions,
    JobLogs,
    JobPage,
    JobRun,
    JobRunOptions,
    JobSpec,
    JobStatus,
    JobWaitOptions,
    JobWatchHandler,
    JobWatchOptions,
    KubernetesJobWatch,
} from "./job-spec.ts"
import { isFinished, jobStatusOf } from "./job-status.ts"
import { DEFAULT_WATCH_BACKOFF_INITIAL_MS, DEFAULT_WATCH_BACKOFF_MAX_MS, DEFAULT_WATCH_TIMEOUT_SECONDS, JobWatcher, asJob, jobsPath } from "./job-watch.ts"
import { followLog } from "./log-lines.ts"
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

/** How long `run` waits for a Job it replaces to be gone when the call names nothing, in milliseconds. */
export const DEFAULT_REPLACE_TIMEOUT_MS = 180_000
/** How long `follow` waits for a Job's pod to start when the call names nothing, in milliseconds. */
export const DEFAULT_WAIT_FOR_POD_MS = 60_000

/** How long the watch of `wait` may say nothing before it is taken for dead and the Job is polled: a link can die without ending the stream. */
export const WAIT_IDLE_MS = 60_000

/** Why a pod that was waited for has not started, as the cluster says it. */
const whyNotStarted = (pod: V1Pod): string => {
    const waiting = pod.status?.containerStatuses?.find((container) => container.state?.waiting?.reason !== undefined)?.state?.waiting
    const unscheduled = pod.status?.conditions?.find((condition) => condition.type === "PodScheduled" && condition.status === "False")
    const reason = waiting?.reason ?? unscheduled?.reason
    if (reason === undefined) return `the pod is ${pod.status?.phase ?? "Unknown"}`
    const message = (waiting?.message ?? unscheduled?.message ?? "").replace(/\s+/gu, " ").trim().slice(0, 500)
    return message === "" ? reason : `${reason}: ${message}`
}

/** The container whose log and exit code speak for a pod: its first, `job` in the Jobs this package creates. */
const containerOf = (pod: V1Pod): string => pod.spec?.containers[0]?.name ?? JOB_CONTAINER

const jobPodOf = (pod: V1Pod): JobPod => {
    const name = containerOf(pod)
    const state = pod.status?.containerStatuses?.find((container) => container.name === name)?.state
    return { name: pod.metadata?.name ?? "", phase: pod.status?.phase ?? "Unknown", running: state?.running !== undefined, exitCode: state?.terminated?.exitCode ?? null }
}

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

    /**
     * Creates the Job of a spec; the spec is checked first and nothing is sent when it breaks a rule. Under a fixed `name` a Job of the
     * same spec that runs or succeeded is followed (`created: false`), a failed one is refused or replaced (`whenFailed`), and another
     * spec under that name is refused with `KUBERNETES_CONFLICT`. A finished Job is gone after its `ttlSecondsAfterFinished`.
     */
    async run(spec: JobSpec, options: JobRunOptions = {}): Promise<JobRun> {
        const namespace = this.#settings.namespace
        const name = spec.name ?? jobNameOf(spec.namePrefix)
        const body = jobManifest(spec, name, namespace)
        if (spec.name !== undefined) return this.#runNamed(name, body, options)
        const created = await this.#call("jobs.create", { name }, this.#apis.batch.createNamespacedJob({ namespace, body }))
        return { name: created.metadata?.name ?? name, namespace, created: true }
    }

    async #runNamed(name: string, body: V1Job, options: JobRunOptions): Promise<JobRun> {
        const namespace = this.#settings.namespace
        const clock = this.#settings.clock
        const timeoutMs = requireWhole("replaceTimeoutMs", options.replaceTimeoutMs ?? DEFAULT_REPLACE_TIMEOUT_MS, 1, 3_600_000)
        const deadline = clock.now().getTime() + timeoutMs
        /** The failed Job this call removes; a second failed one is another run's and is not removed. */
        let replaced: string | null = null
        for (let turn = 0; ; turn += 1) {
            if (turn > 0 && clock.now().getTime() >= deadline) {
                throw new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, { detail: `the Job standing under this name was not gone within ${String(timeoutMs)} ms`, context: { operation: "jobs.run", namespace, name } })
            }
            try {
                await this.#call("jobs.create", { name }, this.#apis.batch.createNamespacedJob({ namespace, body }))
                return { name, namespace, created: true }
            } catch (error) {
                if (!(error instanceof KubernetesError) || error.code !== KUBERNETES_ERROR_CODES.Conflict) throw error
            }
            let standing: V1Job
            try {
                standing = await this.#read(name)
            } catch (error) {
                if (error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.NotFound) continue
                throw error
            }
            // A Job on its way out is waited for, whatever its spec: the name is free once it is gone.
            if (standing.metadata?.deletionTimestamp === undefined) {
                if (standing.metadata?.annotations?.[SPEC_HASH_ANNOTATION] !== body.metadata?.annotations?.[SPEC_HASH_ANNOTATION]) {
                    throw new KubernetesError(KUBERNETES_ERROR_CODES.Conflict, { detail: "another spec stands under this Job name", context: { operation: "jobs.run", namespace, name } })
                }
                const status = jobStatusOf(standing, namespace)
                if (status.phase !== "failed") return { name, namespace, created: false }
                const uid = status.uid
                if (options.whenFailed !== "replace" || (replaced !== null && replaced !== uid)) {
                    const reason = status.failure?.reason ?? "Failed"
                    const message = status.failure?.message ?? ""
                    throw new KubernetesError(KUBERNETES_ERROR_CODES.JobFailed, { detail: `${reason}: ${message}`, context: { operation: "jobs.run", namespace, name, reason, message } })
                }
                replaced = uid
                await this.#remove(name, uid)
            }
            await clock.sleep(this.#settings.pollIntervalMs)
        }
    }

    /** Deletes the Job of this uid with its pods; one already gone, or another Job under the name by now, is left alone. */
    async #remove(name: string, uid: string): Promise<void> {
        const namespace = this.#settings.namespace
        try {
            await this.#call("jobs.delete", { name }, this.#apis.batch.deleteNamespacedJob({ name, namespace, body: { propagationPolicy: "Foreground", preconditions: { uid } } }))
        } catch (error) {
            const gone = error instanceof KubernetesError && (error.code === KUBERNETES_ERROR_CODES.NotFound || error.code === KUBERNETES_ERROR_CODES.Conflict)
            if (!gone) throw error
        }
    }

    /** The newest pod of a Job, or null when it has none (yet, or any more): whether its container runs, and its exit code. */
    async pod(name: string): Promise<JobPod | null> {
        requireDnsLabel("name", name)
        const pod = await this.#newestPod(name)
        return pod === null ? null : jobPodOf(pod)
    }

    /**
     * Waits until the container of the Job's pod runs (or already ended: read `running`), so `pods.exec` can hand it what it waits for.
     * Past `timeoutMs` rejects with `KUBERNETES_WAIT_TIMEOUT`.
     */
    async waitRunning(name: string, options: JobWaitOptions): Promise<JobPod> {
        requireDnsLabel("name", name)
        requireWhole("timeoutMs", options.timeoutMs, 1, 86_400_000)
        return jobPodOf(await this.#startedPod(name, options.timeoutMs, "jobs.waitRunning", (pod) => jobPodOf(pod).running || jobPodOf(pod).exitCode !== null))
    }

    async #newestPod(name: string): Promise<V1Pod | null> {
        const pods = await this.#call("pods.list", { name }, this.#apis.core.listNamespacedPod({ namespace: this.#settings.namespace, labelSelector: `${JOB_NAME_LABEL}=${name}` }))
        return newest(pods.items)
    }

    /** Polls the newest pod until `started` holds, riding out a lost connection. */
    async #startedPod(name: string, timeoutMs: number, operation: string, started: (pod: V1Pod) => boolean, signal?: AbortSignal): Promise<V1Pod> {
        const clock = this.#settings.clock
        const deadline = clock.now().getTime() + timeoutMs
        for (;;) {
            let why: string
            let cause: unknown
            try {
                const pod = await this.#newestPod(name)
                if (pod !== null && started(pod)) return pod
                why = pod === null ? "the Job has no pod" : whyNotStarted(pod)
            } catch (error) {
                if (!(error instanceof KubernetesError) || !isTransient(error)) throw error
                why = `${error.code} ${error.detail}`
                cause = error
            }
            if (signal?.aborted === true || clock.now().getTime() >= deadline) {
                throw new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, { detail: `the Job's pod did not start within ${String(timeoutMs)} ms: ${why}`, cause, context: { operation, namespace: this.#settings.namespace, name } })
            }
            await clock.sleep(this.#settings.pollIntervalMs)
        }
    }

    /**
     * The lines the Job's newest pod writes, as they come, once the pod has started. A lost stream throws `KUBERNETES_UNAVAILABLE`; no
     * pod within `waitForPodMs` throws `KUBERNETES_WAIT_TIMEOUT`.
     */
    async *follow(name: string, options: JobFollowOptions = {}): AsyncIterable<string> {
        requireDnsLabel("name", name)
        const waitForPodMs = requireWhole("waitForPodMs", options.waitForPodMs ?? DEFAULT_WAIT_FOR_POD_MS, 1, 3_600_000)
        if (options.signal?.aborted === true) return
        let pod: V1Pod
        try {
            pod = await this.#startedPod(name, waitForPodMs, "jobs.follow", (found) => (found.status?.phase ?? "Pending") !== "Pending", options.signal)
        } catch (error) {
            if (options.signal !== undefined && (options.signal.aborted as boolean)) return
            throw error
        }
        yield* followLog(this.#apis, { namespace: this.#settings.namespace, pod: pod.metadata?.name ?? "", container: containerOf(pod), tailLines: options.tailLines, signal: options.signal })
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
        let seen = false
        for (;;) {
            let job: V1Job
            try {
                job = await this.#read(name)
            } catch (error) {
                // A connection that drops while waiting (a tunnel, an API server restart) is ridden out until the deadline.
                if (!seen || !isTransient(error) || clock.now().getTime() >= deadline) throw error
                await clock.sleep(this.#settings.pollIntervalMs)
                continue
            }
            seen = true
            let status = jobStatusOf(job, this.#settings.namespace)
            if (isFinished(status)) return status
            const before = deadline - clock.now().getTime()
            if (!watched && before > 0) {
                watched = true
                const outcome = await this.#watchOne(name, job, before)
                if (outcome.kind === "finished") return outcome.status
                if (outcome.kind === "removed") throw new KubernetesError(KUBERNETES_ERROR_CODES.NotFound, { detail: "the Job was deleted while waiting", context: { operation: "jobs.wait", namespace: this.#settings.namespace, name } })
                // The time may have run out on a stream that had gone deaf: what it said last is not the last word.
                if (outcome.kind === "timeout" || deadline <= clock.now().getTime()) return this.#lastRead(name, options.timeoutMs, outcome.status)
                status = outcome.status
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
        const found = newest(pods.items)
        const pod = found?.metadata?.name
        if (found === null || pod === undefined) throw new KubernetesError(KUBERNETES_ERROR_CODES.NotFound, { detail: "the Job has no pod yet", context: { operation: "pods.log", name } })
        const text = await this.#call("pods.log", { name, pod }, this.#apis.core.readNamespacedPodLog({ name: pod, namespace, container: containerOf(found), tailLines, limitBytes }))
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

    /** The time is up: the Job is read once more, so one that ended unheard is not said to run; else the error names what was seen last. */
    async #lastRead(name: string, timeoutMs: number, seen: JobStatus): Promise<JobStatus> {
        try {
            const status = jobStatusOf(await this.#read(name), this.#settings.namespace)
            if (isFinished(status)) return status
        } catch (error) {
            if (!isTransient(error)) throw error
        }
        throw this.#waitTimeout(name, timeoutMs, seen)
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
            let quiet = (): void => undefined
            const settle = (outcome: WaitOutcome): void => {
                if (settled) return
                settled = true
                cancel()
                quiet()
                controller?.abort()
                resolve(outcome)
            }
            cancel = this.#settings.timer.schedule(() => {
                settle({ kind: "timeout", status: last })
            }, milliseconds)
            const listen = (): void => {
                quiet()
                if (milliseconds <= WAIT_IDLE_MS) return
                quiet = this.#settings.timer.schedule(() => {
                    settle({ kind: "lost", status: last })
                }, WAIT_IDLE_MS)
            }
            listen()
            const query = {
                fieldSelector: `metadata.name=${name}`,
                allowWatchBookmarks: true,
                timeoutSeconds: Math.min(3_600, Math.ceil(milliseconds / 1_000)),
                ...(resourceVersion === "" ? {} : { resourceVersion }),
            }
            const onEvent = (type: string, object: unknown): void => {
                if (!settled) listen()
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
