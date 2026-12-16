import { AppsV1Api, BatchV1Api, CoreV1Api, KubeConfig, Watch } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import type { KubernetesConnection } from "./kubernetes.options.ts"

/** The calls of `batch/v1` this package makes: create, read, list and delete a Job. */
export type JobsApi = Pick<BatchV1Api, "createNamespacedJob" | "readNamespacedJob" | "listNamespacedJob" | "deleteNamespacedJob">

/** The calls of `v1` this package makes: list a Job's pods, read a pod's log, patch a Secret. */
export type CoreApi = Pick<CoreV1Api, "listNamespacedPod" | "readNamespacedPodLog" | "patchNamespacedSecret">

/** The calls of `apps/v1` this package makes: patch a Deployment or a StatefulSet. */
export type AppsApi = Pick<AppsV1Api, "patchNamespacedDeployment" | "patchNamespacedStatefulSet">

/**
 * The client's streaming primitive: one `GET ...?watch=true` request whose lines reach `callback` as `(type, object)` and whose end, abort
 * or failure reaches `done` once. The package watches Jobs through it and nothing else.
 */
export type WatchApi = Pick<Watch, "watch">

/** The API clients of the package: the provider boundary a spec replaces. Nothing else of the client library is reachable. */
export interface KubernetesApis {
    readonly batch: JobsApi
    readonly core: CoreApi
    readonly apps: AppsApi
    readonly watch: WatchApi
}

const off = (): Promise<never> => Promise.reject(new KubernetesError(KUBERNETES_ERROR_CODES.Off, { detail: "the Kubernetes module is registered with connection off" }))

/** The clients of a module registered `off`: every call refuses with `KUBERNETES_OFF`, so an environment with no cluster can still register the module. */
export const offApis = (): KubernetesApis => ({
    batch: { createNamespacedJob: off, readNamespacedJob: off, listNamespacedJob: off, deleteNamespacedJob: off },
    core: { listNamespacedPod: off, readNamespacedPodLog: off, patchNamespacedSecret: off },
    apps: { patchNamespacedDeployment: off, patchNamespacedStatefulSet: off },
    watch: { watch: off },
})

/** The clients over a loaded configuration. */
export const apisOf = (config: KubeConfig): KubernetesApis => ({
    batch: config.makeApiClient(BatchV1Api),
    core: config.makeApiClient(CoreV1Api),
    apps: config.makeApiClient(AppsV1Api),
    watch: new Watch(config),
})

/**
 * Loads the client configuration of a connection, or null when it is off. In-cluster it reads the mounted service-account files
 * (token, CA, namespace); with a kubeconfig it reads the file and switches to the named context, refusing one the file lacks.
 */
export const loadKubeConfig = (connection: KubernetesConnection): KubeConfig | null => {
    if (connection.kind === "off") return null
    const config = new KubeConfig()
    if (connection.kind === "in-cluster") {
        config.loadFromCluster()
        return config
    }
    if (connection.path === undefined) config.loadFromDefault()
    else config.loadFromFile(connection.path)
    if (connection.context !== undefined) {
        if (config.getContextObject(connection.context) === null) {
            throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "the kubeconfig has no such context", context: { context: connection.context } })
        }
        config.setCurrentContext(connection.context)
    }
    return config
}

/**
 * The namespace every call works in: the one the options name, else the current context's (in-cluster, the client fills it from the
 * service-account namespace file), else `default` outside a cluster. In-cluster with neither, the module refuses to start.
 */
export const namespaceOf = (connection: KubernetesConnection, named: string | undefined, config: KubeConfig | null): string => {
    if (named !== undefined) return named
    const fromContext = config?.getContextObject(config.getCurrentContext())?.namespace?.trim()
    if (fromContext !== undefined && fromContext !== "") return fromContext
    if (connection.kind === "in-cluster") {
        throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "in-cluster with no service-account namespace file and no namespace option" })
    }
    return "default"
}

/** Bounds one API call: past `milliseconds` it rejects with `KUBERNETES_TIMEOUT` (the request itself is left to the client). */
export const withDeadline = async <T>(call: Promise<T>, milliseconds: number, operation: string): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    const expired = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new KubernetesError(KUBERNETES_ERROR_CODES.Timeout, { detail: `no answer within ${String(milliseconds)} ms`, context: { operation } }))
        }, milliseconds)
    })
    try {
        return await Promise.race([call, expired])
    } finally {
        clearTimeout(timer)
    }
}
