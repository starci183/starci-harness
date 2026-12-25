import { randomUUID } from "node:crypto"
import { eachInOrder, isRecord } from "@starci/common"
import { tickDeliveryId } from "../delivery-id.ts"
import type { JobsHost, QueueBacklogEntry } from "../host.ts"
import { DEFAULT_RETENTION, retentionOf } from "../retention.ts"
import { QUEUE_ENVELOPE } from "./queue.contracts.ts"
import type { QueueDelivery, QueueHandler, QueueSchedulerDefinition } from "./queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "./queue.errors.ts"
import { QUEUE_LOG_EVENTS } from "./queue.log-events.ts"
import type { QueueRuntimeOptions } from "./queue.options.ts"
import { ATTEMPTS, BACKOFF_MS, DRAIN_MS, MAX_STALLED, PERSIST_TIMEOUT_MS, isCorrelationId } from "./queue.policy.ts"
import type {
    BrokerHolding,
    BullmqConnection,
    BullmqJob,
    BullmqQueue,
    BullmqTickOptions,
    BullmqWorker,
    QueueFactory,
    QueueTransport,
    TransportJob,
} from "./queue.transport.ts"

/** What the transport reads of the options. */
export type BullmqTransportOptions = Pick<QueueRuntimeOptions, "redisHost" | "redisPort" | "redisDb" | "redisPassword" | "prefix" | "retention">

/** A Redis client that sends a raw command. */
interface RedisCommands {
    call(command: string, ...args: (string | number)[]): Promise<unknown>
}

const sendsCommands = (client: object): client is RedisCommands => "call" in client && typeof client.call === "function"

/** True for a WAITAOF answer that counts the append-only file of this Redis. */
const writtenLocally = (answer: unknown): boolean => Array.isArray(answer) && Number(answer[0]) >= 1

/** `QueueTransport` on BullMQ, the only code of the package that speaks to it. */
export class BullmqTransport implements QueueTransport {
    readonly #options: BullmqTransportOptions
    readonly #factory: QueueFactory
    readonly #host: JobsHost
    readonly #queues = new Map<string, BullmqQueue>()
    readonly #workers: BullmqWorker[] = []

    constructor(options: BullmqTransportOptions, factory: QueueFactory, host: JobsHost) {
        this.#options = options
        this.#factory = factory
        this.#host = host
    }

    async add(job: TransportJob): Promise<void> {
        if (!isCorrelationId(job.correlationId)) throw new QueueError({ code: QUEUE_ERROR_CODES.CorrelationInvalid })
        const { payload, correlationId, workspaceId, dueAt } = job
        await this.#queueOf(job.queue).add(
            job.job,
            { schema: QUEUE_ENVELOPE, kind: "enqueued", job: job.job, payload, correlationId, workspaceId, dueAt },
            { jobId: job.jobId, ...this.#kept(job.queue) },
        )
    }

    /**
     * Waits for the append-only file of each queue's connection, then asks for every job: a Redis that restarted meanwhile answers the wait at once on its new connection, and only a job it
     * read back from the file is still there.
     */
    async persist(jobs: readonly Pick<TransportJob, "queue" | "jobId">[]): Promise<void> {
        await eachInOrder([...new Set(jobs.map((job) => job.queue))], async (queue) => {
            const client = await this.#queueOf(queue).getBackend().client
            const written = sendsCommands(client) && writtenLocally(await client.call("WAITAOF", 1, 0, PERSIST_TIMEOUT_MS))
            if (!written) throw new QueueError({ code: QUEUE_ERROR_CODES.NotPersisted, params: { queue } })
        })
        await eachInOrder(jobs, async ({ queue, jobId }) => {
            if ((await this.#queueOf(queue).getJobState(jobId)) === "unknown") throw new QueueError({ code: QUEUE_ERROR_CODES.JobLost, params: { queue, jobId } })
        })
    }

    /** A failed job is removed first, for BullMQ ignores an id it still holds. A finished one is left: its handler returned, so it is over, whatever the row says. */
    async ensure(job: TransportJob): Promise<BrokerHolding> {
        const queue = this.#queueOf(job.queue)
        const state = await queue.getJobState(job.jobId)
        if (state === "completed") return "finished"
        if (state !== "unknown" && state !== "failed") return "held"
        if (state === "failed") await queue.remove(job.jobId)
        await this.add(job)
        return "added"
    }

    async upsertScheduler(scheduler: QueueSchedulerDefinition): Promise<void> {
        const job = scheduler.job ?? scheduler.queue
        const repeat = "everyMs" in scheduler ? { every: scheduler.everyMs } : { pattern: scheduler.cron, tz: scheduler.timeZone ?? "UTC" }
        await this.#queueOf(scheduler.queue).upsertJobScheduler(scheduler.id, repeat, {
            name: job,
            data: { schema: QUEUE_ENVELOPE, kind: "scheduled", job, payload: scheduler.payload ?? {} },
            opts: this.#kept(scheduler.queue),
        })
    }

    async holdsScheduler(scheduler: QueueSchedulerDefinition): Promise<boolean> {
        const held = await this.#queueOf(scheduler.queue).getJobScheduler(scheduler.id)
        return held !== undefined && held !== null
    }

    work(handler: QueueHandler, concurrency: number): void {
        const { queue } = handler
        const worker = this.#factory.worker(
            queue,
            async (job) => {
                const deferral = await handler.handle(deliveryOf(queue, job))
                if (deferral !== undefined) this.#host.logger.info(QUEUE_LOG_EVENTS.Deferred, { queue, jobId: job.id ?? "", reason: deferral.reason, afterMs: deferral.afterMs })
                return deferral
            },
            { ...this.#connection(), concurrency, maxStalledCount: MAX_STALLED },
        )
        worker.on("error", (cause) => { this.#host.logger.error(QUEUE_LOG_EVENTS.WorkerFailed, cause, { queue }) })
        this.#workers.push(worker)
    }

    async backlog(queues: readonly string[]): Promise<readonly QueueBacklogEntry[]> {
        const entries: QueueBacklogEntry[] = []
        await eachInOrder(queues, async (queue) => {
            const counts = await this.#queueOf(queue).getJobCounts("waiting", "delayed")
            entries.push({ queue, count: (counts.waiting ?? 0) + (counts.delayed ?? 0) })
        })
        return entries
    }

    async drain(): Promise<void> {
        if (this.#workers.length === 0) return
        let cancel = (): void => undefined
        const late = new Promise<void>((resolve) => { cancel = this.#host.timer.schedule(resolve, DRAIN_MS) })
        try {
            await Promise.race([Promise.all(this.#workers.map((worker) => worker.pause())), late])
        } finally {
            cancel()
        }
    }

    async close(): Promise<void> {
        await Promise.all(this.#workers.map((worker) => worker.close(true)))
        await Promise.all([...this.#queues.values()].map((queue) => queue.close()))
    }

    #kept(queue: string): BullmqTickOptions {
        const { completedSeconds, failedSeconds } = retentionOf(this.#options.retention ?? DEFAULT_RETENTION, queue)
        return { attempts: ATTEMPTS, backoff: { type: "exponential", delay: BACKOFF_MS }, removeOnComplete: { age: completedSeconds }, removeOnFail: { age: failedSeconds } }
    }

    #connection(): BullmqConnection {
        const { prefix, redisHost: host, redisPort: port, redisDb: db, redisPassword } = this.#options
        return { prefix, connection: { host, port, db, ...(redisPassword === undefined ? {} : { password: redisPassword.reveal() }), maxRetriesPerRequest: null } }
    }

    #queueOf(name: string): BullmqQueue {
        const known = this.#queues.get(name)
        if (known !== undefined) return known
        const created = this.#factory.queue(name, this.#connection())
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
        return { id: tickDeliveryId(id), queue, job, workspaceId: null, dueAt: null, correlationId: isCorrelationId(id) ? id : randomUUID(), payload: { tickId: id, ...payload } }
    if (kind !== "enqueued" || !isCorrelationId(correlationId)) throw malformed(queue)
    return { id, queue, job, workspaceId: typeof workspaceId === "string" ? workspaceId : null, dueAt: typeof dueAt === "number" ? dueAt : null, correlationId, payload }
}

const malformed = (queue: string): QueueError => new QueueError({ code: QUEUE_ERROR_CODES.MalformedMessage, params: { queue } })
