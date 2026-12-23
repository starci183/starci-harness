import { Module } from "@nestjs/common"
import type { DynamicModule, Provider } from "@nestjs/common"
import { EventEmitterTransportAdapter } from "./adapters/event-emitter.adapter.ts"
import { NatsJetStreamTransportAdapter } from "./adapters/nats-jetstream.adapter.ts"
import { BusConsumerRegistry } from "./consumer-registry.ts"
import { endProcess } from "./end-process.ts"
import { InboxDeduplicator } from "./inbox-deduplicator.ts"
import { OutboxMessageBus } from "./outbox-bus.ts"
import { OutboxRelayService } from "./outbox-relay.service.ts"
import { BUS, BUS_TRANSPORT } from "./tokens.ts"
import type { BusAdapterConfig, BusModuleOptions, MessageTransportAdapter } from "./types.ts"

const resolveTransportAdapter = (config: BusAdapterConfig | undefined): MessageTransportAdapter => {
    const selected: BusAdapterConfig = config ?? { kind: "event-emitter" }
    switch (selected.kind) {
        case "event-emitter":
            return new EventEmitterTransportAdapter()
        case "nats":
            return new NatsJetStreamTransportAdapter({
                servers: selected.servers,
                stream: selected.stream,
                onClosed: selected.onClosed ?? endProcess,
            })
        case "custom":
            return selected.transport
    }
}

/**
 * NestJS module providing the transactional `MessageBus` under `BUS`, `InboxDeduplicator`,
 * and—when `outboxOnly` is false—the configured `MessageTransportAdapter`, `OutboxRelayService`, and `BusConsumerRegistry`.
 */
export class BusModule {
    readonly kind = "bus"

    /** Registers `BusModule` with either full relay + transport support or `outboxOnly: true` (writer only). */
    static register(options: BusModuleOptions): DynamicModule {
        const isGlobal = options.isGlobal ?? false
        const outboxOnly = options.outboxOnly ?? false

        const busProvider: Provider = {
            provide: BUS,
            useFactory: (): OutboxMessageBus => new OutboxMessageBus(options.store),
        }

        const inboxProvider: Provider = {
            provide: InboxDeduplicator,
            useFactory: (): InboxDeduplicator => new InboxDeduplicator(options.store),
        }

        if (outboxOnly) {
            return {
                module: BusModule,
                global: isGlobal,
                providers: [busProvider, inboxProvider],
                exports: [BUS, InboxDeduplicator],
            }
        }

        const transport = resolveTransportAdapter(options.adapter)

        const transportProvider: Provider = {
            provide: BUS_TRANSPORT,
            useValue: transport,
        }

        const relayProvider: Provider = {
            provide: OutboxRelayService,
            useFactory: (): OutboxRelayService =>
                new OutboxRelayService(options.store, transport, {
                    pollIntervalMs: options.pollIntervalMs,
                    batchSize: options.batchSize,
                }),
        }

        const registryProvider: Provider = {
            provide: BusConsumerRegistry,
            useFactory: (): BusConsumerRegistry => new BusConsumerRegistry(transport),
        }

        return {
            module: BusModule,
            global: isGlobal,
            providers: [busProvider, inboxProvider, transportProvider, relayProvider, registryProvider],
            exports: [BUS, InboxDeduplicator, BUS_TRANSPORT, OutboxRelayService, BusConsumerRegistry],
        }
    }
}

Module({})(BusModule)
