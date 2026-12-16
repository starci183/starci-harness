import { ConfigurableModuleBuilder } from "@nestjs/common"
import type { KubernetesOptions } from "./kubernetes.options.ts"

/** The extras every registration sets beside the options. */
export interface KubernetesModuleExtras {
    /** Whether the module is global. */
    readonly isGlobal: boolean
}

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE, ASYNC_OPTIONS_TYPE } = new ConfigurableModuleBuilder<KubernetesOptions>({
    moduleName: "Kubernetes",
})
    .setClassMethodName("register")
    .setFactoryMethodName("createKubernetesOptions")
    .setExtras<KubernetesModuleExtras>({ isGlobal: false }, (definition, extras) => ({ ...definition, global: extras.isGlobal }))
    .build()

/** What `KubernetesModule.register` takes: the typed options, plus `isGlobal`. */
export type KubernetesRegisterOptions = typeof OPTIONS_TYPE

/** What `KubernetesModule.registerAsync` takes: `imports`, `inject` and one of `useFactory`, `useClass`, `useExisting`, plus `isGlobal`. */
export type KubernetesRegisterAsyncOptions = typeof ASYNC_OPTIONS_TYPE
