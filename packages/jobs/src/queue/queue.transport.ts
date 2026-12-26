import type { QUEUE_ENVELOPE, QueueDeferral, QueueHandler, QueueHandling, QueueSchedulerDefinition } from "./queue.contracts.ts"
import type { QueueBacklogEntry } from "../host.ts"

/** One job as the relay and a redelivery hand it to the broker. */
export interface TransportJob {
    /** The queue. */
    readonly queue: string
    /** The id BullMQ holds it under: the row id, `<id>.r<n>` after a resume. */
    readonly jobId: string
    /** The job inside the queue. */
    readonly job: string
    /** The payload. */
    readonly payload: object
    /** The id of the request that caused it. */
    readonly correlationId: string
    /** The workspace, or null. */
    readonly workspaceId: string | null
    /** When it became due, in epoch milliseconds. */
    readonly dueAt: number
}

/** What the broker held of a job it was asked for: it still has it to do, or it did not and was given it. */
export type BrokerHolding = "held" | "added"

/** The broker as the queue half sees it. */
export interface QueueTransport {
    /** Adds the job; an id the broker already holds changes nothing, so a repeated look is harmless. */
    add(job: TransportJob): Promise<void>
    /** Waits until Redis has written the jobs to its append-only file, and answers those it does not hold after that; throws when it does not write them in time. */
    persist<Job extends Pick<TransportJob, "queue" | "jobId">>(jobs: readonly Job[]): Promise<readonly Job[]>
    /** Adds the job unless the broker still has it to do: also one it lost, gave up or holds as finished. */
    ensure(job: TransportJob): Promise<BrokerHolding>
    /** Creates or updates a schedule by its id; `registered` for one every process of the app registers at its start. */
    upsertScheduler(scheduler: QueueSchedulerDefinition, registered?: boolean): Promise<void>
    /** True while the broker holds the schedule. */
    holdsScheduler(scheduler: QueueSchedulerDefinition): Promise<boolean>
    /** Removes a schedule; one that is gone changes nothing. */
    dropScheduler(queue: string, id: string): Promise<void>
    /** True while some process works the queue; undefined when Redis refuses to say who is connected. */
    isWorked(queue: string): Promise<boolean | undefined>
    /** Resolves when Redis answers; throws when it does not in time. */
    answers(): Promise<void>
    /** Starts a worker of the handler's queue. */
    work(handler: QueueHandler, concurrency: number): Promise<void>
    /** The jobs waiting or delayed in each of the queues, without the next tick of a schedule, which is not due. */
    backlog(queues: readonly string[]): Promise<readonly QueueBacklogEntry[]>
    /** Takes no more work and gives the running deliveries a bounded time to settle. */
    drain(): Promise<void>
    /** Closes every worker and queue. */
    close(): Promise<void>
}

/** The Redis every queue and worker of a process shares. */
export interface BullmqConnection {
    /** What every key starts with. */
    readonly prefix: string
    /** The address; BullMQ needs a client that does not give up a command by itself. */
    readonly connection: { readonly host: string; readonly port: number; readonly db: number; readonly password?: string; readonly maxRetriesPerRequest: null }
}

/** How a queue is built. */
export interface BullmqQueueOptions extends BullmqConnection {
    /** How much of the list of its events BullMQ keeps. */
    readonly streams: { readonly events: { readonly maxLen: number } }
}

/** How a worker is built. */
export interface BullmqWorkerOptions extends BullmqConnection {
    /** How many jobs it runs at once. */
    readonly concurrency: number
    /** How often BullMQ brings a job again whose worker stopped in the middle. */
    readonly maxStalledCount: number
}

/** How a tick is kept and tried. */
export interface BullmqTickOptions {
    /** How long a completed job is kept, in seconds, and how many of them. */
    readonly removeOnComplete: { readonly age: number; readonly count: number }
    /** How long a failed job is kept, in seconds, and how many of them. */
    readonly removeOnFail: { readonly age: number; readonly count: number }
    /** How often a delivery that threw comes again. */
    readonly attempts: number
    /** The wait between two of them. */
    readonly backoff: { readonly type: string; readonly delay: number }
}

/** How a job is added. */
export interface BullmqJobOptions extends BullmqTickOptions {
    /** The id BullMQ knows the job by. */
    readonly jobId: string
}

/** What Redis holds of a job. */
export type BullmqJobData = { readonly schema: typeof QUEUE_ENVELOPE; readonly job: string; readonly payload: object } & (
    | { readonly kind: "enqueued"; readonly correlationId: string; readonly workspaceId: string | null; readonly dueAt: number }
    | { readonly kind: "scheduled"; readonly registered?: true }
)

/** A client whose errors go to the log of the app. */
interface BullmqErrorSource {
    on(event: "error", listener: (cause: Error) => void): unknown
}

/** The interval or cron of a schedule. */
export type BullmqRepeat = { readonly every: number } | { readonly pattern: string; readonly tz: string }

/** A connected client as BullMQ reads it from Redis. */
export interface BullmqClient {
    /** Its name at Redis; absent on the entry BullMQ makes up for a Redis that does not know the command. */
    readonly rawname?: string
}

/** A schedule as BullMQ keeps it. */
export interface BullmqScheduled {
    /** When its next tick is due, in epoch milliseconds. */
    readonly next?: number | null
}

/** A BullMQ queue as the transport uses it. */
export interface BullmqQueue extends BullmqErrorSource {
    getBackend(): { readonly client: Promise<object> }
    add(name: string, data: BullmqJobData, options: BullmqJobOptions): Promise<unknown>
    getJobState(jobId: string): Promise<string>
    remove(jobId: string): Promise<unknown>
    getJobScheduler(id: string): Promise<unknown>
    removeJobScheduler(id: string): Promise<unknown>
    getWorkers(): Promise<readonly BullmqClient[]>
    getJobSchedulers(): Promise<readonly BullmqScheduled[]>
    getJobCounts(...states: string[]): Promise<Record<string, number>>
    /** Ends its connection without a word to Redis. */
    disconnect(): Promise<void>
    upsertJobScheduler(id: string, repeat: BullmqRepeat, template: { readonly name: string; readonly data: BullmqJobData; readonly opts: BullmqTickOptions }): Promise<unknown>
    close(): Promise<void>
}

/** A job as a worker receives it; what it holds is not trusted. */
export interface BullmqJob {
    /** The id. */
    readonly id?: string
    /** The envelope. */
    readonly data: unknown
}

/** Runs one job; a deferral puts it back. */
export type BullmqProcessor = (job: BullmqJob) => Promise<QueueHandling>

/** A BullMQ worker as the transport uses it. */
export interface BullmqWorker extends BullmqErrorSource {
    /** Takes no more jobs and resolves when the running ones have settled. */
    pause(): Promise<void>
    /** Closes it; `force` does not wait for running jobs. */
    close(force?: boolean): Promise<void>
    /** Ends its connections without a word to Redis. */
    disconnect(): Promise<void>
}

/** A Redis client of the package's own, beside those of BullMQ. */
export interface RedisClient extends BullmqErrorSource {
    set(key: string, value: string, unit: "EX", seconds: number): Promise<unknown>
    call(command: string, ...args: (string | number)[]): Promise<unknown>
    /** Ends the connection without a word to Redis. */
    disconnect(): void
}

/** Builds the clients of Redis. */
export interface QueueFactory {
    /** A client of its own. */
    client(options: BullmqConnection): RedisClient
    /** The queue of that name. */
    queue(name: string, options: BullmqQueueOptions): BullmqQueue
    /** A worker of that queue. */
    worker(name: string, processor: BullmqProcessor, options: BullmqWorkerOptions): BullmqWorker
}

/** The wait of a deferral as the broker takes it: whole milliseconds, at least one. */
export const waitOf = (deferral: QueueDeferral): number => Math.max(1, Math.ceil(deferral.afterMs))
