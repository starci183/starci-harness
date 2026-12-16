import type { V1Pod } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError, mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { JOB_CONTAINER, MANAGED_BY, MANAGED_BY_LABEL, jobManifest, jobNameOf } from "./job-manifest.ts"
import type { JobListOptions, JobLogOptions, JobLogs, JobPage, JobRef, JobSpec, JobStatus, JobWaitOptions } from "./job-spec.ts"
import { isFinished, jobStatusOf } from "./job-status.ts"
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

const newest = (pods: readonly V1Pod[]): V1Pod | null =>
    pods.reduce<V1Pod | null>((best, pod) => {
        if (best === null) return pod
        return (pod.metadata?.creationTimestamp?.getTime() ?? 0) > (best.metadata?.creationTimestamp?.getTime() ?? 0) ? pod : best
    }, null)

/**
 * One-off Jobs in the module's namespace: `run` creates one from a checked spec with the secure defaults, `status` reads where it is,
 * `wait` polls until it ends, `logs` reads its pod's log within limits, `cancel` deletes it with its pods, `list` pages through the Jobs
 * this package created. Every failure rejects with a `KubernetesError`.
 */
export class KubernetesJobs {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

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
        requireDnsLabel("name", name)
        const namespace = this.#settings.namespace
        const job = await this.#call("jobs.read", { name }, this.#apis.batch.readNamespacedJob({ name, namespace }))
        return jobStatusOf(job, namespace)
    }

    /** Polls a Job until it succeeds or fails and answers its final status (a failed Job resolves; read `phase`). Past `timeoutMs` it rejects with `KUBERNETES_WAIT_TIMEOUT`. */
    async wait(name: string, options: JobWaitOptions): Promise<JobStatus> {
        requireWhole("timeoutMs", options.timeoutMs, 1, 86_400_000)
        const clock = this.#settings.clock
        const deadline = clock.now().getTime() + options.timeoutMs
        for (;;) {
            const status = await this.status(name)
            if (isFinished(status)) return status
            const left = deadline - clock.now().getTime()
            if (left <= 0) {
                throw new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, { detail: `the Job did not finish within ${String(options.timeoutMs)} ms`, context: { operation: "jobs.wait", name, phase: status.phase } })
            }
            await clock.sleep(Math.min(this.#settings.pollIntervalMs, left))
        }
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

    async #call<T>(operation: string, context: Readonly<Record<string, unknown>>, call: Promise<T>): Promise<T> {
        try {
            return await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: false, context: { namespace: this.#settings.namespace, ...context } })
        }
    }
}
