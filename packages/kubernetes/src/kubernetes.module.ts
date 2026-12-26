import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { ConfigurableModuleClass } from "./kubernetes.module-definition.ts"
import type { KubernetesRegisterAsyncOptions, KubernetesRegisterOptions } from "./kubernetes.module-definition.ts"
import { kubernetesProviders } from "./kubernetes.providers.ts"

const withServices = (base: DynamicModule): DynamicModule => {
    const { providers, exports } = kubernetesProviders()
    return { ...base, providers: [...(base.providers ?? []), ...providers], exports: [...(base.exports ?? []), ...exports] }
}

/**
 * Kubernetes as one Nest capability: `KubernetesJobs`, `KubernetesSecrets` and `KubernetesWorkloads` under their tokens, over the
 * official client, in one namespace. The module reads no environment of its own; the app parses its settings and passes them typed.
 * With `connection: { kind: "off" }` it registers anywhere and every call refuses with `KUBERNETES_OFF`.
 */
export class KubernetesModule extends ConfigurableModuleClass {
    /** Registers the module from options known now. */
    static override register(options: KubernetesRegisterOptions): DynamicModule {
        return withServices(super.register(options))
    }

    /** Registers the module from options a factory, class or existing provider supplies. */
    static override registerAsync(options: KubernetesRegisterAsyncOptions): DynamicModule {
        return withServices(super.registerAsync(options))
    }
}

Module({})(KubernetesModule)
