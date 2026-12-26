import type { EntityManager } from "typeorm"
import type { JobsHost, JobsLogFields } from "../src/host.ts"
import type { QueueHandler, QueueSchedulerDefinition } from "../src/queue/queue.contracts.ts"
import { QUEUE_ERROR_CODES, QueueError } from "../src/queue/queue.errors.ts"
import type {
    BrokerHolding,
    BullmqClient,
    BullmqJobData,
    BullmqJobOptions,
    BullmqProcessor,
    BullmqQueue,
    BullmqQueueOptions,
    BullmqScheduled,
    BullmqWorkerOptions,
    QueueFactory,
    QueueTransport,
    RedisClient,
    TransportJob,
} from "../src/queue/queue.transport.ts"

/** One line of the recorded log. */
export interface LoggedLine {
    readonly level: "info" | "warn" | "error"
    readonly event: string
    readonly fields: JobsLogFields | undefined
}

/** A host that records, with a clock and a timer the spec moves. */
export class RecordingHost implements JobsHost {
    readonly lines: LoggedLine[] = []
    readonly scopes: string[] = []
    readonly waits: { readonly callback: () => void; readonly delayMs: number; cancelled: boolean }[] = []
    readonly backlogs: (() => Promise<readonly { readonly queue: string; readonly count: number }[]>)[] = []
    at = new Date("2026-01-01T00:00:00.000Z")
    readonly logger = {
        info: (event: string, fields?: JobsLogFields): void => { this.lines.push({ level: "info", event, fields }) },
        warn: (event: string, fields?: JobsLogFields): void => { this.lines.push({ level: "warn", event, fields }) },
        error: (event: string, _cause: unknown, fields?: JobsLogFields): void => { this.lines.push({ level: "error", event, fields }) },
    }
    readonly clock = { now: (): Date => this.at }
    readonly timer = {
        schedule: (callback: () => void, delayMs: number): (() => void) => {
            const wait = { callback, delayMs, cancelled: false }
            this.waits.push(wait)
            return () => { wait.cancelled = true }
        },
    }
    readonly correlation = {
        run: <T>(correlationId: string, work: () => T): T => {
            this.scopes.push(correlationId)
            return work()
        },
    }
    readonly metrics = { pickedUp: (): void => undefined, backlog: (read: () => Promise<readonly { readonly queue: string; readonly count: number }[]>): void => { this.backlogs.push(read) } }

    /** Moves the clock. */
    pass(ms: number): void {
        this.at = new Date(this.at.getTime() + ms)
    }
}

/** A database that answers each function by its name and records the calls; a transaction that throws is recorded as rolled back. */
export class RecordingDatabase {
    readonly calls: { readonly name: string; readonly args: readonly unknown[] }[] = []
    readonly transactions: ("committed" | "rolled back")[] = []
    /** It takes what it is asked and never answers. */
    silent = false
    readonly #answers: Readonly<Record<string, () => unknown[]>>
    readonly manager: EntityManager

    constructor(answers: Readonly<Record<string, () => unknown[]>> = {}) {
        this.#answers = answers
        const manager = {
            query: (sql: string, args: readonly unknown[]): Promise<unknown[]> => {
                const name = /"\."(\w+)"/u.exec(sql)?.[1] ?? sql
                this.calls.push({ name, args })
                return this.silent ? new Promise(() => undefined) : Promise.resolve().then(() => this.#answers[name]?.() ?? [])
            },
            transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
                try {
                    const result = await work(manager)
                    this.transactions.push("committed")
                    return result
                } catch (cause) {
                    this.transactions.push("rolled back")
                    throw cause
                }
            },
        }
        this.manager = manager as unknown as EntityManager
    }

    /** The arguments of every call of a function. */
    argsOf(name: string): readonly (readonly unknown[])[] {
        return this.calls.filter((call) => call.name === name).map((call) => call.args)
    }
}

/** A broker that records what it is asked. */
export class RecordingTransport implements QueueTransport {
    readonly steps: string[] = []
    readonly added: TransportJob[] = []
    readonly workers: { readonly handler: QueueHandler; readonly concurrency: number }[] = []
    readonly schedulers = new Map<string, QueueSchedulerDefinition>()
    holding: BrokerHolding = "held"
    failAdd = false
    failPersist = false
    /** Settles when Redis has written its file. */
    writing: Promise<void> = Promise.resolve()
    /** The ids no broker would take. */
    readonly refused = new Set<string>()
    /** The ids the next question finds gone. */
    readonly lost = new Set<string>()
    failScheduler = false

    add(job: TransportJob): Promise<void> {
        if (this.failAdd) return Promise.reject(new Error("broker refused"))
        this.steps.push(`add ${job.jobId}`)
        this.added.push(job)
        return Promise.resolve()
    }

    async persist<Job extends Pick<TransportJob, "queue" | "jobId">>(jobs: readonly Job[]): Promise<readonly Job[]> {
        if (this.failPersist) throw new Error("not persisted")
        this.steps.push(`persist ${jobs.map((job) => job.jobId).join(",")}`)
        await this.writing
        return jobs.filter((job) => this.lost.delete(job.jobId))
    }

    ensure(job: TransportJob): Promise<BrokerHolding> {
        if (this.failAdd) return Promise.reject(new Error("broker refused"))
        if (this.refused.has(job.jobId)) return Promise.reject(new QueueError({ code: QUEUE_ERROR_CODES.NameInvalid, params: { queue: job.queue } }))
        this.steps.push(`ensure ${job.jobId}`)
        this.added.push(job)
        return Promise.resolve(this.holding)
    }

    upsertScheduler(scheduler: QueueSchedulerDefinition): Promise<void> {
        if (this.failScheduler) return Promise.reject(new Error("no scheduler"))
        this.schedulers.set(scheduler.id, scheduler)
        return Promise.resolve()
    }

    holdsScheduler(scheduler: QueueSchedulerDefinition): Promise<boolean> {
        return Promise.resolve(this.schedulers.has(scheduler.id))
    }

    work(handler: QueueHandler, concurrency: number): Promise<void> {
        this.workers.push({ handler, concurrency })
        return Promise.resolve()
    }

    readonly dropped: string[] = []
    worked: boolean | undefined = true
    silent = false

    dropScheduler(queue: string, id: string): Promise<void> {
        this.dropped.push(`${queue}/${id}`)
        return Promise.resolve()
    }

    isWorked(): Promise<boolean | undefined> {
        return Promise.resolve(this.worked)
    }

    answers(): Promise<void> {
        return this.silent ? Promise.reject(new Error("no answer")) : Promise.resolve()
    }

    backlog(queues: readonly string[]): Promise<readonly { readonly queue: string; readonly count: number }[]> {
        return Promise.resolve(queues.map((queue) => ({ queue, count: 3 })))
    }

    drain(): Promise<void> {
        this.steps.push("drain")
        return Promise.resolve()
    }

    close(): Promise<void> {
        this.steps.push("close")
        return Promise.resolve()
    }
}

/** A BullMQ queue that keeps the states the spec gives it. */
export class RecordingQueue implements BullmqQueue {
    readonly added: { readonly name: string; readonly data: BullmqJobData; readonly options: BullmqJobOptions }[] = []
    readonly states = new Map<string, string>()
    readonly removed: string[] = []
    readonly upserts: { readonly id: string; readonly repeat: unknown; readonly template: unknown }[] = []
    readonly errors: ((cause: Error) => void)[] = []
    readonly commands: (string | number)[][] = []
    counts: Record<string, number> = { waiting: 2, delayed: 1 }
    client: object = {
        call: (...command: (string | number)[]): Promise<unknown> => {
            this.commands.push(command)
            return Promise.resolve([1, 0])
        },
    }
    readonly name: string
    readonly options: BullmqQueueOptions
    readonly #closed: string[]

    constructor(name: string, options: BullmqQueueOptions, closed: string[]) {
        this.name = name
        this.options = options
        this.#closed = closed
    }

    on(_event: "error", listener: (cause: Error) => void): void {
        this.errors.push(listener)
    }

    getBackend(): { readonly client: Promise<object> } {
        return { client: Promise.resolve(this.client) }
    }

    add(name: string, data: BullmqJobData, options: BullmqJobOptions): Promise<void> {
        this.added.push({ name, data, options })
        this.states.set(options.jobId, "waiting")
        return Promise.resolve()
    }

    getJobState(jobId: string): Promise<string> {
        return Promise.resolve(this.states.get(jobId) ?? "unknown")
    }

    remove(jobId: string): Promise<void> {
        this.removed.push(jobId)
        this.states.delete(jobId)
        return Promise.resolve()
    }

    getJobScheduler(id: string): Promise<unknown> {
        return Promise.resolve(this.upserts.find((upsert) => upsert.id === id))
    }

    /** Who is connected as a worker of the queue, as BullMQ reads it from Redis. */
    clients: () => Promise<readonly BullmqClient[]> = () => Promise.resolve([{ rawname: "worker" }])
    /** When the next tick of each schedule is due. */
    ticks: readonly BullmqScheduled[] = []

    removeJobScheduler(id: string): Promise<void> {
        const at = this.upserts.findIndex((upsert) => upsert.id === id)
        if (at >= 0) this.upserts.splice(at, 1)
        return Promise.resolve()
    }

    getWorkers(): Promise<readonly BullmqClient[]> {
        return this.clients()
    }

    getJobSchedulers(): Promise<readonly BullmqScheduled[]> {
        return Promise.resolve(this.ticks)
    }

    getJobCounts(): Promise<Record<string, number>> {
        return Promise.resolve(this.counts)
    }

    upsertJobScheduler(id: string, repeat: unknown, template: unknown): Promise<void> {
        this.upserts.push({ id, repeat, template })
        return Promise.resolve()
    }

    close(): Promise<void> {
        this.#closed.push(`queue ${this.name}`)
        return Promise.resolve()
    }

    disconnect(): Promise<void> {
        this.#closed.push(`queue ${this.name} cut`)
        return Promise.resolve()
    }
}

/** A client of the package's own that records what it is told. */
export class RecordingClient implements RedisClient {
    readonly commands: (string | number)[][] = []
    readonly errors: ((cause: Error) => void)[] = []
    /** What the wait for the file answers. */
    written: () => Promise<unknown> = () => Promise.resolve([1, 0])
    readonly #closed: string[]

    constructor(closed: string[]) {
        this.#closed = closed
    }

    on(_event: "error", listener: (cause: Error) => void): void {
        this.errors.push(listener)
    }

    set(...args: (string | number)[]): Promise<void> {
        this.commands.push(["SET", ...args])
        return Promise.resolve()
    }

    call(...command: (string | number)[]): Promise<unknown> {
        this.commands.push(command)
        return this.written()
    }

    disconnect(): void {
        this.#closed.push("client cut")
    }
}

/** A BullMQ worker the spec feeds by hand. */
export class RecordingWorker {
    readonly errors: ((cause: Error) => void)[] = []
    paused: () => Promise<void> = () => Promise.resolve()
    readonly name: string
    readonly run: BullmqProcessor
    readonly options: BullmqWorkerOptions
    readonly #closed: string[]

    constructor(name: string, run: BullmqProcessor, options: BullmqWorkerOptions, closed: string[]) {
        this.name = name
        this.run = run
        this.options = options
        this.#closed = closed
    }

    on(_event: "error", listener: (cause: Error) => void): void {
        this.errors.push(listener)
    }

    pause(): Promise<void> {
        return this.paused()
    }

    close(force = false): Promise<void> {
        this.#closed.push(`worker ${this.name} ${String(force)}`)
        return Promise.resolve()
    }

    disconnect(): Promise<void> {
        this.#closed.push(`worker ${this.name} cut`)
        return Promise.reject(new Error("it was never connected"))
    }
}

/** Builds recording queues and workers. */
export class RecordingFactory implements QueueFactory {
    readonly queues: RecordingQueue[] = []
    readonly workers: RecordingWorker[] = []
    readonly closed: string[] = []
    readonly clients: RecordingClient[] = []

    client(): RecordingClient {
        const client = new RecordingClient(this.closed)
        this.clients.push(client)
        return client
    }

    queue(name: string, options: BullmqQueueOptions): RecordingQueue {
        const queue = new RecordingQueue(name, options, this.closed)
        this.queues.push(queue)
        return queue
    }

    worker(name: string, processor: BullmqProcessor, options: BullmqWorkerOptions): RecordingWorker {
        const worker = new RecordingWorker(name, processor, options, this.closed)
        this.workers.push(worker)
        return worker
    }

    /** The one queue of that name. */
    queueNamed(name: string): RecordingQueue {
        const found = this.queues.filter((queue) => queue.name === name)
        const [queue] = found
        if (queue === undefined || found.length > 1) throw new Error(`${String(found.length)} queues named ${name}`)
        return queue
    }
}
