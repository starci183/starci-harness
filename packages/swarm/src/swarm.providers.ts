import type { Provider } from "@nestjs/common"
import { EngineClient } from "./engine/client.ts"
import { HttpEngineTransport } from "./engine/http.ts"
import { OffEngineTransport } from "./engine/off.ts"
import type { EngineTransport } from "./engine/transport.ts"
import { SwarmJobs } from "./jobs.ts"
import { SwarmSecrets } from "./secrets.ts"
import { SwarmServices } from "./services.ts"
import { SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES } from "./swarm.decorators.ts"
import { MODULE_OPTIONS_TOKEN } from "./swarm.module-definition.ts"
import { resolveSettings } from "./swarm.options.ts"
import type { SwarmOptions } from "./swarm.options.ts"

/** The three adapters over one Engine connection. */
export interface Swarm {
    readonly jobs: SwarmJobs
    readonly secrets: SwarmSecrets
    readonly services: SwarmServices
}

/** Token of the `Swarm` the module builds once per registration. */
export const SWARM: unique symbol = Symbol.for("@starci/swarm/swarm")

/** The transport a connection names: a socket or pipe, TCP with mutual TLS, or the refusing `off` one. */
export const transportOf = (options: SwarmOptions, timeoutMs: number): EngineTransport => {
    switch (options.connection.kind) {
        case "socket":
            return HttpEngineTransport.overSocket(options.connection, timeoutMs)
        case "tcp":
            return HttpEngineTransport.overTls(options.connection, timeoutMs)
        case "off":
            return new OffEngineTransport()
    }
}

/**
 * The adapters over `transport` (the connection's own by default; a spec passes a scripted one). With the `off`
 * connection every call refuses with SWARM_OFF.
 */
export const createSwarm = (options: SwarmOptions, transport?: EngineTransport): Swarm => {
    const resolved = resolveSettings(options)
    const engine = new EngineClient(transport ?? transportOf(options, resolved.requestTimeoutMs), resolved.apiVersion, options.connection.kind !== "off")
    return { jobs: new SwarmJobs(engine, resolved), secrets: new SwarmSecrets(engine, resolved), services: new SwarmServices(engine, resolved) }
}

/** The providers of a registration: the `Swarm` built from the options, and each adapter under its token. */
export const swarmProviders: readonly Provider[] = [
    { provide: SWARM, inject: [MODULE_OPTIONS_TOKEN], useFactory: (options: SwarmOptions): Swarm => createSwarm(options) },
    { provide: SWARM_JOBS, inject: [SWARM], useFactory: (swarm: Swarm): SwarmJobs => swarm.jobs },
    { provide: SWARM_SECRETS, inject: [SWARM], useFactory: (swarm: Swarm): SwarmSecrets => swarm.secrets },
    { provide: SWARM_SERVICES, inject: [SWARM], useFactory: (swarm: Swarm): SwarmServices => swarm.services },
]
