/** A connection made per use: a cluster is opened, worked on in one namespace at a time, and closed. */
import type { KubeConfig } from "@kubernetes/client-node"
import { apisOf, apisVia, loadKubeConfig, namespaceOf } from "./client.ts"
import type { KubernetesApis } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { KubernetesJobs } from "./jobs.ts"
import { loadKubeConfigText, throughEndpoint } from "./kubeconfig.ts"
import type { ClusterTunnel } from "./kubeconfig.ts"
import { resolveSettings } from "./kubernetes.options.ts"
import type { InClusterConnection, KubeconfigConnection, KubernetesOptions, KubernetesSettings } from "./kubernetes.options.ts"
import { KubernetesObjects } from "./objects.ts"
import { KubernetesPods } from "./pods.ts"
import { requireDnsLabel } from "./policy.ts"
import { KubernetesSecrets } from "./secrets.ts"
import type { SecretInput } from "./secrets.ts"
import { KubernetesWorkloads } from "./workloads.ts"

/** A kubeconfig held as text, for one run: inline certificates, keys and tokens only. */
export interface KubeconfigTextTarget {
    readonly kind: "kubeconfig-text"
    readonly text: SecretInput
    readonly context?: string
    readonly tunnel?: ClusterTunnel
}

/** What `open` connects to. */
export type ClusterTarget = InClusterConnection | (KubeconfigConnection & { readonly tunnel?: ClusterTunnel }) | KubeconfigTextTarget

/** What `open` takes beside the target. */
export interface ClusterOpenOptions {
    /** The namespace; defaults as the module's does. */
    readonly namespace?: string
}

/** The timing and time sources every opened cluster works with. */
export type KubernetesClusterDefaults = Omit<KubernetesOptions, "connection" | "namespace">

/** One open cluster, seen in one namespace. */
export interface KubernetesCluster {
    readonly namespace: string
    readonly jobs: KubernetesJobs
    readonly secrets: KubernetesSecrets
    readonly workloads: KubernetesWorkloads
    readonly objects: KubernetesObjects
    readonly pods: KubernetesPods
    /** The same connection seen in another namespace. */
    in(namespace: string): KubernetesCluster
    /** Ends every watch and refuses every later call of this connection, in every namespace of it. */
    close(): Promise<void>
}

/** The configuration behind a connection, pointed at the tunnel's end of this moment. */
const linkOf = (base: KubeConfig, tunnel: ClusterTunnel | undefined): (() => Promise<KubernetesApis>) => {
    let held: { key: string; apis: KubernetesApis } | null = null
    return async () => {
        if (tunnel === undefined) {
            held ??= { key: "", apis: apisOf(base) }
            return held.apis
        }
        let endpoint
        try {
            endpoint = await tunnel.endpoint()
        } catch (error) {
            throw new KubernetesError(KUBERNETES_ERROR_CODES.Unavailable, { detail: "the tunnel to the API server could not be opened", cause: error })
        }
        const key = `${endpoint.host}:${String(endpoint.port)}`
        if (held?.key !== key) held = { key, apis: apisOf(throughEndpoint(base, endpoint)) }
        return held.apis
    }
}

/** The configuration of a connection that names a cluster. */
const configOf = (target: InClusterConnection | KubeconfigConnection): KubeConfig => {
    const config = loadKubeConfig(target)
    if (config === null) throw new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail: "the connection names no cluster" })
    return config
}

/** Opens clusters. */
export class KubernetesClusters {
    readonly #defaults: KubernetesClusterDefaults

    constructor(defaults: KubernetesClusterDefaults = {}) {
        this.#defaults = defaults
    }

    /** Reads the configuration of a target; nothing is sent until the first call on the cluster. */
    open(target: ClusterTarget, options: ClusterOpenOptions = {}): Promise<KubernetesCluster> {
        // A refusal of the target rejects the promise.
        return new Promise((resolve) => {
            resolve(this.#connect(target, options))
        })
    }

    #connect(target: ClusterTarget, options: ClusterOpenOptions): KubernetesCluster {
        const config =
            target.kind === "kubeconfig-text" ? loadKubeConfigText(typeof target.text === "string" ? target.text : target.text.reveal(), target.context) : configOf(target)
        const connection = target.kind === "kubeconfig-text" ? ({ kind: "kubeconfig" } as const) : target
        const namespace = namespaceOf(connection, options.namespace, config)
        let link: (() => Promise<KubernetesApis>) | null = linkOf(config, target.kind === "in-cluster" ? undefined : target.tunnel)
        const apis = apisVia(async () => {
            if (link === null) throw new KubernetesError(KUBERNETES_ERROR_CODES.Off, { detail: "this cluster was closed" })
            return link()
        })
        const watching = new Set<KubernetesJobs>()
        const close = async (): Promise<void> => {
            await Promise.all([...watching].map((jobs) => jobs.onModuleDestroy()))
            watching.clear()
            link = null
        }
        const seenIn = (name: string): KubernetesCluster => {
            const settings: KubernetesSettings = resolveSettings({ ...this.#defaults, connection }, requireDnsLabel("namespace", name))
            const jobs = new KubernetesJobs(apis, settings)
            watching.add(jobs)
            return Object.freeze({
                namespace: settings.namespace,
                jobs,
                secrets: new KubernetesSecrets(apis, settings),
                workloads: new KubernetesWorkloads(apis, settings),
                objects: new KubernetesObjects(apis, settings),
                pods: new KubernetesPods(apis, settings),
                in: seenIn,
                close,
            })
        }
        return seenIn(namespace)
    }
}

/** `KubernetesClusters` without Nest. */
export const createKubernetesClusters = (defaults: KubernetesClusterDefaults = {}): KubernetesClusters => new KubernetesClusters(defaults)
