import { randomBytes } from "node:crypto"
import { isPlainRecord } from "@starci/common"
import { SWARM_ERROR_CODES, SwarmError, invalid, isSwarmError } from "./errors.ts"
import type { SwarmErrorCode } from "./errors.ts"
import { JOB_LABEL, buildJobService, jobNameOf } from "./spec.ts"
import type { SwarmJobSpec } from "./spec.ts"
import { isFinished, jobStatusOf, serviceNameOf } from "./status.ts"
import type { SwarmJobPhase, SwarmJobRef, SwarmJobStatus } from "./status.ts"
import type { EngineClient } from "./engine/client.ts"
import type { EngineService, EngineTask } from "./engine/types.ts"
import type { SwarmSettings } from "./swarm.options.ts"
import { DEFAULT_WATCH_INITIAL_BACKOFF_MS, DEFAULT_WATCH_MAX_BACKOFF_MS, DEFAULT_WATCH_RESYNC_MS, JobWatch } from "./watch.ts"
import type { SwarmJobWatch, SwarmJobWatchHandler, SwarmJobWatchOptions, WatchConfig, WatchSource } from "./watch.ts"

/** What `wait` takes. */
export interface SwarmJobWaitOptions {
    /** How long to wait for the job to succeed or fail, in milliseconds; past it `wait` rejects with SWARM_WAIT_TIMEOUT and the job keeps running. */
    readonly timeoutMs: number
}

/** What `logs` takes. */
export interface SwarmJobLogOptions {
    /** The last lines to return (1 to 10000). Defaults to 1000. */
    readonly tailLines?: number
    /** The most bytes to return (1 to 10485760); the log is cut to it. Defaults to 1048576. */
    readonly limitBytes?: number
}

/** A job's log, stdout and stderr interleaved as the Engine sent them. */
export interface SwarmJobLogs {
    readonly text: string
    /** True when the log was cut at `limitBytes`. */
    readonly truncated: boolean
}

/** What `list` takes. */
export interface SwarmJobListOptions {
    /** Labels every listed job carries (`{ team: "a" }` is the Engine filter `label=team=a`), joined with the package's own job label. */
    readonly labels?: Readonly<Record<string, string>>
}

/** The jobs `list` found. The Engine does not page service lists, so `next` is always null; it keeps the shape of `@starci/kubernetes`. */
export interface SwarmJobPage {
    readonly items: readonly SwarmJobStatus[]
    readonly next: null
}

/** What `reap` takes. */
export interface SwarmReapOptions {
    /** A finished job is removed once it finished at least this long ago, in milliseconds (0 = at once). */
    readonly olderThanMs: number
    /** Labels every reaped job carries. */
    readonly labels?: Readonly<Record<string, string>>
}

/** Why `reap` removed a job: it had finished long enough ago, or it ran past its deadline. */
export type SwarmReapReason = "finished" | "deadline"

/** A job `reap` removed. */
export interface SwarmReapedJob extends SwarmJobRef {
    readonly phase: SwarmJobPhase
    readonly reason: SwarmReapReason
}

/** The lines `logs` returns when the call names none. */
export const DEFAULT_LOG_TAIL_LINES = 1_000
/** The most lines `logs` returns. */
export const MAX_LOG_TAIL_LINES = 10_000
/** The bytes `logs` returns at most when the call names none. */
export const DEFAULT_LOG_LIMIT_BYTES = 1_048_576
/** The most bytes `logs` returns. */
export const MAX_LOG_LIMIT_BYTES = 10_485_760

const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/u

const nameOf = (name: string): string => {
    if (!SERVICE_NAME.test(name)) throw invalid("name", "a service name")
    return name
}

const boundedOf = (value: number | undefined, fallback: number, max: number, field: string): number => {
    const chosen = value ?? fallback
    if (!Number.isInteger(chosen) || chosen < 1 || chosen > max) throw invalid(field, `a whole number from 1 to ${String(max)}`)
    return chosen
}

const labelFilters = (labels: Readonly<Record<string, string>> | undefined): readonly string[] => [
    `${JOB_LABEL}=true`,
    ...Object.entries(labels ?? {}).map(([key, value]) => `${key}=${value}`),
]

const isJob = (service: EngineService): boolean => {
    const labels = service.Spec.Labels
    const mode = service.Spec.Mode
    return isPlainRecord(labels) && labels[JOB_LABEL] === "true" && isPlainRecord(mode) && isPlainRecord(mode.ReplicatedJob)
}

const labelsMatch = (status: SwarmJobStatus, labels: Readonly<Record<string, string>> | undefined): boolean =>
    Object.entries(labels ?? {}).every(([key, value]) => status.labels[key] === value)

/** How `wait` learned the job's end from its watch. */
type WaitOutcome = { readonly status: SwarmJobStatus } | { readonly error: SwarmError }

const tasksOf = (service: EngineService, tasks: readonly EngineTask[]): readonly EngineTask[] => tasks.filter((task) => task.ServiceID === service.ID)

/** Codes after which `wait` stops its watch and polls alone. */
const PERMANENT_REFUSALS: ReadonlySet<SwarmErrorCode> = new Set<SwarmErrorCode>([SWARM_ERROR_CODES.Forbidden, SWARM_ERROR_CODES.NotFound, SWARM_ERROR_CODES.Rejected])

const settled = (outcome: WaitOutcome): SwarmJobStatus => {
    if ("error" in outcome) throw outcome.error
    return outcome.status
}

/** Why `reap` removes a job at `now`, or null to keep it. */
export const reapReasonOf = (status: SwarmJobStatus, now: Date, olderThanMs: number): SwarmReapReason | null => {
    if (isFinished(status)) {
        const finished = status.finishedAt ?? status.createdAt
        return finished === null || now.getTime() - finished.getTime() >= olderThanMs ? "finished" : null
    }
    return status.deadlineAt !== null && now.getTime() >= status.deadlineAt.getTime() ? "deadline" : null
}

/**
 * One-off jobs on Swarm: each is a `ReplicatedJob` service with one completion and restart condition none, built with
 * the secure defaults of `buildJobService`. Swarm keeps a finished job's service until it is removed (no
 * `ttlSecondsAfterFinished`), so read its logs, then `cancel` it or let `reap` remove it.
 */
export class SwarmJobs {
    readonly #engine: EngineClient
    readonly #settings: SwarmSettings
    readonly #watches = new Set<JobWatch>()

    constructor(engine: EngineClient, settings: SwarmSettings) {
        this.#engine = engine
        this.#settings = settings
    }

    /** Creates the job's service; the Engine schedules its one task. */
    async run(spec: SwarmJobSpec): Promise<SwarmJobRef> {
        this.#engine.ensureOn()
        const name = jobNameOf(spec.namePrefix, this.#settings.nameSuffix?.() ?? randomBytes(4).toString("hex"))
        const created = await this.#engine.createService(buildJobService(spec, name, this.#settings.clock.now().getTime()))
        return { name, id: created.ID }
    }

    /** The job's phase, timings, task counts and failure, from its service and task states. */
    async status(name: string): Promise<SwarmJobStatus> {
        this.#engine.ensureOn()
        const service = await this.#job(nameOf(name))
        return jobStatusOf(service, tasksOf(service, await this.#engine.listTasks({ service: [serviceNameOf(service)] })))
    }

    /**
     * Reads the status every `pollIntervalMs` until the job finishes. Meanwhile a watch narrowed to this one service
     * (`GET /events` filtered by its ID) wakes the wait at once when the service is updated or removed, and reads the job
     * again whenever its stream reconnects. When the stream is refused (403, 404, 400: a proxy without `GET /events`), the
     * watch is stopped and the polling alone goes on. When the job's deadline passes first, the
     * job is cancelled (its service removed) and answered failed with `DeadlineExceeded`; when `timeoutMs` passes first,
     * `wait` rejects with SWARM_WAIT_TIMEOUT and the job keeps running. A job removed by someone else rejects with
     * SWARM_NOT_FOUND.
     */
    async wait(name: string, options: SwarmJobWaitOptions): Promise<SwarmJobStatus> {
        this.#engine.ensureOn()
        const timeoutMs = boundedOf(options.timeoutMs, 1, Number.MAX_SAFE_INTEGER, "timeoutMs")
        const clock = this.#settings.clock
        const since = clock.now()
        const until = since.getTime() + timeoutMs
        let status = await this.status(name)
        if (isFinished(status)) return status
        const learned: { outcome?: WaitOutcome } = {}
        // A function, not the field: the watch sets it while the loop awaits, which flow analysis cannot see.
        const outcome = (): WaitOutcome | undefined => learned.outcome
        let wake = (): void => undefined
        const id = status.id
        const watch = this.#open(
            {
                filters: { type: ["service"], service: [id] },
                readOne: (wanted) => this.#statusOrNull(wanted, undefined),
                readAll: async () => {
                    const one = await this.#statusOrNull(id, undefined)
                    return one === null ? [] : [one]
                },
            },
            (event) => {
                if (event.type === "finished") learned.outcome = { status: event.job }
                else if (event.type === "removed") learned.outcome = { error: new SwarmError(SWARM_ERROR_CODES.NotFound, { context: { name: event.job.name, reason: "removed while waited on" } }) }
                else return
                wake()
            },
            {
                onError: (error) => {
                    // A refusal will not change on a retry (a proxy without `GET /events`): poll alone. A dropped stream reconnects.
                    if (PERMANENT_REFUSALS.has(error.code)) void watch.stop()
                },
                resyncIntervalMs: null,
                initialBackoffMs: DEFAULT_WATCH_INITIAL_BACKOFF_MS,
                maxBackoffMs: DEFAULT_WATCH_MAX_BACKOFF_MS,
                seed: [status],
                since,
            },
        )
        try {
            for (;;) {
                const early = outcome()
                if (early !== undefined) return settled(early)
                const now = clock.now().getTime()
                const deadline = status.deadlineAt?.getTime() ?? Number.POSITIVE_INFINITY
                if (now >= deadline) {
                    await watch.stop()
                    return await this.#expire(status, now)
                }
                if (now >= until) throw new SwarmError(SWARM_ERROR_CODES.WaitTimeout, { context: { name: status.name, timeoutMs, phase: status.phase } })
                await Promise.race([
                    clock.sleep(Math.max(1, Math.min(this.#settings.pollIntervalMs, until - now, deadline - now))),
                    new Promise<void>((resolve) => {
                        wake = resolve
                    }),
                ])
                const woken = outcome()
                if (woken !== undefined) return settled(woken)
                status = await this.status(name)
                if (isFinished(status)) return status
            }
        } finally {
            await watch.stop()
        }
    }

    /**
     * Watches the jobs this package created (its job label and job mode) that carry `labels`, and hands `handler` one
     * event per change: `added` when a job is first seen (each job on the first list too), `changed`, `finished` once per
     * job and watch when its phase first reads `succeeded` or `failed` (a job first seen finished gets `added`, then
     * `finished`), and `removed` when its service is gone. The first list is read, then the stream is opened from just
     * before it (`since`), so nothing in between is missed. Resolves once the watch runs; errors it survives go to
     * `onError`. Refuses with SWARM_OFF on the `off` connection.
     *
     * The Engine emits service `create`, `update` and `remove` events and none for tasks: an event only says which job to
     * read again, and the unfinished jobs are read again every `resyncIntervalMs`. A job past its deadline is not reported
     * finished (Swarm does not end it; `status` still reads it running): `wait` or `reap` removes it, which yields `removed`.
     */
    async watch(options: SwarmJobWatchOptions, handler: SwarmJobWatchHandler): Promise<SwarmJobWatch> {
        this.#engine.ensureOn()
        const resyncIntervalMs = boundedOf(options.resyncIntervalMs, DEFAULT_WATCH_RESYNC_MS, Number.MAX_SAFE_INTEGER, "resyncIntervalMs")
        const initialBackoffMs = boundedOf(options.initialBackoffMs, DEFAULT_WATCH_INITIAL_BACKOFF_MS, Number.MAX_SAFE_INTEGER, "initialBackoffMs")
        const maxBackoffMs = boundedOf(options.maxBackoffMs, Math.max(DEFAULT_WATCH_MAX_BACKOFF_MS, initialBackoffMs), Number.MAX_SAFE_INTEGER, "maxBackoffMs")
        if (maxBackoffMs < initialBackoffMs) throw invalid("maxBackoffMs", "at least initialBackoffMs")
        const labels = options.labels
        const source: WatchSource = {
            filters: { type: ["service"], scope: ["swarm"] },
            readAll: async () => (await this.list(labels === undefined ? {} : { labels })).items,
            readOne: (id) => this.#statusOrNull(id, labels),
        }
        return Promise.resolve(this.#open(source, handler, { onError: options.onError, resyncIntervalMs, initialBackoffMs, maxBackoffMs }))
    }

    /** Stops every watch this instance started (and the ones `wait` holds). The Nest module calls it at application shutdown; plain Node calls it before exit. */
    async onApplicationShutdown(): Promise<void> {
        await Promise.all([...this.#watches].map((watch) => watch.stop()))
    }

    /** The job's log, the last `tailLines` lines up to `limitBytes`. A removed job has no log. */
    async logs(name: string, options: SwarmJobLogOptions = {}): Promise<SwarmJobLogs> {
        this.#engine.ensureOn()
        const tail = boundedOf(options.tailLines, DEFAULT_LOG_TAIL_LINES, MAX_LOG_TAIL_LINES, "tailLines")
        const maxBytes = boundedOf(options.limitBytes, DEFAULT_LOG_LIMIT_BYTES, MAX_LOG_LIMIT_BYTES, "limitBytes")
        const service = await this.#job(nameOf(name))
        const logs = await this.#engine.serviceLogs(service.ID, { tail, maxBytes })
        return { text: new TextDecoder().decode(logs.bytes), truncated: logs.truncated }
    }

    /** Removes the job's service, which stops its task. Answers false when there was no such job of this package. */
    async cancel(name: string): Promise<boolean> {
        this.#engine.ensureOn()
        try {
            const service = await this.#job(nameOf(name))
            return await this.#removeQuietly(service.ID)
        } catch (error) {
            if (isSwarmError(error, SWARM_ERROR_CODES.NotFound)) return false
            throw error
        }
    }

    /** The jobs this package created that carry `labels`, newest first, each with its status (two Engine calls in all). */
    async list(options: SwarmJobListOptions = {}): Promise<SwarmJobPage> {
        this.#engine.ensureOn()
        const services = (await this.#engine.listServices({ label: labelFilters(options.labels) })).filter(isJob)
        const tasks = services.length === 0 ? [] : await this.#engine.listTasks({ service: services.map(serviceNameOf) })
        const items = services
            .map((service) => jobStatusOf(service, tasksOf(service, tasks)))
            .sort((left, right) => (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0))
        return { items, next: null }
    }

    /**
     * Removes the finished jobs carrying `labels` that finished at least `olderThanMs` ago, and cancels the unfinished
     * ones past their deadline; pending and running jobs within their deadline stay. Swarm has no
     * `ttlSecondsAfterFinished`: run this on a schedule, after reading the logs you keep.
     */
    async reap(options: SwarmReapOptions): Promise<readonly SwarmReapedJob[]> {
        this.#engine.ensureOn()
        if (!Number.isSafeInteger(options.olderThanMs) || options.olderThanMs < 0) throw invalid("olderThanMs", "a whole number of at least 0")
        const now = this.#settings.clock.now()
        const reaped: SwarmReapedJob[] = []
        const page = await this.list(options.labels === undefined ? {} : { labels: options.labels })
        for (const status of page.items) {
            const reason = reapReasonOf(status, now, options.olderThanMs)
            if (reason !== null && (await this.#removeQuietly(status.id))) reaped.push({ name: status.name, id: status.id, phase: status.phase, reason })
        }
        return reaped
    }

    #open(source: WatchSource, handler: SwarmJobWatchHandler, config: WatchConfig): JobWatch {
        const watch: JobWatch = new JobWatch(this.#engine, this.#settings, source, handler, config, () => {
            this.#watches.delete(watch)
        })
        this.#watches.add(watch)
        return watch.start()
    }

    /** The job's status, or null when it is gone, is not a job of this package or does not carry `labels`. */
    async #statusOrNull(id: string, labels: Readonly<Record<string, string>> | undefined): Promise<SwarmJobStatus | null> {
        try {
            const status = await this.status(id)
            return labelsMatch(status, labels) ? status : null
        } catch (error) {
            if (isSwarmError(error, SWARM_ERROR_CODES.NotFound)) return null
            throw error
        }
    }

    async #expire(status: SwarmJobStatus, now: number): Promise<SwarmJobStatus> {
        await this.#removeQuietly(status.id)
        return {
            ...status,
            phase: "failed",
            finishedAt: new Date(now),
            failure: { reason: "DeadlineExceeded", message: "the job ran past its deadline and was cancelled", exitCode: null },
        }
    }

    async #removeQuietly(id: string): Promise<boolean> {
        try {
            await this.#engine.removeService(id)
            return true
        } catch (error) {
            if (isSwarmError(error, SWARM_ERROR_CODES.NotFound)) return false
            throw error
        }
    }

    async #job(idOrName: string): Promise<EngineService> {
        const service = await this.#engine.inspectService(idOrName)
        if (!isJob(service)) throw new SwarmError(SWARM_ERROR_CODES.NotFound, { context: { name: idOrName, reason: "not a job of this package" } })
        return service
    }
}
