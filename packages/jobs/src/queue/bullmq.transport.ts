import { randomUUID } from "node:crypto"
import type { OnModuleInit } from "@nestjs/common"
import { eachInOrder, isRecord } from "@starci/common"
import type { JobsQueryRunner } from "../database.ts"
import { tickDeliveryId } from "../delivery-id.ts"
import type { JobsHost, QueueBacklogEntry } from "../host.ts"
import { COMPLETED_COUNT, DEFAULT_RETENTION, FAILED_COUNT, retentionOf } from "../retention.ts"
import { QUEUE_ENVELOPE } from "./queue.contracts.ts"
import type { QueueDelivery, QueueHandler, QueueSchedulerDefinition } from "./queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { QueueRuntimeOptions } from "./queue.options.ts"
import { ATTEMPTS, BACKOFF_MS, BROKER_TIMEOUT_MS, DRAIN_MS, EVENTS_KEPT, MAX_STALLED, PERSIST_TIMEOUT_MS, WRITTEN_KEY_SECONDS, isCorrelationId, isQueueName } from "./queue.policy.ts"
import type {
    BrokerHolding,
    BullmqClient,
    BullmqConnection,
    BullmqJob,
    BullmqQueue,
    BullmqTickOptions,
    BullmqWorker,
    QueueFactory,
    QueueTransport,
    RedisClient,
    TransportJob,
} from "./queue.transport.ts"

/** What the transport reads of the options. */
export type BullmqTransportOptions = Pick<QueueRuntimeOptions, "schema" | "redis" | "retention">

/** A Redis client that sends a raw command. */
interface RedisCommands {
    call(command: string, ...args: (string | number)[]): Promise<unknown>
}

const sendsCommands = (client: object): client is RedisCommands => "call" in client && typeof client.call === "function"

/** True for a WAITAOF answer that counts the append-only file of this Redis. */
const writtenLocally = (answer: unknown): boolean => Array.isArray(answer) && Number(answer[0]) >= 1

/** True for the answer of a Redis that does not let the app ask who is connected: a managed one takes the command away, or the user of the app may not send it. */
const isRefusedCommand = (cause: unknown): boolean => cause instanceof Error && /^(?:NOPERM|ERR unknown (?:sub)?command)/u.test(cause.message)

/**
 * `QueueTransport` on BullMQ, the only code of the package that speaks to it. Every key starts with the prefix of the app, the name of its database and the schema: two registrations that
 * share a Redis have queues of the same name (the sweep has one everywhere), and a worker of the one would take the jobs of the other, find no row for them and end them.
 */
export class BullmqTransport implements QueueTransport, OnModuleInit {
    readonly #options: BullmqTransportOptions
    readonly #manager: JobsQueryRunner
    readonly #factory: QueueFactory
    readonly #host: JobsHost
    readonly #queues = new Map<string, BullmqQueue>()
    readonly #workers: BullmqWorker[] = []
    #prefix: Promise<string> | undefined
    #writer: RedisClient | undefined
    #areWorkersTold = true

    constructor(options: BullmqTransportOptions, manager: JobsQueryRunner, factory: QueueFactory, host: JobsHost) {
        this.#options = options
        this.#manager = manager
        this.#factory = factory
        this.#host = host
    }

    /** Reads the name of the database before the relay holds a transaction: a pool of one connection could not answer it then. */
    async onModuleInit(): Promise<void> {
        await this.#keyPrefix()
    }

    add(job: TransportJob): Promise<void> {
        return this.#inTime(async () => {
            assertSafe(job)
            await this.#add(job)
        })
    }

    async #add(job: TransportJob): Promise<void> {
        const { payload, correlationId, workspaceId, dueAt } = job
        await (await this.#queueOf(job.queue)).add(
            job.job,
            { schema: QUEUE_ENVELOPE, kind: "enqueued", job: job.job, payload, correlationId, workspaceId, dueAt },
            { jobId: job.jobId, ...this.#kept(job.queue) },
        )
    }

    /**
     * Waits until all that was written before has reached the append-only file, then asks for every job: a Redis that restarted meanwhile answers the wait at once on its new connection, and
     * only a job it read back from the file is still there.
     */
    persist<Job extends Pick<TransportJob, "queue" | "jobId">>(jobs: readonly Job[]): Promise<readonly Job[]> {
        return this.#inTime(() => this.#persist(jobs))
    }

    async #persist<Job extends Pick<TransportJob, "queue" | "jobId">>(jobs: readonly Job[]): Promise<readonly Job[]> {
        if (jobs.length === 0) return []
        const connection = await this.#connection()
        const writer = this.#ownClient(connection)
        // the wait is for the last write of the connection that asks, so it writes one of its own behind the jobs
        await writer.set(`${connection.prefix}:written`, "1", "EX", WRITTEN_KEY_SECONDS)
        if (!writtenLocally(await writer.call("WAITAOF", 1, 0, PERSIST_TIMEOUT_MS))) throw new QueueError({ code: QUEUE_ERROR_CODES.NotPersisted })
        const states = await Promise.all(jobs.map(async ({ queue, jobId }) => (await this.#queueOf(queue)).getJobState(jobId)))
        return jobs.filter((_, index) => states[index] === "unknown")
    }

    /**
     * BullMQ ignores an id it still holds, so one it gave up or finished is removed first. Finished says only that a handler returned once: whether the job is over stands in the database,
     * which may have lost its last commits (a failover, a restore). A job that is over is answered so when it is claimed, and does not run again.
     */
    ensure(job: TransportJob): Promise<BrokerHolding> {
        return this.#inTime(() => this.#ensure(job))
    }

    async #ensure(job: TransportJob): Promise<BrokerHolding> {
        assertSafe(job)
        const queue = await this.#queueOf(job.queue)
        const state = await queue.getJobState(job.jobId)
        const over = state === "failed" || state === "completed"
        if (state !== "unknown" && !over) return "held"
        if (over) await queue.remove(job.jobId)
        await this.#add(job)
        return "added"
    }

    async upsertScheduler(scheduler: QueueSchedulerDefinition, registered = false): Promise<void> {
        const job = scheduler.job ?? scheduler.queue
        const repeat = "everyMs" in scheduler ? { every: scheduler.everyMs } : { pattern: scheduler.cron, tz: scheduler.timeZone ?? "UTC" }
        const template = { name: job, data: { schema: QUEUE_ENVELOPE, kind: "scheduled", ...(registered ? { registered } : {}), job, payload: scheduler.payload ?? {} }, opts: this.#kept(scheduler.queue) } as const
        await this.#asked(scheduler.queue, (queue) => queue.upsertJobScheduler(scheduler.id, repeat, template))
    }

    async holdsScheduler(scheduler: QueueSchedulerDefinition): Promise<boolean> {
        const held = await this.#asked(scheduler.queue, (queue) => queue.getJobScheduler(scheduler.id))
        return held !== undefined && held !== null
    }

    async dropScheduler(queue: string, id: string): Promise<void> {
        await this.#asked(queue, (held) => held.removeJobScheduler(id))
    }

    async isWorked(queue: string): Promise<boolean | undefined> {
        const clients = await this.#asked(queue, (held) => held.getWorkers().catch((cause: unknown): readonly BullmqClient[] => {
            if (!isRefusedCommand(cause)) throw cause
            return [{}]
        }))
        // BullMQ makes up one client for a Redis that does not know the command: by it every queue would count as worked
        if (clients.every(({ rawname }) => rawname !== undefined)) return clients.length > 0
        if (this.#areWorkersTold) this.#host.logger.warn(QUEUE_LOG_EVENTS.WorkersNotTold, { missing: "the jobs of queues no process works, and the alarm for such a queue" })
        this.#areWorkersTold = false
        return undefined
    }

    async answers(): Promise<void> {
        const [queue] = this.#queues.values()
        if (queue === undefined) return
        await this.#inTime(async () => {
            const client = await queue.getBackend().client
            if (sendsCommands(client)) await client.call("PING")
        })
    }

    async work(handler: QueueHandler, concurrency: number): Promise<void> {
        const { queue } = handler
        const connection = await this.#connection()
        const worker = this.#factory.worker(
            queue,
            async (job) => {
                const deferral = await handler.handle(deliveryOf(queue, job))
                if (deferral !== undefined) this.#host.logger.info(QUEUE_LOG_EVENTS.Deferred, { queue, jobId: job.id ?? "", reason: deferral.reason, afterMs: deferral.afterMs })
                return deferral
            },
            { ...connection, concurrency, maxStalledCount: MAX_STALLED },
        )
        worker.on("error", (cause) => { this.#host.logger.error(QUEUE_LOG_EVENTS.WorkerFailed, cause, { queue }) })
        this.#workers.push(worker)
    }

    async backlog(queues: readonly string[]): Promise<readonly QueueBacklogEntry[]> {
        const entries: QueueBacklogEntry[] = []
        await eachInOrder(queues, async (queue) => {
            const { waiting = 0, delayed = 0 } = await this.#asked(queue, (held) => held.getJobCounts("waiting", "delayed"))
            entries.push({ queue, count: waiting + (delayed === 0 ? 0 : Math.max(0, delayed - (await this.#ticksToCome(queue)))) })
        })
        return entries
    }

    /** How many schedules of the queue have a tick that is not due: BullMQ keeps the next one of each among the delayed jobs. */
    async #ticksToCome(queue: string): Promise<number> {
        const now = this.#host.clock.now().getTime()
        return (await this.#asked(queue, (held) => held.getJobSchedulers())).filter(({ next }) => typeof next === "number" && next > now).length
    }

    async drain(): Promise<void> {
        if (this.#workers.length === 0) return
        await this.#atMost(DRAIN_MS, Promise.all(this.#workers.map((worker) => worker.pause())))
    }

    /** A client whose Redis is away never finishes closing, and would try to reach it for as long as the process lives: once the time is over its connection is ended. */
    async close(): Promise<void> {
        this.#writer?.disconnect()
        const queues = [...this.#queues.values()]
        const closed = await this.#atMost(DRAIN_MS, Promise.all([...this.#workers.map((worker) => worker.close(true)), ...queues.map((queue) => queue.close())]))
        // not awaited: the end of a connection that is only being tried again is never told
        if (closed === undefined) for (const client of [...this.#workers, ...queues]) client.disconnect().catch(() => undefined)
    }

    #asked<T>(name: string, ask: (queue: BullmqQueue) => Promise<T>): Promise<T> {
        return this.#inTime(async () => ask(await this.#queueOf(name)))
    }

    /** Waits for an answer of Redis and no longer than `BROKER_TIMEOUT_MS`: its client queues what it is asked while Redis is away, and would keep the caller, and the transaction it holds, for as long. */
    async #inTime<T>(ask: () => Promise<T>): Promise<T> {
        const answer = await this.#atMost(BROKER_TIMEOUT_MS, ask().then((value) => ({ value })))
        if (answer === undefined) throw new QueueError({ code: QUEUE_ERROR_CODES.BrokerSilent })
        return answer.value
    }

    /** What `work` answers, or undefined once the time is over. */
    async #atMost<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
        let cancel = (): void => undefined
        const late = new Promise<undefined>((resolve) => { cancel = this.#host.timer.schedule(() => { resolve(undefined) }, ms) })
        try {
            return await Promise.race([work, late])
        } finally {
            cancel()
        }
    }

    #kept(queue: string): BullmqTickOptions {
        const { completedSeconds, failedSeconds, completedCount = COMPLETED_COUNT, failedCount = FAILED_COUNT } = retentionOf(this.#options.retention ?? DEFAULT_RETENTION, queue)
        return { attempts: ATTEMPTS, backoff: { type: "exponential", delay: BACKOFF_MS }, removeOnComplete: { age: completedSeconds, count: completedCount }, removeOnFail: { age: failedSeconds, count: failedCount } }
    }

    #keyPrefix(): Promise<string> {
        const { redis, schema } = this.#options
        this.#prefix ??= this.#manager.query<{ readonly database: string }[]>("select current_database() as database").then(
            (rows) => [redis.prefix, ...rows.map((row) => row.database), schema].join(":"),
            (cause: unknown) => {
                this.#prefix = undefined
                throw cause
            },
        )
        return this.#prefix
    }

    async #connection(): Promise<BullmqConnection> {
        const { host, port, db, password } = this.#options.redis
        return { prefix: await this.#keyPrefix(), connection: { host, port, db, ...(password === undefined ? {} : { password: password.reveal() }), maxRetriesPerRequest: null } }
    }

    /** Redis answers nothing else on a connection that waits for the file: on that of a queue every look would stand behind the wait. */
    #ownClient(connection: BullmqConnection): RedisClient {
        if (this.#writer === undefined) {
            this.#writer = this.#factory.client(connection)
            this.#writer.on("error", (cause) => { this.#host.logger.error(QUEUE_LOG_EVENTS.QueueFailed, cause, { client: "written" }) })
        }
        return this.#writer
    }

    async #queueOf(name: string): Promise<BullmqQueue> {
        const connection = await this.#connection()
        const known = this.#queues.get(name)
        if (known !== undefined) return known
        const created = this.#factory.queue(name, { ...connection, streams: { events: { maxLen: EVENTS_KEPT } } })
        created.on("error", (cause) => { this.#host.logger.error(QUEUE_LOG_EVENTS.QueueFailed, cause, { queue: name }) })
        this.#queues.set(name, created)
        return created
    }
}

/** Checks the envelope and makes the delivery. A tick has no request behind it and no row: its own id is its correlation id when it is a safe one. */
const deliveryOf = (queue: string, { id = "", data }: BullmqJob): QueueDelivery => {
    if (!isRecord(data) || data.schema !== QUEUE_ENVELOPE || !isRecord(data.payload) || typeof data.job !== "string" || data.job === "") throw malformed(queue)
    const { kind, job, payload, correlationId, workspaceId, dueAt } = data
    if (kind === "scheduled")
        return { id: tickDeliveryId(id), queue, job, workspaceId: null, dueAt: null, registered: data.registered === true, correlationId: isCorrelationId(id) ? id : randomUUID(), payload: { tickId: id, ...payload } }
    if (kind !== "enqueued" || !isCorrelationId(correlationId)) throw malformed(queue)
    return { id, queue, job, workspaceId: typeof workspaceId === "string" ? workspaceId : null, dueAt: typeof dueAt === "number" ? dueAt : null, correlationId, payload }
}

const assertSafe = ({ queue, correlationId }: TransportJob): void => {
    if (!isQueueName(queue)) throw new QueueError({ code: QUEUE_ERROR_CODES.NameInvalid, params: { queue } })
    if (!isCorrelationId(correlationId)) throw new QueueError({ code: QUEUE_ERROR_CODES.CorrelationInvalid })
}

const malformed = (queue: string): QueueError => new QueueError({ code: QUEUE_ERROR_CODES.MalformedMessage, params: { queue } })
