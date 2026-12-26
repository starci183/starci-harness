import { createHash, randomBytes } from "node:crypto"
import type { V1Container, V1EnvVar, V1Job, V1PodSecurityContext, V1ResourceRequirements, V1SecurityContext, V1Volume, V1VolumeMount } from "@kubernetes/client-node"
import { invalidSpec } from "./errors.ts"
import type { JobResources, JobSpec, JobUnsafe, ResourceAmounts } from "./job-spec.ts"
import {
    requireAnnotations,
    requireDnsLabel,
    requireDnsSubdomain,
    requireEnvName,
    requireImage,
    requireLabels,
    requireMountPath,
    requireQuantity,
    requireSecretKey,
    requireWhole,
} from "./policy.ts"

/** The label every object this package creates carries, and every `list` selects on. */
export const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by"
/** Its value. */
export const MANAGED_BY = "starci-kubernetes"
/** The annotation that records which secure defaults a Job switched off, and why. */
export const UNSAFE_ANNOTATION = "starci.dev/unsafe"
/** The annotation of a Job run under a fixed name: the hash of what it was created from. */
export const SPEC_HASH_ANNOTATION = "starci.dev/spec-sha256"
/** The name of the Job's one container. */
export const JOB_CONTAINER = "job"

/** The longest `namePrefix`: with `-` and the 8-character suffix the name stays within 63. */
export const MAX_NAME_PREFIX = 50
/** The deadline of a Job whose spec names none, in seconds. */
export const DEFAULT_ACTIVE_DEADLINE_SECONDS = 3_600
/** How long a finished Job stays when its spec names nothing, in seconds. */
export const DEFAULT_TTL_SECONDS_AFTER_FINISHED = 600
/** The retries of a Job whose spec names none. */
export const DEFAULT_BACKOFF_LIMIT = 0

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
const CAPABILITY = /^[A-Z][A-Z_]{1,40}$/u

/** A Job name: the prefix, `-` and 8 random lowercase letters and digits. */
export const jobNameOf = (prefix: string, random: (size: number) => Uint8Array = randomBytes): string => {
    if (prefix.length > MAX_NAME_PREFIX) throw invalidSpec(`namePrefix must be at most ${String(MAX_NAME_PREFIX)} characters`, { field: "namePrefix" })
    requireDnsLabel("namePrefix", prefix)
    const suffix = Array.from(random(8), (byte) => ALPHABET[byte % ALPHABET.length] ?? "a").join("")
    return `${prefix}-${suffix}`
}

const amounts = (field: string, side: ResourceAmounts | undefined): Record<string, string> | undefined => {
    if (side === undefined) return undefined
    const out: Record<string, string> = {}
    if (side.cpu !== undefined) out.cpu = requireQuantity(`${field}.cpu`, side.cpu)
    if (side.memory !== undefined) out.memory = requireQuantity(`${field}.memory`, side.memory)
    return out
}

const resourcesOf = (resources: JobResources | undefined): V1ResourceRequirements | undefined => {
    if (resources === undefined) return undefined
    const requests = amounts("resources.requests", resources.requests)
    const limits = amounts("resources.limits", resources.limits)
    return { ...(requests === undefined ? {} : { requests }), ...(limits === undefined ? {} : { limits }) }
}

const envOf = (spec: JobSpec): V1EnvVar[] => {
    const plain = Object.entries(spec.env ?? {}).map(([name, value]): V1EnvVar => ({ name: requireEnvName(name), value }))
    const fromSecrets = Object.entries(spec.secretEnv ?? {}).map(
        ([name, source]): V1EnvVar => ({
            name: requireEnvName(name),
            valueFrom: { secretKeyRef: { name: requireDnsSubdomain("secretEnv.secret", source.secret), key: requireSecretKey(source.key), optional: source.optional === true } },
        }),
    )
    const all = [...plain, ...fromSecrets]
    if (new Set(all.map((entry) => entry.name)).size !== all.length) throw invalidSpec("an environment variable is named in both env and secretEnv", { field: "env" })
    return all
}

/** The pod volumes of a spec and the container's mounts of them. */
interface JobVolumes {
    readonly volumes: V1Volume[]
    readonly mounts: V1VolumeMount[]
}

const volumesOf = (spec: JobSpec): JobVolumes => {
    const volumes: V1Volume[] = []
    const mounts: V1VolumeMount[] = []
    const names = new Set<string>()
    const paths = new Set<string>()
    for (const volume of spec.volumes ?? []) {
        requireDnsLabel("volumes.name", volume.name)
        requireMountPath("volumes.mountPath", volume.mountPath)
        if (names.has(volume.name) || paths.has(volume.mountPath)) throw invalidSpec("a volume name or mount path is repeated", { field: "volumes" })
        names.add(volume.name)
        paths.add(volume.mountPath)
        if ("claim" in volume) {
            const readOnly = volume.readOnly === true
            volumes.push({ name: volume.name, persistentVolumeClaim: { claimName: requireDnsSubdomain("volumes.claim", volume.claim), readOnly } })
            mounts.push({ name: volume.name, mountPath: volume.mountPath, ...(readOnly ? { readOnly } : {}) })
            continue
        }
        volumes.push({
            name: volume.name,
            emptyDir: { sizeLimit: requireQuantity("volumes.sizeLimit", volume.sizeLimit), ...(volume.medium === undefined ? {} : { medium: volume.medium }) },
        })
        mounts.push({ name: volume.name, mountPath: volume.mountPath })
    }
    return { volumes, mounts }
}

const unsafeFieldsOf = (unsafe: JobUnsafe): string[] => {
    if (unsafe.reason.trim() === "" || /[\r\n]/u.test(unsafe.reason)) throw invalidSpec("unsafe.reason must be one non-empty line", { field: "unsafe.reason" })
    const fields: string[] = []
    if (unsafe.runAsRoot === true) fields.push("runAsRoot")
    if (unsafe.writableRootFilesystem === true) fields.push("writableRootFilesystem")
    if (unsafe.allowPrivilegeEscalation === true) fields.push("allowPrivilegeEscalation")
    if (unsafe.automountServiceAccountToken === true) fields.push("automountServiceAccountToken")
    if (unsafe.seccompUnconfined === true) fields.push("seccompUnconfined")
    for (const capability of unsafe.addCapabilities ?? []) {
        if (!CAPABILITY.test(capability) || capability === "ALL" || capability === "SYS_ADMIN") throw invalidSpec("unsafe.addCapabilities names a capability this package does not add", { field: "unsafe.addCapabilities" })
    }
    if ((unsafe.addCapabilities ?? []).length > 0) fields.push(`addCapabilities=${(unsafe.addCapabilities ?? []).join("+")}`)
    if (fields.length === 0) throw invalidSpec("unsafe switches nothing off; leave it out", { field: "unsafe" })
    return fields
}

const podSecurityOf = (spec: JobSpec, unsafe: JobUnsafe | undefined): V1PodSecurityContext => {
    const root = unsafe?.runAsRoot === true
    if (spec.runAsUser !== undefined) requireWhole("runAsUser", spec.runAsUser, root ? 0 : 1, 2_147_483_647)
    if (spec.runAsGroup !== undefined) requireWhole("runAsGroup", spec.runAsGroup, 0, 2_147_483_647)
    return {
        runAsNonRoot: !root,
        seccompProfile: { type: unsafe?.seccompUnconfined === true ? "Unconfined" : "RuntimeDefault" },
        ...(spec.runAsUser === undefined ? {} : { runAsUser: spec.runAsUser }),
        ...(spec.runAsGroup === undefined ? {} : { runAsGroup: spec.runAsGroup }),
        ...(spec.fsGroup === undefined ? {} : { fsGroup: requireWhole("fsGroup", spec.fsGroup, 1, 2_147_483_647) }),
    }
}

const containerSecurityOf = (unsafe: JobUnsafe | undefined): V1SecurityContext => ({
    runAsNonRoot: unsafe?.runAsRoot !== true,
    allowPrivilegeEscalation: unsafe?.allowPrivilegeEscalation === true,
    readOnlyRootFilesystem: unsafe?.writableRootFilesystem !== true,
    privileged: false,
    capabilities: { drop: ["ALL"], ...(unsafe?.addCapabilities === undefined || unsafe.addCapabilities.length === 0 ? {} : { add: [...unsafe.addCapabilities] }) },
})

/** The same value with its object keys sorted, so two equal specs hash alike. */
const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted)
    if (value === null || typeof value !== "object") return value
    return Object.fromEntries(
        Object.entries(value)
            .sort(([left], [right]) => (left < right ? -1 : 1))
            .map(([key, entry]) => [key, sorted(entry)]),
    )
}

/** The hash of what a Job is created from. */
const specHashOf = (job: V1Job): string =>
    createHash("sha256")
        .update(JSON.stringify(sorted({ labels: job.metadata?.labels, annotations: job.metadata?.annotations, spec: job.spec })))
        .digest("hex")

/**
 * The batch/v1 Job of a spec, every rule checked before it is built: the name, labels, annotations, image, environment, quantities and
 * volumes. The pod runs as non-root with no privilege escalation, a read-only root filesystem, every capability dropped, the runtime's
 * default seccomp profile and no service account token, on no host namespace and no host path, and is never restarted; `unsafe` alone
 * switches one of those off, and says so in an annotation.
 */
export const jobManifest = (spec: JobSpec, name: string, namespace: string): V1Job => {
    requireDnsLabel("namespace", namespace)
    requireDnsLabel("name", name)
    const image = requireImage(spec.image, spec.allowTag === true)
    const labels = { ...requireLabels("labels", spec.labels ?? {}), [MANAGED_BY_LABEL]: MANAGED_BY }
    if (spec.labels?.[MANAGED_BY_LABEL] !== undefined) throw invalidSpec("labels may not set the package's managed-by label", { field: "labels", key: MANAGED_BY_LABEL })
    const podLabels = { ...requireLabels("network.labels", spec.network?.labels ?? {}), ...labels }
    const unsafe = spec.unsafe
    const unsafeFields = unsafe === undefined ? null : unsafeFieldsOf(unsafe)
    if (spec.annotations?.[SPEC_HASH_ANNOTATION] !== undefined) throw invalidSpec("annotations may not set the spec hash annotation", { field: "annotations", key: SPEC_HASH_ANNOTATION })
    if ((spec.name === undefined) === (spec.namePrefix === undefined)) throw invalidSpec("a Job takes exactly one of name and namePrefix", { field: "name" })
    if (spec.annotations?.[UNSAFE_ANNOTATION] !== undefined) throw invalidSpec("annotations may not set the unsafe annotation", { field: "annotations", key: UNSAFE_ANNOTATION })
    const annotations = {
        ...requireAnnotations("annotations", spec.annotations ?? {}),
        ...(unsafe === undefined || unsafeFields === null ? {} : { [UNSAFE_ANNOTATION]: `${unsafeFields.join(",")}; ${unsafe.reason.trim()}` }),
    }
    const serviceAccountName = spec.serviceAccountName === undefined ? undefined : requireDnsSubdomain("serviceAccountName", spec.serviceAccountName)
    const { volumes, mounts } = volumesOf(spec)
    const resources = resourcesOf(spec.resources)
    const container: V1Container = {
        name: JOB_CONTAINER,
        image,
        imagePullPolicy: "IfNotPresent",
        ...(spec.command === undefined ? {} : { command: [...spec.command] }),
        ...(spec.args === undefined ? {} : { args: [...spec.args] }),
        env: envOf(spec),
        ...(resources === undefined ? {} : { resources }),
        securityContext: containerSecurityOf(unsafe),
        volumeMounts: mounts,
    }
    const job: V1Job = {
        apiVersion: "batch/v1",
        kind: "Job",
        metadata: { name, namespace, labels, annotations },
        spec: {
            activeDeadlineSeconds: requireWhole("activeDeadlineSeconds", spec.activeDeadlineSeconds ?? DEFAULT_ACTIVE_DEADLINE_SECONDS, 1, 604_800),
            ttlSecondsAfterFinished: requireWhole("ttlSecondsAfterFinished", spec.ttlSecondsAfterFinished ?? DEFAULT_TTL_SECONDS_AFTER_FINISHED, 0, 604_800),
            backoffLimit: requireWhole("backoffLimit", spec.backoffLimit ?? DEFAULT_BACKOFF_LIMIT, 0, 10),
            template: {
                metadata: { labels: podLabels, annotations },
                spec: {
                    restartPolicy: "Never",
                    automountServiceAccountToken: unsafe?.automountServiceAccountToken === true,
                    ...(serviceAccountName === undefined ? {} : { serviceAccountName }),
                    hostNetwork: false,
                    hostPID: false,
                    hostIPC: false,
                    enableServiceLinks: false,
                    securityContext: podSecurityOf(spec, unsafe),
                    containers: [container],
                    volumes,
                },
            },
        },
    }
    if (spec.name === undefined) return job
    job.metadata = { name, namespace, labels, annotations: { ...annotations, [SPEC_HASH_ANNOTATION]: specHashOf(job) } }
    return job
}
