import { Logger, Module } from "@nestjs/common"
import type { DynamicModule, Provider } from "@nestjs/common"
import { EventEmitterTransportAdapter } from "./adapters/event-emitter.adapter.ts"
import { NatsJetStreamTransportAdapter } from "./adapters/nats-jetstream.adapter.ts"
import { BusConsumerRegistry } from "./consumer-registry.ts"
import { InboxDeduplicator } from "./inbox-deduplicator.ts"
import { OutboxMessageBus } from "./outbox-bus.ts"
import { OutboxRelayService } from "./outbox-relay.service.ts"
import { BUS, BUS_TRANSPORT } from "./tokens.ts"
import type { BusAdapterConfig, BusModuleOptions, MessageTransportAdapter } from "./types.ts"

const logger = new Logger("BusModule")

const logConnection = (connected: boolean): void => {
    if (connected) logger.log("the message transport is connected again")
    else logger.warn("the message transport lost its connection and reconnects until it returns; events wait in the outbox")
}

/** A coded error with what caused it. */
const describe = (error: unknown): string => {
    if (!(error instanceof Error)) return String(error)
    return error.cause === undefined ? error.message : `${error.message} (${describe(error.cause)})`
}

const logFailing = (error: unknown): void => {
    logger.error(`the outbox relay failed and tries again; events wait in the outbox: ${describe(error)}`)
}

const logTransport = (error: unknown): void => {
    logger.error(`the message transport reported a failure: ${describe(error)}`)
}

const logRecovered = (): void => {
    logger.log("the outbox relay works again")
}

const resolveTransportAdapter = (config: BusAdapterConfig | undefined): MessageTransportAdapter => {
    const selected: BusAdapterConfig = config ?? { kind: "event-emitter" }
    switch (selected.kind) {
        case "event-emitter":
            return new EventEmitterTransportAdapter()
        case "nats":
            return new NatsJetStreamTransportAdapter({
                servers: selected.servers,
                stream: selected.stream,
                onClosed: selected.onClosed,
                onError: logTransport,
                alerts: selected.alerts,
                build: selected.build,
                onConnection: logConnection,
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
                    onFailing: logFailing,
                    onRecovered: logRecovered,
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
