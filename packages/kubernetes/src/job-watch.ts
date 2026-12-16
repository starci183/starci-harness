import type { V1Job } from "@kubernetes/client-node"
import { isRecord } from "@starci/common"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError, codeOfStatus, mapApiFailure, statusMessageOf } from "./errors.ts"
import type { KubernetesErrorCode } from "./errors.ts"
import type { JobStatus, JobWatchEvent, JobWatchEventType, JobWatchHandler, JobWatchState, KubernetesJobWatch } from "./job-spec.ts"
import { isFinished, jobStatusOf } from "./job-status.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"

/** How long the API server keeps one watch stream open when the options name nothing, in seconds. */
export const DEFAULT_WATCH_TIMEOUT_SECONDS = 300
/** The first backoff ceiling of a watch when the options name none, in milliseconds. */
export const DEFAULT_WATCH_BACKOFF_INITIAL_MS = 1_000
/** The highest backoff ceiling of a watch when the options name none, in milliseconds. */
export const DEFAULT_WATCH_BACKOFF_MAX_MS = 30_000
/** How long past `timeoutSeconds` a silent stream is kept before the watch drops it as dead (a half-open connection). */
export const WATCH_IDLE_MARGIN_MS = 30_000
/** The Jobs one page of a watch's list holds. */
const LIST_PAGE = 500
/** The exponent past which the backoff ceiling is `maxMs` anyway. */
const MAX_EXPONENT = 30

/** The collection path of the Jobs of a namespace, as `Watch.watch` takes it. */
export const jobsPath = (namespace: string): string => `/apis/batch/v1/namespaces/${namespace}/jobs`

/** A Job object of a watch event: the client hands over the parsed JSON (dates as strings, which `jobStatusOf` reads), or null for anything else. */
export const asJob = (object: unknown): V1Job | null => (isRecord(object) && isRecord(object.metadata) ? object : null)

/** The `metadata.resourceVersion` of a watch event's object (a Job or a bookmark), or null. */
export const resourceVersionOf = (object: unknown): string | null =>
    isRecord(object) && isRecord(object.metadata) && typeof object.metadata.resourceVersion === "string" && object.metadata.resourceVersion !== "" ? object.metadata.resourceVersion : null

/** True for a 410 Gone: the resource version a watch resumes from is compacted away, so only a fresh list can go on. */
export const isGone = (value: unknown): boolean => isRecord(value) && (value.statusCode === 410 || value.code === 410)

/**
 * Maps what ends a watch stream to a `KubernetesError`: the `Error` with a `statusCode` the client throws for a refused stream, the
 * `Status` object of an `ERROR` event, or a network failure.
 */
export const watchFailure = (cause: unknown, context: Readonly<Record<string, unknown>>): KubernetesError => {
    const scope = { operation: "jobs.watch", ...context }
    if (isRecord(cause) && typeof cause.statusCode === "number") {
        return new KubernetesError(codeOfStatus(cause.statusCode), { status: cause.statusCode, detail: typeof cause.message === "string" ? cause.message : "", cause, context: scope })
    }
    if (isRecord(cause) && cause.kind === "Status" && typeof cause.code === "number") {
        return new KubernetesError(codeOfStatus(cause.code), { status: cause.code, detail: statusMessageOf(cause), context: scope })
    }
    return mapApiFailure(cause, { operation: "jobs.watch", sensitive: false, context })
}

/** The failures of a first list that no retry can mend; `watch` rejects with them instead of retrying. */
const TERMINAL: ReadonlySet<KubernetesErrorCode> = new Set([
    KUBERNETES_ERROR_CODES.Off,
    KUBERNETES_ERROR_CODES.ConfigInvalid,
    KUBERNETES_ERROR_CODES.SpecInvalid,
    KUBERNETES_ERROR_CODES.Rejected,
    KUBERNETES_ERROR_CODES.Forbidden,
])

/** The key a watch tracks a Job by: its uid, else its name. */
const keyOf = (status: JobStatus): string => (status.uid === "" ? `name:${status.name}` : status.uid)

const sameStatus = (left: JobStatus, right: JobStatus): boolean => JSON.stringify(left) === JSON.stringify(right)

/** What one watcher is built from, every option checked. */
export interface JobWatcherConfig {
    readonly labelSelector: string
    readonly timeoutSeconds: number
    readonly initialMs: number
    readonly maxMs: number
    readonly handler: JobWatchHandler
    readonly onError: ((error: KubernetesError) => void) | undefined
    /** Called once when the watcher stops, so its owner forgets it. */
    readonly onStop: () => void
}

/** What the watcher knows of one Job. */
interface Known {
    readonly status: JobStatus
    readonly finished: boolean
}

/**
 * One watch of the package's Jobs over the client's `Watch` primitive: list every page, deliver the difference against what it knew,
 * then stream from the list's resource version; on an end, a failure or a silent stream, reconnect from the last resource version after
 * a capped, jittered backoff; on 410 Gone, list again and diff, so a Job that finished or vanished meanwhile still gets its event.
 */
export class JobWatcher implements KubernetesJobWatch {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings
    readonly #config: JobWatcherConfig
    readonly #known = new Map<string, Known>()
    readonly #queues = new Map<string, Promise<void>>()
    /** Where the next stream resumes; null when only a list can go on (at start and after 410 Gone). */
    #resourceVersion: string | null = null
    #attempt = 0
    #reconnects = 0
    #connected = false
    #lastEventAt: Date | null = null
    #lastError: KubernetesErrorCode | null = null
    /** The id of the live stream, 0 when none: a callback of an older stream is ignored. */
    #session = 0
    #sessions = 0
    #controller: AbortController | null = null
    #cancelRetry: (() => void) | null = null
    #cancelIdle: (() => void) | null = null
    /** The list-and-open in progress; never rejects. */
    #cycle: Promise<void> = Promise.resolve()
    #stopping: Promise<void> | null = null

    constructor(apis: KubernetesApis, settings: KubernetesSettings, config: JobWatcherConfig) {
        this.#apis = apis
        this.#settings = settings
        this.#config = config
    }

    /** Lists and opens the first stream. A failure no retry can mend rejects; any other is reported and retried. */
    async start(): Promise<void> {
        const first = this.#listAndOpen()
        this.#cycle = first.catch(() => undefined)
        try {
            await first
        } catch (cause) {
            const error = this.#asError(cause)
            if (TERMINAL.has(error.code)) throw error
            this.#report(error)
            this.#retry()
        }
    }

    state(): JobWatchState {
        return { connected: this.#connected, lastEventAt: this.#lastEventAt, reconnects: this.#reconnects, lastError: this.#lastError, stopped: this.#stopping !== null }
    }

    stop(): Promise<void> {
        this.#stopping ??= this.#settle()
        return this.#stopping
    }

    async #settle(): Promise<void> {
        this.#cancelRetry?.()
        this.#cancelRetry = null
        this.#endStream()
        await this.#cycle
        await Promise.all(this.#queues.values())
        this.#config.onStop()
    }

    async #listAndOpen(): Promise<void> {
        if (this.#resourceVersion === null) await this.#relist()
        if (this.#stopping !== null) return
        await this.#open()
    }

    /** Lists every page, delivers what changed against what the watch knew (a Job missing from the list is removed), and resumes from the list. */
    async #relist(): Promise<void> {
        const namespace = this.#settings.namespace
        const items: V1Job[] = []
        let resourceVersion: string
        let next: string | null = null
        do {
            const call = this.#apis.batch.listNamespacedJob({ namespace, labelSelector: this.#config.labelSelector, limit: LIST_PAGE, ...(next === null ? {} : { _continue: next }) })
            let page
            try {
                page = await withDeadline(call, this.#settings.requestTimeoutMs, "jobs.watch.list")
            } catch (cause) {
                throw mapApiFailure(cause, { operation: "jobs.watch.list", sensitive: false, context: { namespace } })
            }
            items.push(...page.items)
            resourceVersion = page.metadata?.resourceVersion ?? ""
            const token = page.metadata?._continue
            next = token === undefined || token === "" ? null : token
        } while (next !== null)
        if (this.#stopping !== null) return
        this.#heard()
        const listed = new Set(items.map((job) => this.#observe(job)))
        for (const [key, known] of this.#known) {
            if (listed.has(key)) continue
            this.#known.delete(key)
            this.#dispatch("removed", known.status)
        }
        this.#resourceVersion = resourceVersion
    }

    async #open(): Promise<void> {
        this.#sessions += 1
        const session = this.#sessions
        this.#session = session
        const resourceVersion = this.#resourceVersion ?? ""
        const query = {
            labelSelector: this.#config.labelSelector,
            allowWatchBookmarks: true,
            timeoutSeconds: this.#config.timeoutSeconds,
            ...(resourceVersion === "" ? {} : { resourceVersion }),
        }
        const opened = this.#apis.watch.watch(
            jobsPath(this.#settings.namespace),
            query,
            (type: string, object: unknown) => {
                this.#onEvent(session, type, object)
            },
            (cause: unknown) => {
                this.#onDone(session, cause)
            },
        )
        try {
            const controller = await withDeadline(opened, this.#settings.requestTimeoutMs, "jobs.watch")
            if (this.#session !== session) {
                controller.abort()
                return
            }
            this.#controller = controller
            this.#connected = true
            this.#armIdle(session)
        } catch (cause) {
            // A stream that opens after the deadline is closed at once.
            void opened.then(
                (late) => {
                    late.abort()
                },
                () => undefined,
            )
            this.#onDone(session, cause)
        }
    }

    #onEvent(session: number, type: string, object: unknown): void {
        if (session !== this.#session || this.#stopping !== null) return
        this.#heard()
        this.#armIdle(session)
        if (type === "ERROR") {
            this.#endStream()
            if (isGone(object)) this.#resourceVersion = null
            else this.#report(watchFailure(object, { namespace: this.#settings.namespace }))
            this.#retry()
            return
        }
        const job = asJob(object)
        if (job !== null && (type === "ADDED" || type === "MODIFIED")) this.#observe(job)
        if (job !== null && type === "DELETED") this.#vanish(job)
        // BOOKMARK carries no object change: only the resource version moves.
        const resourceVersion = resourceVersionOf(object)
        if (resourceVersion !== null) this.#resourceVersion = resourceVersion
    }

    #onDone(session: number, cause: unknown): void {
        if (session !== this.#session || this.#stopping !== null) return
        const wasOpen = this.#connected
        this.#endStream()
        // A clean end of an open stream is the server's timeoutSeconds: healthy, so a quiet namespace does not climb the backoff.
        if (wasOpen && (cause === null || cause === undefined)) this.#attempt = 0
        if (isGone(cause)) this.#resourceVersion = null
        else if (cause !== null && cause !== undefined) this.#report(watchFailure(cause, { namespace: this.#settings.namespace }))
        this.#retry()
    }

    #endStream(): void {
        this.#session = 0
        this.#connected = false
        this.#cancelIdle?.()
        this.#cancelIdle = null
        const controller = this.#controller
        this.#controller = null
        controller?.abort()
    }

    /** Drops a stream that has been silent longer than the server's own timeout plus a margin: a half-open connection ends no other way. */
    #armIdle(session: number): void {
        this.#cancelIdle?.()
        const idleMs = this.#config.timeoutSeconds * 1_000 + WATCH_IDLE_MARGIN_MS
        this.#cancelIdle = this.#settings.timer.schedule(() => {
            if (session !== this.#session) return
            this.#endStream()
            this.#report(new KubernetesError(KUBERNETES_ERROR_CODES.Timeout, { detail: `no watch event within ${String(idleMs)} ms`, context: { operation: "jobs.watch", namespace: this.#settings.namespace } }))
            this.#retry()
        }, idleMs)
    }

    /** Schedules the next list-and-open after a backoff drawn from [half, all] of the ceiling `min(maxMs, initialMs * 2^attempt)`. */
    #retry(): void {
        if (this.#stopping !== null || this.#cancelRetry !== null) return
        const ceiling = Math.min(this.#config.maxMs, this.#config.initialMs * 2 ** Math.min(this.#attempt, MAX_EXPONENT))
        const delay = Math.round(ceiling / 2 + this.#settings.random() * (ceiling / 2))
        this.#attempt += 1
        this.#cancelRetry = this.#settings.timer.schedule(() => {
            this.#cancelRetry = null
            if (this.#stopping !== null) return
            this.#reconnects += 1
            this.#cycle = this.#listAndOpen().catch((cause: unknown) => {
                this.#report(this.#asError(cause))
                this.#retry()
            })
        }, delay)
    }

    /** The API answered: the backoff starts over. */
    #heard(): void {
        this.#lastEventAt = this.#settings.clock.now()
        this.#attempt = 0
    }

    /** Takes in one Job as listed or streamed and delivers what it means; answers the Job's key. */
    #observe(job: V1Job): string {
        const status = jobStatusOf(job, this.#settings.namespace)
        const key = keyOf(status)
        const known = this.#known.get(key)
        const finished = isFinished(status)
        this.#known.set(key, { status, finished: finished || known?.finished === true })
        if (known === undefined) {
            this.#dispatch("added", status)
            if (finished) this.#dispatch("finished", status)
        } else if (finished && !known.finished) {
            this.#dispatch("finished", status)
        } else if (!sameStatus(known.status, status)) {
            this.#dispatch("changed", status)
        }
        return key
    }

    /** A deleted Job: its `finished` first if the watch never delivered it and the final object shows it, then `removed`. */
    #vanish(job: V1Job): void {
        const status = jobStatusOf(job, this.#settings.namespace)
        const key = keyOf(status)
        const known = this.#known.get(key)
        this.#known.delete(key)
        if (isFinished(status) && known?.finished !== true) this.#dispatch("finished", status)
        this.#dispatch("removed", status)
    }

    /** Queues one event behind the earlier events of the same Job, so a Job's handler calls never overlap and keep their order. */
    #dispatch(type: JobWatchEventType, job: JobStatus): void {
        const key = keyOf(job)
        const event: JobWatchEvent = { type, job }
        const queued = (this.#queues.get(key) ?? Promise.resolve()).then(() => this.#deliver(event))
        this.#queues.set(key, queued)
        void queued.then(() => {
            if (this.#queues.get(key) === queued) this.#queues.delete(key)
        })
    }

    async #deliver(event: JobWatchEvent): Promise<void> {
        if (this.#stopping !== null) return
        try {
            await this.#config.handler(event)
        } catch (cause) {
            this.#notify(
                new KubernetesError(KUBERNETES_ERROR_CODES.HandlerFailed, {
                    cause,
                    detail: cause instanceof Error ? cause.message : "",
                    context: { operation: "jobs.watch", namespace: this.#settings.namespace, name: event.job.name, event: event.type },
                }),
            )
        }
    }

    #asError(cause: unknown): KubernetesError {
        return cause instanceof KubernetesError ? cause : watchFailure(cause, { namespace: this.#settings.namespace })
    }

    #report(error: KubernetesError): void {
        this.#lastError = error.code
        this.#notify(error)
    }

    #notify(error: KubernetesError): void {
        try {
            this.#config.onError?.(error)
        } catch {
            // An onError that throws must not end the watch either.
        }
    }
}
