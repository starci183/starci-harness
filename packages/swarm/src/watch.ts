import { SWARM_ERROR_CODES, SwarmError } from "./errors.ts"
import type { SwarmErrorCode } from "./errors.ts"
import { isFinished } from "./status.ts"
import type { SwarmJobStatus } from "./status.ts"
import type { EngineClient } from "./engine/client.ts"
import type { EngineEvent, EngineFilters } from "./engine/types.ts"
import type { SwarmScheduled, SwarmSettings } from "./swarm.options.ts"

/** What happened to a job: first seen, changed, reached `succeeded` or `failed` (once per watch), or its service is gone. */
export type SwarmJobEventType = "added" | "changed" | "finished" | "removed"

/** One event of a watch: its type and the job's status as read then (for `removed`, the last status read). */
export interface SwarmJobEvent {
    readonly type: SwarmJobEventType
    readonly job: SwarmJobStatus
}

/** Receives a watch's events. Calls for one job are serialized in order; a throw or rejection goes to `onError` and the watch goes on. */
export type SwarmJobWatchHandler = (event: SwarmJobEvent) => void | Promise<void>

/** What `watch` takes. */
export interface SwarmJobWatchOptions {
    /** Labels every watched job carries, as in `list`; the package's own job label is always required. */
    readonly labels?: Readonly<Record<string, string>>
    /** Receives every error the watch survives: a dropped stream, a failed read, a handler that threw (SWARM_HANDLER_FAILED). */
    readonly onError?: (error: SwarmError) => void
    /** How often the watched jobs are read again while one is unfinished, in milliseconds (tasks emit no events). Defaults to 5000. */
    readonly resyncIntervalMs?: number
    /** The first reconnect delay, in milliseconds; it doubles per failed attempt. Defaults to 1000. */
    readonly initialBackoffMs?: number
    /** The longest reconnect delay, in milliseconds. Defaults to 30000. */
    readonly maxBackoffMs?: number
}

/** A watch's health, for a readiness or liveness check. */
export interface SwarmJobWatchState {
    /** True while the event stream is open. */
    readonly connected: boolean
    /** True once `stop` was called. */
    readonly stopped: boolean
    /** When the last Engine event arrived, by the package clock; null before the first. */
    readonly lastEventAt: Date | null
    /** How many times the stream was opened again after it ended or failed. */
    readonly reconnects: number
    /** The code of the last error the watch survived; null before the first. */
    readonly lastError: SwarmErrorCode | null
    /** The jobs the watch tracks now. */
    readonly jobs: number
}

/** A running watch. */
export interface SwarmJobWatch {
    /** Closes the stream, cancels the timers and waits for the handler calls in flight; events not yet handed over are dropped. Idempotent. */
    stop(): Promise<void>
    state(): SwarmJobWatchState
}

/** The re-read interval of a watch when its options name none. */
export const DEFAULT_WATCH_RESYNC_MS = 5_000
/** The first reconnect delay of a watch when its options name none. */
export const DEFAULT_WATCH_INITIAL_BACKOFF_MS = 1_000
/** The longest reconnect delay of a watch when its options name none. */
export const DEFAULT_WATCH_MAX_BACKOFF_MS = 30_000
/** How far before the first read the first stream reaches back (`since`), against clock skew between the app and the Engine. */
export const WATCH_SINCE_MARGIN_MS = 5_000

/** Where a watch reads jobs from: every job it watches, or one by ID (null when it is gone or not watched). */
export interface WatchSource {
    readonly filters: EngineFilters
    readAll(): Promise<readonly SwarmJobStatus[]>
    readOne(id: string): Promise<SwarmJobStatus | null>
}

/** How one watch runs; `resyncIntervalMs` null leaves the re-reading to the caller (as `wait` polls). */
export interface WatchConfig {
    readonly onError: ((error: SwarmError) => void) | undefined
    readonly resyncIntervalMs: number | null
    readonly initialBackoffMs: number
    readonly maxBackoffMs: number
    /** Statuses read just before the watch: they count as listed, so no first list is made. */
    readonly seed?: readonly SwarmJobStatus[]
    /** When the seed was read; the first stream reaches back from it. */
    readonly since?: Date
}

interface Tracked {
    status: SwarmJobStatus
    finished: boolean
}

const fingerprint = (status: SwarmJobStatus): string =>
    JSON.stringify([status.phase, status.active, status.succeeded, status.failed, status.startedAt, status.finishedAt, status.failure, status.deadlineAt, status.labels])

const asSwarmError = (error: unknown): SwarmError => (error instanceof SwarmError ? error : new SwarmError(SWARM_ERROR_CODES.Unknown, { cause: error, context: { operation: "watch" } }))

const unixSeconds = (at: number): string => String(Math.max(0, Math.floor(at / 1000)))

const noop = (): void => undefined

/**
 * A watch over the Engine's service events. The Engine reports `create`, `update` and `remove` for services and no
 * event for a task, so an event only says which service to read again; the status is always read (service and tasks)
 * and diffed against what the watch last saw. A short timer reads the unfinished jobs again, which is how a task that
 * finished without any service event is seen. After a stream ends or fails the watch reconnects with capped exponential
 * backoff and jitter, from the last event's time, and lists again so whatever happened in the gap still yields its event.
 */
export class JobWatch implements SwarmJobWatch {
    readonly #engine: EngineClient
    readonly #settings: SwarmSettings
    readonly #source: WatchSource
    readonly #handler: SwarmJobWatchHandler
    readonly #config: WatchConfig
    readonly #onStopped: () => void
    readonly #known = new Map<string, Tracked>()
    readonly #chains = new Map<string, Promise<void>>()
    #queue: Promise<void> = Promise.resolve()
    #done: Promise<void> = Promise.resolve()
    #stopping: Promise<void> | undefined
    #stopped = false
    #connected = false
    #lastEventAt: Date | null = null
    #reconnects = 0
    #lastError: SwarmErrorCode | null = null
    #since: string
    #abort: AbortController | undefined
    #resync: SwarmScheduled | undefined
    #sleep: SwarmScheduled | undefined
    #wake: () => void = noop

    constructor(engine: EngineClient, settings: SwarmSettings, source: WatchSource, handler: SwarmJobWatchHandler, config: WatchConfig, onStopped: () => void = noop) {
        this.#engine = engine
        this.#settings = settings
        this.#source = source
        this.#handler = handler
        this.#config = config
        this.#onStopped = onStopped
        this.#since = unixSeconds((config.since ?? settings.clock.now()).getTime() - WATCH_SINCE_MARGIN_MS)
        for (const status of config.seed ?? []) this.#known.set(status.id, { status, finished: isFinished(status) })
    }

    /** Starts the loop: the first list (unless seeded), then the stream. */
    start(): this {
        this.#done = this.#run()
        return this
    }

    state(): SwarmJobWatchState {
        return { connected: this.#connected, stopped: this.#stopped, lastEventAt: this.#lastEventAt, reconnects: this.#reconnects, lastError: this.#lastError, jobs: this.#known.size }
    }

    stop(): Promise<void> {
        this.#stopping ??= this.#halt()
        return this.#stopping
    }

    /** Read through a method: `stop` flips it while `#run` awaits, which flow analysis cannot see. */
    #halted(): boolean {
        return this.#stopped
    }

    async #halt(): Promise<void> {
        this.#stopped = true
        this.#connected = false
        this.#abort?.abort()
        this.#resync?.cancel()
        this.#sleep?.cancel()
        this.#wake()
        await this.#done
        await this.#queue
        await Promise.all([...this.#chains.values()])
        this.#onStopped()
    }

    async #run(): Promise<void> {
        let listed = this.#config.seed !== undefined
        let opened = false
        let attempt = 0
        while (!this.#halted()) {
            const controller = new AbortController()
            this.#abort = controller
            try {
                if (!listed) {
                    this.#since = unixSeconds(this.#settings.clock.now().getTime() - WATCH_SINCE_MARGIN_MS)
                    await this.#serial(() => this.#reconcileAll())
                    listed = true
                }
                if (this.#halted()) break
                const stream = await this.#engine.events({ since: this.#since, filters: this.#source.filters }, (event) => {
                    this.#onEvent(event)
                }, controller.signal)
                this.#connected = true
                if (opened) await this.#serial(() => this.#reconcileAll())
                opened = true
                attempt = 0
                this.#armResync()
                await stream.ended
                this.#connected = false
                if (this.#halted()) break
                this.#report(new SwarmError(SWARM_ERROR_CODES.Unavailable, { context: { operation: "events", reason: "stream ended" } }))
            } catch (error) {
                this.#connected = false
                if (this.#halted()) break
                this.#report(asSwarmError(error))
            }
            controller.abort()
            this.#resync?.cancel()
            if (this.#halted()) break
            this.#reconnects += 1
            await this.#backoff(attempt)
            attempt += 1
        }
    }

    #backoff(attempt: number): Promise<void> {
        const cap = Math.min(this.#config.maxBackoffMs, this.#config.initialBackoffMs * 2 ** attempt)
        const delay = Math.max(1, Math.round(cap / 2 + (this.#settings.random() * cap) / 2))
        return new Promise((resolve) => {
            this.#wake = resolve
            this.#sleep = this.#settings.timers.schedule(resolve, delay)
        })
    }

    #armResync(): void {
        const interval = this.#config.resyncIntervalMs
        if (interval === null || this.#stopped) return
        this.#resync = this.#settings.timers.schedule(() => {
            if (this.#stopped || !this.#connected) return
            if ([...this.#known.values()].some((tracked) => !tracked.finished)) this.#serial(() => this.#reconcileAll()).catch((error: unknown) => {
                this.#report(asSwarmError(error))
            })
            this.#armResync()
        }, interval)
    }

    #onEvent(event: EngineEvent): void {
        if (this.#stopped) return
        this.#lastEventAt = this.#settings.clock.now()
        if (typeof event.time === "number" && Number.isSafeInteger(event.time) && event.time > Number(this.#since)) this.#since = String(event.time)
        if (event.Type !== "service") return
        const id = event.Actor.ID
        this.#serial(() => this.#reconcileOne(id)).catch((error: unknown) => {
            this.#report(asSwarmError(error))
        })
    }

    /** Runs reads one after another, so a slow read never lands after a newer one. */
    #serial(task: () => Promise<void>): Promise<void> {
        const run = this.#queue.then(task)
        this.#queue = run.then(noop, noop)
        return run
    }

    async #reconcileAll(): Promise<void> {
        const statuses = await this.#source.readAll()
        if (this.#stopped) return
        const seen = new Set<string>()
        for (const status of statuses) {
            seen.add(status.id)
            this.#apply(status)
        }
        for (const [id, tracked] of [...this.#known]) {
            if (seen.has(id)) continue
            this.#known.delete(id)
            this.#emit("removed", tracked.status)
        }
    }

    async #reconcileOne(id: string): Promise<void> {
        const status = await this.#source.readOne(id)
        if (this.#stopped) return
        if (status !== null) {
            this.#apply(status)
            return
        }
        const tracked = this.#known.get(id)
        if (tracked === undefined) return
        this.#known.delete(id)
        this.#emit("removed", tracked.status)
    }

    #apply(status: SwarmJobStatus): void {
        const tracked = this.#known.get(status.id)
        const finished = isFinished(status)
        if (tracked === undefined) {
            this.#known.set(status.id, { status, finished })
            this.#emit("added", status)
            if (finished) this.#emit("finished", status)
            return
        }
        const changed = fingerprint(tracked.status) !== fingerprint(status)
        tracked.status = status
        if (finished && !tracked.finished) {
            tracked.finished = true
            this.#emit("finished", status)
        } else if (changed) this.#emit("changed", status)
    }

    #emit(type: SwarmJobEventType, job: SwarmJobStatus): void {
        if (this.#stopped) return
        const event: SwarmJobEvent = { type, job }
        const next = (this.#chains.get(job.id) ?? Promise.resolve()).then(async () => {
            if (this.#stopped) return
            try {
                await this.#handler(event)
            } catch (cause) {
                this.#report(new SwarmError(SWARM_ERROR_CODES.HandlerFailed, { cause, context: { event: type, name: job.name } }))
            }
        })
        this.#chains.set(job.id, next)
        void next.then(() => {
            if (this.#chains.get(job.id) === next) this.#chains.delete(job.id)
        })
    }

    #report(error: SwarmError): void {
        this.#lastError = error.code
        try {
            this.#config.onError?.(error)
        } catch {
            // An onError that throws must not stop the watch; the code is kept in `state()`.
        }
    }
}
