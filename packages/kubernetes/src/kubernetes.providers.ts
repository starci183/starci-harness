import type { Provider } from "@nestjs/common"
import type { KubeConfig } from "@kubernetes/client-node"
import { apisOf, loadKubeConfig, namespaceOf, offApis } from "./client.ts"
import type { KubernetesApis } from "./client.ts"
import { KubernetesClusters } from "./clusters.ts"
import { KubernetesJobs } from "./jobs.ts"
import { KubernetesObjects } from "./objects.ts"
import { KubernetesPods } from "./pods.ts"
import {
    KUBERNETES_APIS,
    KUBERNETES_CLUSTERS,
    KUBERNETES_CONFIG,
    KUBERNETES_JOBS,
    KUBERNETES_NAMESPACE,
    KUBERNETES_OBJECTS,
    KUBERNETES_PODS,
    KUBERNETES_SECRETS,
    KUBERNETES_SETTINGS,
    KUBERNETES_WORKLOADS,
} from "./kubernetes.decorators.ts"
import { MODULE_OPTIONS_TOKEN } from "./kubernetes.module-definition.ts"
import { resolveSettings } from "./kubernetes.options.ts"
import type { KubernetesOptions, KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsLabel } from "./policy.ts"
import { KubernetesSecrets } from "./secrets.ts"
import { KubernetesWorkloads } from "./workloads.ts"

/** The client configuration of the connection: loaded in-cluster or from a kubeconfig, null when off. */
export const createKubeConfigProvider = (): Provider => ({
    provide: KUBERNETES_CONFIG,
    inject: [MODULE_OPTIONS_TOKEN],
    useFactory: (options: KubernetesOptions): KubeConfig | null => loadKubeConfig(options.connection),
})

/** The namespace every call works in, checked as an RFC 1123 label. */
export const createNamespaceProvider = (): Provider => ({
    provide: KUBERNETES_NAMESPACE,
    inject: [MODULE_OPTIONS_TOKEN, KUBERNETES_CONFIG],
    useFactory: (options: KubernetesOptions, config: KubeConfig | null): string => requireDnsLabel("namespace", namespaceOf(options.connection, options.namespace, config)),
})

/** The settings the services work on. */
export const createSettingsProvider = (): Provider => ({
    provide: KUBERNETES_SETTINGS,
    inject: [MODULE_OPTIONS_TOKEN, KUBERNETES_NAMESPACE],
    useFactory: (options: KubernetesOptions, namespace: string): KubernetesSettings => resolveSettings(options, namespace),
})

/** The `batch/v1`, `v1` and `apps/v1` clients over the configuration, or the refusing adapters when off. */
export const createApisProvider = (): Provider => ({
    provide: KUBERNETES_APIS,
    inject: [KUBERNETES_CONFIG],
    useFactory: (config: KubeConfig | null): KubernetesApis => (config === null ? offApis() : apisOf(config)),
})

/** The services over the clients, and the opener of further clusters. */
export const createServiceProviders = (): Provider[] => [
    { provide: KUBERNETES_JOBS, inject: [KUBERNETES_APIS, KUBERNETES_SETTINGS], useFactory: (apis: KubernetesApis, settings: KubernetesSettings): KubernetesJobs => new KubernetesJobs(apis, settings) },
    { provide: KUBERNETES_SECRETS, inject: [KUBERNETES_APIS, KUBERNETES_SETTINGS], useFactory: (apis: KubernetesApis, settings: KubernetesSettings): KubernetesSecrets => new KubernetesSecrets(apis, settings) },
    { provide: KUBERNETES_WORKLOADS, inject: [KUBERNETES_APIS, KUBERNETES_SETTINGS], useFactory: (apis: KubernetesApis, settings: KubernetesSettings): KubernetesWorkloads => new KubernetesWorkloads(apis, settings) },
    { provide: KUBERNETES_OBJECTS, inject: [KUBERNETES_APIS, KUBERNETES_SETTINGS], useFactory: (apis: KubernetesApis, settings: KubernetesSettings): KubernetesObjects => new KubernetesObjects(apis, settings) },
    { provide: KUBERNETES_PODS, inject: [KUBERNETES_APIS, KUBERNETES_SETTINGS], useFactory: (apis: KubernetesApis, settings: KubernetesSettings): KubernetesPods => new KubernetesPods(apis, settings) },
    { provide: KUBERNETES_CLUSTERS, inject: [MODULE_OPTIONS_TOKEN], useFactory: (options: KubernetesOptions): KubernetesClusters => new KubernetesClusters(options) },
]

/** The providers of the module and the tokens it exports. */
export interface KubernetesProviderSet {
    readonly providers: Provider[]
    readonly exports: symbol[]
}

/** Every provider of the module, and the tokens it exports (the services and the namespace; never the raw clients). */
export const kubernetesProviders = (): KubernetesProviderSet => ({
    providers: [createKubeConfigProvider(), createNamespaceProvider(), createSettingsProvider(), createApisProvider(), ...createServiceProviders()],
    exports: [KUBERNETES_JOBS, KUBERNETES_SECRETS, KUBERNETES_WORKLOADS, KUBERNETES_OBJECTS, KUBERNETES_PODS, KUBERNETES_CLUSTERS, KUBERNETES_NAMESPACE],
})
