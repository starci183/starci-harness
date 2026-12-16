import { ConfigurableModuleBuilder } from "@nestjs/common"
import type { SwarmOptions } from "./swarm.options.ts"

/** The extras every registration sets beside the options. */
export interface SwarmModuleExtras {
    /** Whether the module is global. */
    readonly isGlobal: boolean
}

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE, ASYNC_OPTIONS_TYPE } = new ConfigurableModuleBuilder<SwarmOptions>({ moduleName: "Swarm" })
    .setClassMethodName("register")
    .setFactoryMethodName("createSwarmOptions")
    .setExtras<SwarmModuleExtras>({ isGlobal: false }, (definition, extras) => ({ ...definition, global: extras.isGlobal }))
    .build()

/** What `SwarmModule.register` takes: the typed options (`connection` first), plus `isGlobal`. */
export type SwarmRegisterOptions = typeof OPTIONS_TYPE

/** What `SwarmModule.registerAsync` takes: `imports`, `inject` and one of `useFactory`, `useClass`, `useExisting`, plus `isGlobal`. */
export type SwarmRegisterAsyncOptions = typeof ASYNC_OPTIONS_TYPE
