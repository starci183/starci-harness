import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node"
import { mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsSubdomain } from "./policy.ts"

/** The workloads `restart` rolls. */
export type WorkloadKind = "deployment" | "statefulset"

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

/** Rolls the pods of a Deployment or StatefulSet in the module's namespace, as `kubectl rollout restart` does. */
export class KubernetesWorkloads {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    /** Patches the pod template's restartedAt annotation, so the controller replaces every pod by its rollout strategy. */
    async restart(kind: WorkloadKind, name: string): Promise<WorkloadRestart> {
        requireDnsSubdomain("name", name)
        const namespace = this.#settings.namespace
        const at = this.#settings.clock.now()
        const body = restartPatchOf(at)
        const options = setHeaderOptions("Content-Type", PatchStrategy.MergePatch)
        const operation = `${kind}s.restart`
        try {
            const call = kind === "deployment" ? this.#apis.apps.patchNamespacedDeployment({ name, namespace, body }, options) : this.#apis.apps.patchNamespacedStatefulSet({ name, namespace, body }, options)
            await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: false, context: { namespace, name } })
        }
        return { kind, name, restartedAt: at.toISOString() }
    }
}
