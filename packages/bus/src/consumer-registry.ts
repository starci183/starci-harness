import type { OnModuleDestroy } from "@nestjs/common"
import type { MessageConsumer, MessageDelivery, MessageSubscription, MessageTransportAdapter } from "./types.ts"

/** Runs a consumer handler with an idempotent settlement guard so no delivery is double-settled or dropped on throw. */
export const runManagedDelivery = async <TPayload extends object>(
    rawDelivery: MessageDelivery<TPayload>,
    handler: (delivery: MessageDelivery<TPayload>) => Promise<void>,
): Promise<void> => {
    const state = { settled: false }
    const guarded: MessageDelivery<TPayload> = {
        envelope: rawDelivery.envelope,
        ack: async (): Promise<void> => {
            if (state.settled) return
            state.settled = true
            await rawDelivery.ack()
        },
        nack: async (requeue = true): Promise<void> => {
            if (state.settled) return
            state.settled = true
            await rawDelivery.nack(requeue)
        },
    }

    try {
        await handler(guarded)
        if (!state.settled) {
            await guarded.ack()
        }
    } catch (cause) {
        if (!state.settled) {
            await guarded.nack(true)
        }
        throw cause
    }
}

/** Manages active `MessageConsumer` subscriptions against the configured `MessageTransportAdapter`. */
export class BusConsumerRegistry implements OnModuleDestroy {
    readonly #adapter: MessageTransportAdapter
    readonly #subscriptions = new Set<MessageSubscription>()

    constructor(adapter: MessageTransportAdapter) {
        this.#adapter = adapter
    }

    /** Subscribes a typed consumer to its declared topic and tracks the subscription for shutdown cleanup. */
    async register<TPayload extends object>(consumer: MessageConsumer<TPayload>): Promise<MessageSubscription> {
        const subscription = await this.#adapter.subscribe(consumer.topic, consumer.name, (delivery) =>
            runManagedDelivery(delivery as MessageDelivery<TPayload>, (guarded) => consumer.handle(guarded)),
        )
        const tracked: MessageSubscription = {
            unsubscribe: async (): Promise<void> => {
                this.#subscriptions.delete(tracked)
                await subscription.unsubscribe()
            },
        }
        this.#subscriptions.add(tracked)
        return tracked
    }

    /** Number of currently active consumer subscriptions. */
    get activeCount(): number {
        return this.#subscriptions.size
    }

    async onModuleDestroy(): Promise<void> {
        const active = [...this.#subscriptions]
        this.#subscriptions.clear()
        for (const subscription of active) {
            await subscription.unsubscribe()
        }
    }
}
