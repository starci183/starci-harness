import { EventEmitterTransportAdapter, InboxDeduplicator, NatsJetStreamTransportAdapter, OutboxRelayService } from "../src/index.ts"
import type { DomainEventEnvelope, EventAlert, MessageTransportAdapter, OutboxRelayOptions } from "../src/index.ts"
import type { ProofWorld } from "./world.ts"

/** The tries of a consumer, sixty times faster than the package's. */
export const LADDER = { tries: 5, pausesMs: [200, 400, 800, 1_600], outageFirstMs: 200, outageLongestMs: 2_000 }

/** The waits of the relay for word of a consumer: each longer than the tries above need. */
export const WAITS_MS: readonly number[] = [4_000, 1_000, 1_000]

/** What a consumer does with an event, in the transaction of its inbox. */
export type Work = (envelope: DomainEventEnvelope<Record<string, unknown>>, tx: unknown) => Promise<void> | void

/** What a process of the proof is made of. */
export interface ProofProcessOptions extends Partial<OutboxRelayOptions> {
    /** Its stream on the real NATS; without one the transport is in the process. */
    readonly stream?: string
}

/** One process of an app: a relay, any number of consumers, or both. */
export class ProofProcess {
    readonly alerts: EventAlert[] = []
    readonly errors: unknown[] = []
    /** How often each consumer was handed each event. */
    readonly handed: string[] = []
    readonly relay: OutboxRelayService
    readonly #adapter: MessageTransportAdapter
    readonly #world: ProofWorld

    constructor(world: ProofWorld, { stream, ...options }: ProofProcessOptions) {
        this.#world = world
        const alerts = { raise: (alert: EventAlert): Promise<void> => { this.alerts.push(alert); return Promise.resolve() } }
        const onError = (error: unknown): void => { this.errors.push(error) }
        this.#adapter = stream === undefined
            ? new EventEmitterTransportAdapter({ onError })
            : new NatsJetStreamTransportAdapter({ servers: [world.server], stream, ladder: LADDER, alerts, build: options.build, onError, onClosed: () => undefined })
        this.relay = new OutboxRelayService(world.store, this.#adapter, { sender: "proof", pollIntervalMs: 100, waitsMs: WAITS_MS, ladder: LADDER, alerts, onError, ...options })
    }

    /** Starts the relay with its transport. */
    async relays(): Promise<this> {
        await this.relay.onModuleInit()
        return this
    }

    /** Connects the transport of a process that only consumes. */
    async joins(): Promise<this> {
        await this.#adapter.connect?.()
        return this
    }

    async consumes(topic: string, consumer: string, work: Work): Promise<this> {
        const inbox = new InboxDeduplicator(this.#world.store)
        await this.#adapter.subscribe(topic, consumer, async ({ envelope }) => {
            this.handed.push(`${consumer} ${envelope.id}`)
            await inbox.runOnce(undefined, consumer, envelope.id, async (tx) => {
                await this.#world.store.effect(tx, consumer, envelope.id)
                await work(envelope, tx)
            })
        })
        return this
    }

    count(consumer: string, id: string): number {
        return this.handed.filter((entry) => entry === `${consumer} ${id}`).length
    }

    stop(): Promise<void> {
        return this.relay.onModuleDestroy()
    }
}
