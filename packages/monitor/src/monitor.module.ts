import { Module } from "@nestjs/common"
import type { DynamicModule, InjectionToken, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from "@nestjs/common"
import { APP_INTERCEPTOR, DiscoveryModule, DiscoveryService, HttpAdapterHost } from "@nestjs/core"
import type { Server } from "node:http"
import { BUS_METRICS } from "./bus.ts"
import { isRefusal, watchProcess } from "./errors/index.ts"
import { NEST_LOGGER } from "./host.ts"
import type { MonitorLogger } from "./host.ts"
import { JOBS_METRICS } from "./jobs.ts"
import { MetricsServer } from "./metrics/server.ts"
import { MonitorCore } from "./monitor.core.ts"
import type { MonitorCoreOptions } from "./monitor.core.ts"
import { MONITOR } from "./monitor.tokens.ts"
import { connectionOf, watchPool } from "./seams/database.ts"
import { watchHttpServer } from "./seams/http-server.ts"
import { MonitorInterceptor } from "./seams/interceptor.ts"
import { vitalsDoor, VITALS_PATH } from "./vitals/vitals.door.ts"

/** The options of `MonitorModule.register`: what `parseMonitorConfig` read, and what only the app knows. */
export interface MonitorModuleOptions extends MonitorCoreOptions {
    /** True to offer the ports to the whole app. */
    readonly isGlobal?: boolean
    /** The token of the app's logger; absent: the logger of Nest. */
    readonly logger?: InjectionToken
}

/** Injection token of the logger, inside the module. */
const LOGGER: unique symbol = Symbol.for("@starci/monitor/logger")

/** The time the senders have to finish when the process stops. */
const FLUSH_MS = 2000

/** Begins to watch when the app stands and stops when it ends. */
class MonitorLifecycle implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
    readonly #core: MonitorCore
    readonly #options: MonitorModuleOptions
    readonly #discovery: DiscoveryService
    readonly #adapters: HttpAdapterHost
    readonly #server: MetricsServer
    readonly #stops: (() => void)[] = []

    constructor(core: MonitorCore, options: MonitorModuleOptions, logger: MonitorLogger, discovery: DiscoveryService, adapters: HttpAdapterHost) {
        this.#core = core
        this.#options = options
        this.#discovery = discovery
        this.#adapters = adapters
        this.#server = new MetricsServer(core.registry, logger, core.log)
        this.#openDoor()
    }

    onModuleInit(): void {
        const { log, parts, calls, reporter } = this.#core
        log.guard("http-server", () => {
            const server = this.#httpServer()
            if (server !== undefined) this.#stops.push(watchHttpServer(server, parts))
        })
        this.#stops.push(calls.watch())
        if (this.#options.errors !== undefined) this.#stops.push(watchProcess(reporter))
        this.#watchDatabases()
    }

    async onApplicationBootstrap(): Promise<void> {
        // a connection made while the app started
        this.#watchDatabases()
        const { serve } = this.#options
        if (serve !== undefined) await this.#server.start(serve.port)
    }

    async onApplicationShutdown(): Promise<void> {
        for (const stop of this.#stops.splice(0)) stop()
        await Promise.allSettled([this.#server.stop(), this.#core.reporter.flush(FLUSH_MS), this.#core.tracer.shutdown(FLUSH_MS)])
    }

    #httpServer(): Server | undefined {
        // a process without HTTP has an adapter that is not there, or one without a server
        const adapter = this.#adapters.httpAdapter as Partial<HttpAdapterHost["httpAdapter"]> | undefined
        const server: unknown = adapter?.getHttpServer?.()
        return server === undefined || server === null ? undefined : server as Server
    }

    /** Puts the door for the vitals in front of everything: the providers of an app are made before its first middleware. */
    #openDoor(): void {
        const { vitals } = this.#options
        if (vitals === undefined) return
        const { registry, log } = this.#core
        const adapter = this.#adapters.httpAdapter as HttpAdapterHost["httpAdapter"] | undefined
        const door = vitalsDoor(vitals, { registry, log, now: Date.now, settled: (outcome) => { this.#core.partSettled("vitals", outcome) } })
        log.guard("vitals", () => { adapter?.use(VITALS_PATH, door) })
    }

    #watchDatabases(): void {
        const { log, parts } = this.#core
        log.guard("database", () => {
            for (const { instance } of this.#discovery.getProviders()) {
                const connection = connectionOf(instance)
                if (connection !== undefined) for (const pool of connection.pools) watchPool(pool, connection.name, parts)
            }
        })
    }
}

/** Watches one process of an app: registered once, where the app is put together. */
export class MonitorModule {
    readonly kind = "monitor"

    /** Registers the `Monitor`, and the ports of the jobs and of the bus. */
    static register(options: MonitorModuleOptions): DynamicModule {
        const { logger } = options
        return {
            module: MonitorModule,
            global: options.isGlobal ?? false,
            imports: [DiscoveryModule],
            providers: [
                logger === undefined ? { provide: LOGGER, useValue: NEST_LOGGER } : { provide: LOGGER, useExisting: logger },
                { provide: MonitorCore, useFactory: (log: MonitorLogger) => MonitorCore.create(options, log), inject: [LOGGER] },
                { provide: MONITOR, useExisting: MonitorCore },
                { provide: JOBS_METRICS, useFactory: (core: MonitorCore) => core.jobs, inject: [MonitorCore] },
                { provide: BUS_METRICS, useFactory: (core: MonitorCore) => core.bus, inject: [MonitorCore] },
                {
                    provide: APP_INTERCEPTOR,
                    useFactory: (core: MonitorCore) => new MonitorInterceptor(core.parts, (cause, context) => { core.capture(cause, context) }, isRefusal),
                    inject: [MonitorCore],
                },
                {
                    provide: MonitorLifecycle,
                    useFactory: (core: MonitorCore, log: MonitorLogger, discovery: DiscoveryService, adapters: HttpAdapterHost) => new MonitorLifecycle(core, options, log, discovery, adapters),
                    inject: [MonitorCore, LOGGER, DiscoveryService, HttpAdapterHost],
                },
            ],
            exports: [MONITOR, JOBS_METRICS, BUS_METRICS],
        }
    }
}

Module({})(MonitorModule)
