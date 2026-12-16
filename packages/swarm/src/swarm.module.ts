import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES } from "./swarm.decorators.ts"
import { ConfigurableModuleClass } from "./swarm.module-definition.ts"
import type { SwarmRegisterAsyncOptions, SwarmRegisterOptions } from "./swarm.module-definition.ts"
import { swarmProviders } from "./swarm.providers.ts"

const withAdapters = (base: DynamicModule): DynamicModule => ({
    ...base,
    providers: [...(base.providers ?? []), ...swarmProviders],
    exports: [...(base.exports ?? []), SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES],
})

/**
 * Docker Swarm as one Nest capability: `SwarmJobs`, `SwarmSecrets` and `SwarmServices` over the Engine API, injected
 * with `InjectSwarmJobs()`, `InjectSwarmSecrets()` and `InjectSwarmServices()`. The module reads no environment; the
 * app parses its settings and passes them typed. `connection: { kind: "off" }` binds adapters that refuse with SWARM_OFF.
 */
export class SwarmModule extends ConfigurableModuleClass {
    /** Registers the module from options known now. */
    static override register(options: SwarmRegisterOptions): DynamicModule {
        return withAdapters(super.register(options))
    }

    /** Registers the module from options a factory, class or existing provider supplies. */
    static override registerAsync(options: SwarmRegisterAsyncOptions): DynamicModule {
        return withAdapters(super.registerAsync(options))
    }
}

Module({})(SwarmModule)
