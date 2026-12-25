import type { BULLMQ_JOB_SCHEMA, QueueHandler, QueueHandling, QueueSchedulerDefinition } from "./queue.contracts"

/** What the broker answers for a job asked for again: it still holds it, it has finished it, or it had lost it and was given it again. */
export type BrokerHolding = "held" | "finished" | "added"

/** A job the relay added: its queue and its id, the outbox row id. */
export interface QueuedJob {
    /** The queue the job was added to. */
    readonly queue: string
    /** The job id: the outbox row id, or a resume's `<id>.r<n>`. */
    readonly jobId: string
}

/** BullMQ as the queue capability sees it: the one port the BullMQ client implements. */
export interface QueueTransport {
    /** Adds the job to its queue with `jobId`; adding an id BullMQ already holds changes nothing, so a repeated relay pass is harmless. */
    add(queue: string, jobId: string, payload: object, correlationId: string): Promise<void>
    /**
     * Resolves once Redis has written the jobs to its append-only file and still holds each of them; it throws otherwise, so the
     * relay marks an outbox row sent only when its job survives a Redis crash.
     */
    persist(jobs: ReadonlyArray<QueuedJob>): Promise<void>
    /** Adds the job again when the broker lost it or keeps it as failed, and says what the broker held. */
    ensure(queue: string, jobId: string, payload: object, correlationId: string): Promise<BrokerHolding>
    /** True while the broker holds the scheduler of the definition's id. */
    holdsScheduler(scheduler: QueueSchedulerDefinition): Promise<boolean>
    /** Creates or updates a job scheduler by its id. */
    upsertScheduler(scheduler: QueueSchedulerDefinition): Promise<void>
    /** Starts a worker of the queue the handler names that runs it for every job, `concurrency` at a time. */
    work(handler: QueueHandler, concurrency: number): Promise<void>
    /** Resolves after `ms` milliseconds: the only clock of the relay loop. */
    wait(ms: number): Promise<void>
    /** Closes every queue and worker. */
    close(): Promise<void>
}

/** The Redis a driver object connects to. */
export interface BullmqRedis {
    /** The host. */
    readonly host: string
    /** The port. */
    readonly port: number
    /** The Redis database that holds this app's queue state. */
    readonly db: number
    /** The password of the declared Redis; absent for a local Redis without auth. */
    readonly password?: string
    /** BullMQ answers to commands only through a client that does not retry on its own. */
    readonly maxRetriesPerRequest: number | null
}

/** The Redis options every queue and worker of the app shares. */
export interface BullmqConnection {
    /** The key prefix of the app. */
    readonly prefix: string
    /** The Redis the driver connects to. */
    readonly connection: BullmqRedis
}

/** The options a worker is built with: the shared connection plus its concurrency. */
export interface BullmqWorkerOptions extends BullmqConnection {
    /** How many jobs the worker runs at a time. */
    readonly concurrency: number
    /** How often BullMQ hands a job out again whose worker stopped in the middle; past it the job ends as failed in Redis alone. */
    readonly maxStalledCount: number
}

/** The wait between two tries of a job. */
export interface BullmqBackoff {
    /** The backoff shape. */
    readonly type: string
    /** The first wait, in milliseconds. */
    readonly delay: number
}

/** How long a finished job is kept. */
export interface BullmqRetention {
    /** The seconds a finished job is kept. */
    readonly age: number
}

/** The options the transport fixes on every job it adds. */
export interface BullmqJobOptions extends BullmqSchedulerJobOptions {
    /** The id BullMQ dedupes on: the outbox row id. */
    readonly jobId: string
    /** The wait between two tries. */
    readonly backoff: BullmqBackoff
}

/** The options a scheduler fixes on the jobs it fires. */
export interface BullmqSchedulerJobOptions {
    /** How long a finished job is kept. */
    readonly removeOnComplete: BullmqRetention
    /** How long failed copies remain. */
    readonly removeOnFail: BullmqRetention
    /** How many times BullMQ tries the tick. */
    readonly attempts: number
}

/** The job a scheduler fires. */
export interface BullmqJobTemplate {
    /** The job name, which is the queue name. */
    readonly name: string
    /** The payload of every tick. */
    readonly data: BullmqJobData
    /** The options of every tick. */
    readonly opts: BullmqSchedulerJobOptions
}

/** A Redis connection that sends a raw command: BullMQ's ioredis client forwards `call` to ioredis. */
export interface BullmqCommands {
    /** Sends one command with its arguments and answers its reply. */
    call(command: string, ...args: Array<string | number>): Promise<unknown>
}

/** The Redis backend of a queue: it owns the connection the queue adds its jobs through. */
export interface BullmqBackend {
    /** The connection the queue adds its jobs through; BullMQ types it without its raw `call`. */
    readonly client: Promise<object>
}

/** A BullMQ driver whose infrastructure failures must use the application logger. */
export interface BullmqErrorSource {
    /** Subscribes before asynchronous driver errors can fall back to the driver's raw console. */
    on(event: "error", listener: (cause: Error) => void): unknown
}

/** Repeat cadence accepted by BullMQ's `upsertJobScheduler`. */
export type BullmqSchedulerRepeat =
    | { readonly every: number }
    | { readonly pattern: string; readonly tz: string }

/** A queue as the transport uses it. */
export interface BullmqQueue extends BullmqErrorSource {
    /** The Redis backend of the queue. */
    getBackend(): BullmqBackend
    /** Adds the job; an id BullMQ already holds makes the add a no-op. */
    add(name: string, payload: BullmqJobData, options: BullmqJobOptions): Promise<unknown>
    /** The state of the job, `unknown` when Redis does not hold it. */
    getJobState(jobId: string): Promise<string>
    /** Removes the job, whatever its state. */
    remove(jobId: string): Promise<unknown>
    /** The scheduler of the id; undefined when Redis does not hold it. */
    getJobScheduler(id: string): Promise<unknown>
    /** Creates or updates the scheduler by its id. */
    upsertJobScheduler(id: string, repeat: BullmqSchedulerRepeat, template: BullmqJobTemplate): Promise<unknown>
    /** Closes the queue. */
    close(): Promise<void>
}

/** A job as a worker receives it: the fields the transport translates into a QueueDelivery. */
export interface BullmqJob {
    /** The job id; a tick the scheduler fires can have none. */
    readonly id?: string
    /** Stored data is untrusted: queued jobs can also carry the raw payload written before envelopes. */
    readonly data: unknown
}

/** Runs one job; a deferral puts it back until its instant. */
export type BullmqProcessor = (job: BullmqJob) => Promise<QueueHandling>

/** The durable job data: an enqueued job propagates its id; a scheduler starts a new root per tick. */
export type BullmqJobData = {
    /** Distinguishes infrastructure envelopes from arbitrary raw payload fields. */
    readonly schema: typeof BULLMQ_JOB_SCHEMA
} & (
    | { readonly kind: "enqueued"; readonly correlationId: string; readonly payload: object }
    | { readonly kind: "scheduled"; readonly payload: object }
)

/** A worker as the transport uses it. */
export interface BullmqWorker extends BullmqErrorSource {
    /** Stops the worker; `force` drops the jobs it is still running. */
    close(force?: boolean): Promise<void>
}

/** Builds the BullMQ objects; the module provides it so a spec can double it through the injection token. */
export interface QueueFactory {
    /** The queue of the name over the shared connection. */
    queue(name: string, options: BullmqConnection): BullmqQueue
    /** A worker that runs the processor for every job of the queue. */
    worker(name: string, processor: BullmqProcessor, options: BullmqWorkerOptions): BullmqWorker
}
