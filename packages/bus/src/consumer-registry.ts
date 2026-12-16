import type { OnModuleDestroy } from "@nestjs/common"
import type { MessageConsumer, MessageDelivery, MessageSubscription, MessageTransportAdapter } from "./types.ts"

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
            consumer.handle(delivery as MessageDelivery<TPayload>),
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
