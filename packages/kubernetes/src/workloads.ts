import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node"
import type { V1PodTemplateSpec } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError, isTransient, mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsSubdomain, requireWhole } from "./policy.ts"

/** The workloads this package reads, scales and restarts. */
export type WorkloadKind = "deployment" | "statefulset" | "daemonset"

/** A workload's pods as its status counts them. */
export interface WorkloadState {
    readonly kind: WorkloadKind
    readonly name: string
    /** The pods the workload asks for (a DaemonSet: one per eligible node). */
    readonly desired: number
    readonly ready: number
    /** Pods of the newest template. */
    readonly updated: number
    readonly available: number
}

/** One container of a workload's pod template. */
export interface WorkloadImage {
    readonly container: string
    readonly image: string
    /** True for an init container. */
    readonly init: boolean
}

/** What `waitReady` takes. */
export interface WorkloadWaitOptions {
    /** How long to wait for the rollout, in milliseconds. */
    readonly timeoutMs: number
}

/** The annotation `kubectl rollout restart` sets on the pod template; a new value rolls every pod. */
export const RESTARTED_AT_ANNOTATION = "kubectl.kubernetes.io/restartedAt"

/** The pod template metadata a restart patches. */
export interface RestartTemplateMetadata {
    readonly annotations: Readonly<Record<string, string>>
}

/** The pod template a restart patches. */
export interface RestartTemplate {
    readonly metadata: RestartTemplateMetadata
}

/** The workload spec a restart patches. */
export interface RestartSpec {
    readonly template: RestartTemplate
}

/** The merge patch of a rollout restart. */
export interface RestartPatch {
    readonly spec: RestartSpec
}

/** What `restart` answers. */
export interface WorkloadRestart {
    readonly kind: WorkloadKind
    readonly name: string
    /** The value written to the restartedAt annotation, an ISO 8601 time. */
    readonly restartedAt: string
}

/** The patch `kubectl rollout restart` sends: the pod template's restartedAt annotation set to now. */
export const restartPatchOf = (at: Date): RestartPatch => ({ spec: { template: { metadata: { annotations: { [RESTARTED_AT_ANNOTATION]: at.toISOString() } } } } })

/** A workload as `waitReady` judges it: its state, and whether the newest template is rolled out. */
export interface WorkloadReading {
    readonly state: WorkloadState
    readonly done: boolean
}

/** The fields of the three workload kinds a reading takes. */
export interface WorkloadObject {
    readonly metadata?: { readonly generation?: number }
    readonly spec?: { readonly replicas?: number; readonly template?: V1PodTemplateSpec }
    readonly status?: {
        readonly observedGeneration?: number
        readonly replicas?: number
        readonly readyReplicas?: number
        readonly updatedReplicas?: number
        readonly availableReplicas?: number
        readonly currentRevision?: string
        readonly updateRevision?: string
        readonly desiredNumberScheduled?: number
        readonly numberReady?: number
        readonly updatedNumberScheduled?: number
        readonly numberAvailable?: number
    }
}

/** Reads a workload as `kubectl rollout status` does: the controller saw this generation, every pod is new and available, no old one is left. */
export const workloadReadingOf = (kind: WorkloadKind, name: string, object: WorkloadObject): WorkloadReading => {
    const status = object.status ?? {}
    const daemon = kind === "daemonset"
    const desired = daemon ? (status.desiredNumberScheduled ?? 0) : (object.spec?.replicas ?? 1)
    const ready = (daemon ? status.numberReady : status.readyReplicas) ?? 0
    const updated = (daemon ? status.updatedNumberScheduled : status.updatedReplicas) ?? 0
    const available = (daemon ? status.numberAvailable : status.availableReplicas) ?? 0
    const seen = (status.observedGeneration ?? 0) >= (object.metadata?.generation ?? 0)
    const revised = kind !== "statefulset" || desired === 0 || status.updateRevision === undefined || status.currentRevision === status.updateRevision
    const rolled = kind === "statefulset" ? (updated >= desired || status.currentRevision === status.updateRevision) && revised : updated >= desired
    const old = daemon ? 0 : (status.replicas ?? 0) - desired
    return { state: { kind, name, desired, ready, updated, available }, done: seen && rolled && available >= desired && ready >= desired && old <= 0 }
}

/** Reads, scales and restarts a Deployment, StatefulSet or DaemonSet in one namespace. */
export class KubernetesWorkloads {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    /** Rolls the pods of a workload, as `kubectl rollout restart` does. */
    async restart(kind: WorkloadKind, name: string): Promise<WorkloadRestart> {
        requireDnsSubdomain("name", name)
        const namespace = this.#settings.namespace
        const at = this.#settings.clock.now()
        const request = { name, namespace, body: restartPatchOf(at) }
        const merge = setHeaderOptions("Content-Type", PatchStrategy.MergePatch)
        const patch =
            kind === "deployment"
                ? this.#apis.apps.patchNamespacedDeployment(request, merge)
                : kind === "statefulset"
                  ? this.#apis.apps.patchNamespacedStatefulSet(request, merge)
                  : this.#apis.apps.patchNamespacedDaemonSet(request, merge)
        await this.#call(`${kind}s.restart`, kind, name, patch)
        return { kind, name, restartedAt: at.toISOString() }
    }

    /** Sets how many pods a Deployment or StatefulSet runs, through its `scale` subresource. */
    async scale(kind: Exclude<WorkloadKind, "daemonset">, name: string, replicas: number): Promise<void> {
        requireDnsSubdomain("name", name)
        requireWhole("replicas", replicas, 0, 10_000)
        const request = { name, namespace: this.#settings.namespace, body: { spec: { replicas } } }
        const merge = setHeaderOptions("Content-Type", PatchStrategy.MergePatch)
        const patch = kind === "deployment" ? this.#apis.apps.patchNamespacedDeploymentScale(request, merge) : this.#apis.apps.patchNamespacedStatefulSetScale(request, merge)
        await this.#call(`${kind}s.scale`, kind, name, patch)
    }

    /** Waits until the newest template of a workload is rolled out and available; past `timeoutMs` rejects with `KUBERNETES_WAIT_TIMEOUT`. */
    async waitReady(kind: WorkloadKind, name: string, options: WorkloadWaitOptions): Promise<WorkloadState> {
        requireWhole("timeoutMs", options.timeoutMs, 1, 86_400_000)
        const clock = this.#settings.clock
        const deadline = clock.now().getTime() + options.timeoutMs
        let last: WorkloadState | null = null
        for (;;) {
            try {
                const reading = workloadReadingOf(kind, name, await this.#read(kind, name))
                if (reading.done) return reading.state
                last = reading.state
            } catch (error) {
                if (last === null || !isTransient(error)) throw error
            }
            const left = deadline - clock.now().getTime()
            if (left <= 0) {
                throw new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, {
                    detail: `the ${kind} was not ready within ${String(options.timeoutMs)} ms`,
                    context: { operation: "workloads.waitReady", kind, name, ready: last.ready, desired: last.desired },
                })
            }
            await clock.sleep(Math.min(this.#settings.pollIntervalMs, left))
        }
    }

    /** The images a workload's pod template names, init containers first. */
    async images(kind: WorkloadKind, name: string): Promise<WorkloadImage[]> {
        const spec = (await this.#read(kind, name)).spec?.template?.spec
        const of = (containers: readonly { name: string; image?: string }[], init: boolean): WorkloadImage[] =>
            containers.map((container) => ({ container: container.name, image: container.image ?? "", init }))
        return [...of(spec?.initContainers ?? [], true), ...of(spec?.containers ?? [], false)]
    }

    async #read(kind: WorkloadKind, name: string): Promise<WorkloadObject> {
        requireDnsSubdomain("name", name)
        const request = { name, namespace: this.#settings.namespace }
        const read =
            kind === "deployment"
                ? this.#apis.apps.readNamespacedDeployment(request)
                : kind === "statefulset"
                  ? this.#apis.apps.readNamespacedStatefulSet(request)
                  : this.#apis.apps.readNamespacedDaemonSet(request)
        return this.#call(`${kind}s.read`, kind, name, read)
    }

    async #call<T>(operation: string, kind: WorkloadKind, name: string, call: Promise<T>): Promise<T> {
        try {
            return await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: false, context: { namespace: this.#settings.namespace, kind, name } })
        }
    }
}
