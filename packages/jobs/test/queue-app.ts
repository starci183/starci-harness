import { randomUUID } from "node:crypto"
import type { DataSource } from "typeorm"
import { callFunction } from "../src/database.ts"
import { jobKeyOf } from "../src/delivery-id.ts"
import { DEFAULT_HOST } from "../src/host.ts"
import type { JobsHost } from "../src/host.ts"
import { bullmqFactory } from "../src/queue/bullmq.factory.ts"
import { BullmqTransport } from "../src/queue/bullmq.transport.ts"
import type { QueueDelivery, QueueHandling } from "../src/queue/queue.contracts.ts"
import type { JobsQueuesOptions, QueueRuntimeOptions } from "../src/queue/queue.options.ts"
import { QueueOutboxWriter } from "../src/queue/queue.outbox.ts"
import type { QueueWriteOptions } from "../src/queue/queue.port.ts"
import { QueueRelay } from "../src/queue/queue.relay.ts"
import { QueueWorkers } from "../src/queue/queue.workers.ts"
import type { JobRetentionPolicy } from "../src/retention.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

/** The clock of a proof: the real one, plus what the proof moved it ahead. */
export class ProofClock {
    #ahead = 0

    now(): Date {
        return new Date(Date.now() + this.#ahead)
    }

    /** Moves the clock ahead. */
    pass(ms: number): void {
        this.#ahead += ms
    }
}

interface Claim {
    readonly outcome: "claimed" | "done" | "unknown" | "held" | "busy" | "inert"
    readonly id: string
    readonly fencing_token: string
}

/** The work of a proof; `park` sets the job aside as failed for good. */
export type ProofWork = (delivery: QueueDelivery) => Promise<"park" | undefined>

/** One process of an app: the queue half on real servers, with the smallest claim on the job functions of the migration behind it. */
export class ProofApp {
    readonly events: string[] = []
    readonly transport: BullmqTransport
    readonly workers: QueueWorkers
    readonly relay: QueueRelay
    readonly outbox: QueueOutboxWriter
    readonly #store: ProofStore
    readonly #clock: ProofClock
    #started = false

    constructor(world: ProofWorld, store: ProofStore, prefix: string, clock: ProofClock, queues: Partial<JobsQueuesOptions> = {}, retention?: JobRetentionPolicy) {
        this.#store = store
        this.#clock = clock
        const quiet = (event: string): void => { this.events.push(event) }
        const host: JobsHost = { ...DEFAULT_HOST, clock, logger: { info: quiet, warn: quiet, error: quiet } }
        const all: QueueRuntimeOptions = {
            connection: "unused",
            schema: store.schema,
            redis: { host: world.redis.host, port: world.redis.port, db: 0, prefix },
            relay: { intervalMs: 50, batch: 50 },
            queues: { concurrency: 5, ...queues },
            ...(retention === undefined ? {} : { retention }),
        }
        this.transport = new BullmqTransport(all, store.manager, bullmqFactory, host)
        this.workers = new QueueWorkers(all, store.manager, this.transport, host)
        this.relay = new QueueRelay(all, store.manager, this.transport, this.workers, host)
        this.outbox = new QueueOutboxWriter(all, host)
    }

    /** Works a queue: each delivery claims its job first, and at most `limit` jobs of a workspace run at once. */
    works(queue: string, work: ProofWork, limit: number | null = null): this {
        this.workers.add({ queue, handle: (delivery) => this.#run(delivery, work, limit) })
        return this
    }

    /** Writes one job in a transaction of its own. */
    write(queue: string, payload: object, options: Partial<QueueWriteOptions> = {}): Promise<boolean> {
        return this.#store.manager.transaction((tx) => this.outbox.write(tx, queue, payload, { correlationId: "proof", ...options }))
    }

    async start(): Promise<this> {
        this.#started = true
        await this.transport.onModuleInit()
        await this.workers.onApplicationBootstrap()
        this.relay.onApplicationBootstrap()
        return this
    }

    /** Stops as Nest does: first what still needs the database, then the broker. */
    async stop(): Promise<void> {
        if (this.#started) await Promise.all([this.workers.beforeApplicationShutdown(), this.relay.beforeApplicationShutdown()])
        await this.relay.onApplicationShutdown()
    }

    async #run(delivery: QueueDelivery, work: ProofWork, limit: number | null): Promise<QueueHandling> {
        const { manager, schema } = this.#store
        const now = this.#clock.now()
        const [claim] = await callFunction<Claim>(manager, schema, "job_claim", [
            delivery.queue,
            delivery.job,
            jobKeyOf(delivery.id),
            `worker-${randomUUID()}`,
            new Date(now.getTime() + 600_000),
            JSON.stringify(delivery.payload),
            now,
            delivery.workspaceId,
            limit,
            delivery.correlationId,
            false,
        ])
        if (claim === undefined || claim.outcome === "done" || claim.outcome === "unknown") return undefined
        if (claim.outcome !== "claimed") return { afterMs: 100, reason: claim.outcome }
        const end = await work(delivery)
        if (end === "park") await callFunction(manager, schema, "job_park", [claim.id, claim.fencing_token, "input", "proof", "build-1", this.#clock.now(), 3])
        else await callFunction(manager, schema, "job_complete", [claim.id, claim.fencing_token, this.#clock.now()])
        return undefined
    }
}

/** How many rows of the outbox are open. */
export const openRows = async (store: ProofStore): Promise<number> => {
    const [row] = await store.admin<{ readonly open: number }>(`select count(*)::int as open from ${store.schema}.queue where ended_at is null`)
    return row?.open ?? 0
}

/** A transaction the proof commits by hand. */
export const openTransaction = async (store: ProofStore): Promise<ReturnType<DataSource["createQueryRunner"]>> => {
    const runner = store.manager.connection.createQueryRunner()
    await runner.startTransaction()
    return runner
}
