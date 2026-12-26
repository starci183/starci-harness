import { AppsV1Api, BatchV1Api, CoreV1Api, Exec, HttpMethod, KubeConfig, KubernetesObjectApi, RequestContext, Watch } from "@kubernetes/client-node"
import { request } from "undici"
import type { Readable } from "node:stream"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import type { KubernetesConnection } from "./kubernetes.options.ts"

/** The calls of `batch/v1` this package makes: create, read, list and delete a Job. */
export type JobsApi = Pick<BatchV1Api, "createNamespacedJob" | "readNamespacedJob" | "listNamespacedJob" | "deleteNamespacedJob">

/** The calls of `v1` this package makes: list pods, read a pod's log, patch a Secret. */
export type CoreApi = Pick<CoreV1Api, "listNamespacedPod" | "readNamespacedPodLog" | "patchNamespacedSecret">

/** The calls of `apps/v1` this package makes: read, scale and restart a workload. */
export type AppsApi = Pick<
    AppsV1Api,
    | "readNamespacedDeployment"
    | "readNamespacedStatefulSet"
    | "readNamespacedDaemonSet"
    | "patchNamespacedDeployment"
    | "patchNamespacedStatefulSet"
    | "patchNamespacedDaemonSet"
    | "patchNamespacedDeploymentScale"
    | "patchNamespacedStatefulSetScale"
>

/** The calls on the closed list of object kinds. */
export type ObjectsApi = Pick<KubernetesObjectApi, "read" | "list" | "create" | "replace" | "patch" | "delete">

/** The client's exec over a WebSocket: one program in one container. */
export type ExecApi = Pick<Exec, "exec">

/** Which log to follow. */
export interface LogQuery {
    readonly namespace: string
    readonly pod: string
    readonly container: string | undefined
    readonly tailLines: number | undefined
    readonly signal: AbortSignal | undefined
}

/** The followed log of a pod, as the raw stream of the API's answer. */
export interface LogApi {
    open(query: LogQuery): Promise<Readable>
}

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
    readonly objects: ObjectsApi
    readonly exec: ExecApi
    readonly log: LogApi
}

/** Every client, each of its calls answered by the clients `resolve` yields then: a connection that moves, or none at all. */
export const apisVia = (resolve: () => Promise<KubernetesApis>): KubernetesApis => {
    const through = <T extends object>(pick: (apis: KubernetesApis) => T, names: readonly (keyof T & string)[]): T =>
        Object.fromEntries(
            names.map((name) => [
                name,
                async (...args: unknown[]): Promise<unknown> => {
                    const target = pick(await resolve())
                    const method = target[name] as (...inner: unknown[]) => Promise<unknown>
                    return method.apply(target, args)
                },
            ]),
        ) as T
    return {
        batch: through((apis) => apis.batch, ["createNamespacedJob", "readNamespacedJob", "listNamespacedJob", "deleteNamespacedJob"]),
        core: through((apis) => apis.core, ["listNamespacedPod", "readNamespacedPodLog", "patchNamespacedSecret"]),
        apps: through((apis) => apis.apps, [
            "readNamespacedDeployment",
            "readNamespacedStatefulSet",
            "readNamespacedDaemonSet",
            "patchNamespacedDeployment",
            "patchNamespacedStatefulSet",
            "patchNamespacedDaemonSet",
            "patchNamespacedDeploymentScale",
            "patchNamespacedStatefulSetScale",
        ]),
        watch: through((apis) => apis.watch, ["watch"]),
        objects: through((apis) => apis.objects, ["read", "list", "create", "replace", "patch", "delete"]),
        exec: through((apis) => apis.exec, ["exec"]),
        log: through((apis) => apis.log, ["open"]),
    }
}

/** The clients of a module registered `off`: every call refuses with `KUBERNETES_OFF`, so an environment with no cluster can still register the module. */
export const offApis = (): KubernetesApis =>
    apisVia(() => Promise.reject(new KubernetesError(KUBERNETES_ERROR_CODES.Off, { detail: "the Kubernetes module is registered with connection off" })))

/** Opens a followed log itself: the client's `Log` pipes the answer and leaves a lost stream's error unhandled. */
const logOf = (config: KubeConfig): LogApi => ({
    async open({ namespace, pod, container, tailLines, signal }) {
        const cluster = config.getCurrentCluster()
        if (cluster === null) throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "the configuration names no cluster" })
        const url = new URL(`${cluster.server.replace(/\/$/u, "")}/api/v1/namespaces/${namespace}/pods/${pod}/log`)
        url.searchParams.set("follow", "true")
        if (container !== undefined) url.searchParams.set("container", container)
        if (tailLines !== undefined) url.searchParams.set("tailLines", String(tailLines))
        const context = new RequestContext(url.toString(), HttpMethod.GET)
        await config.applySecurityAuthentication(context)
        const dispatcher = context.getDispatcher()
        const response = await request(url, {
            method: "GET",
            headers: context.getHeaders(),
            // A quiet log is not a dead one, and the API may hold the headers back until the first line: the stream ends with the pod, the signal or the connection.
            headersTimeout: 0,
            bodyTimeout: 0,
            ...(dispatcher === undefined ? {} : { dispatcher }),
            ...(signal === undefined ? {} : { signal }),
        })
        if (response.statusCode !== 200) {
            const body = await response.body.text()
            throw Object.assign(new Error("the log was refused"), { code: response.statusCode, body })
        }
        return response.body
    },
})

/** The longest the client's `Watch` may hear nothing: past the longest `timeoutSeconds` this package asks for. */
export const WATCH_INACTIVITY_MS = 3_660_000

/**
 * The client's `Watch` ends a stream that is quiet for 30 s; an idle watch is not a lost one, and this package bounds a stream with
 * `timeoutSeconds` and its own idle check. The field is the client's own, private only in its types.
 */
const watchOf = (config: KubeConfig): WatchApi => Object.assign(new Watch(config), { requestTimeoutMs: WATCH_INACTIVITY_MS })

/** The clients over a loaded configuration. */
export const apisOf = (config: KubeConfig): KubernetesApis => ({
    batch: config.makeApiClient(BatchV1Api),
    core: config.makeApiClient(CoreV1Api),
    apps: config.makeApiClient(AppsV1Api),
    watch: watchOf(config),
    objects: KubernetesObjectApi.makeApiClient(config),
    exec: new Exec(config),
    log: logOf(config),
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
    try {
        if (connection.path === undefined) config.loadFromDefault()
        else config.loadFromFile(connection.path)
    } catch (error) {
        // No cause: what a parser says of a file it cannot read may quote a token from it.
        const code = error instanceof Error && "code" in error ? ` (${String(error.code)})` : ""
        throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: `the kubeconfig could not be read${code}` })
    }
    if (connection.context !== undefined) {
        if (config.getContextObject(connection.context) === null) {
            throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "the kubeconfig has no such context", context: { context: connection.context } })
        }
        config.setCurrentContext(connection.context)
    }
    if (config.getCurrentCluster()?.skipTLSVerify === true) {
        throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "a kubeconfig may not skip TLS verification", context: { field: "insecure-skip-tls-verify" } })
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
