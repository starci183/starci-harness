import { invalid } from "./errors.ts"
import type { EngineJobServiceSpec, EngineSecretReference, EngineTmpfsMount } from "./engine/types.ts"

/** A Swarm secret as `SwarmSecrets.put` returns it: the service reference needs its ID, the name is for display and removal. */
export interface SwarmSecretRef {
    readonly id: string
    readonly name: string
}

/** A secret mounted into the job as a file under `/run/secrets/`. */
export interface SwarmSecretMount {
    readonly secret: SwarmSecretRef
    /** The file name under `/run/secrets/` (letters, digits, `.`, `_`, `-`). */
    readonly target: string
    /** The file mode. Defaults to 0o400 (owner read only). */
    readonly mode?: number
}

/** CPU in cores (0.5 is half a CPU) and memory in bytes. */
export interface SwarmResourceAmounts {
    readonly cpus?: number
    readonly memoryBytes?: number
}

/** The limits of a job's container: the amounts, plus the most processes it may have. */
export interface SwarmResourceLimits extends SwarmResourceAmounts {
    /** The most processes (`Resources.Limits.Pids`, API 1.41). Defaults to 256. */
    readonly pids?: number
}

/** What a job may use and what the scheduler holds for it. */
export interface SwarmJobResources {
    /** Defaults to 1 CPU, 512 MiB and 256 processes. */
    readonly limits?: SwarmResourceLimits
    /** Defaults to none. */
    readonly reservations?: SwarmResourceAmounts
}

/** A size-limited in-memory filesystem, the only writable place a job has under the read-only root. */
export interface SwarmTmpfsMount {
    /** An absolute path inside the container. */
    readonly target: string
    /** The size limit in bytes; required. */
    readonly sizeBytes: number
    /** The permission mode, an integer (0o1777 for a shared /tmp). Defaults to the Engine's. */
    readonly mode?: number
}

/**
 * The switches of a secure default. Each one weakens the job's isolation and is named for that; there is no switch for
 * privileged mode, the host network, a bind mount or the Docker socket: the package never creates them.
 */
export interface SwarmJobUnsafe {
    /** Lets `user` be root (`0`, `root` or a `0:` group form). */
    readonly allowRoot?: true
    /** Leaves the root filesystem writable. */
    readonly writableRootFilesystem?: true
    /** Adds these capabilities back after dropping ALL (`CAP_NET_BIND_SERVICE`, ...). */
    readonly addCapabilities?: readonly string[]
    /** Lets `resources.limits.pids` be 0, which the Engine reads as unlimited. */
    readonly unlimitedPids?: true
}

/** One one-off job: a replicated-job service with one completion. */
export interface SwarmJobSpec {
    /** The start of the service name: lowercase letters, digits and `-`, 1 to 40, starting with a letter; a random suffix is added. */
    readonly namePrefix: string
    /** The image by digest (`repo@sha256:<64 hex>`); a tag only with `allowTag`. */
    readonly image: string
    /** Lets `image` be a tag: the job then runs whatever the tag points to when a node pulls it. */
    readonly allowTag?: true
    /** The entrypoint, replacing the image's. */
    readonly command?: readonly string[]
    /** The arguments. */
    readonly args?: readonly string[]
    /** Environment variables. Put secret values in `secretRefs`, not here: the Engine shows the environment to anyone who can inspect the service. */
    readonly env?: Readonly<Record<string, string>>
    /** Secrets mounted as files. */
    readonly secretRefs?: readonly SwarmSecretMount[]
    /** Limits and reservations. */
    readonly resources?: SwarmJobResources
    /** How long the job may run, in seconds, from its creation; `wait` and `reap` cancel it after (Swarm has no active deadline). */
    readonly deadlineSeconds?: number
    /** Overlay networks to attach (by name or ID); none by default. `host` is refused. */
    readonly networks?: readonly string[]
    /** Labels of the service; keys under `starci.swarm.` are the package's. */
    readonly labels?: Readonly<Record<string, string>>
    /** Size-limited tmpfs mounts. */
    readonly tmpfs?: readonly SwarmTmpfsMount[]
    /** Placement constraints (`node.role==worker`, `node.labels.pool==jobs`), all of which must hold. */
    readonly placement?: readonly string[]
    /** The numeric `uid` or `uid:gid` the job runs as. Defaults to `65534:65534` (nobody). */
    readonly user?: string
    /** The working directory. */
    readonly workingDir?: string
    /** The explicit switches of a secure default. */
    readonly unsafe?: SwarmJobUnsafe
}

/** The label prefix the package owns. */
export const LABEL_PREFIX = "starci.swarm."
/** The label every job service carries. */
export const JOB_LABEL = `${LABEL_PREFIX}job`
/** The label holding the instant (epoch milliseconds) a job's deadline passes. */
export const DEADLINE_LABEL = `${LABEL_PREFIX}deadline-at`
/** The user a job runs as by default: nobody. */
export const DEFAULT_USER = "65534:65534"
/** The CPU limit of a job when the spec names none, in cores. */
export const DEFAULT_CPUS = 1
/** The memory limit of a job when the spec names none. */
export const DEFAULT_MEMORY_BYTES = 512 * 1024 * 1024
/** The process limit of a job when the spec names none. */
export const DEFAULT_PIDS = 256
/** The mode of a mounted secret file when the mount names none. */
export const DEFAULT_SECRET_MODE = 0o400
/** The log driver and its rotation: `GET /services/{id}/logs` reads `json-file`, `local` and `journald` only. */
export const JOB_LOG_DRIVER = { Name: "json-file", Options: { "max-size": "10m", "max-file": "2" } } as const

const NAME_PREFIX = /^[a-z][a-z0-9-]{0,39}$/u
const NAME_SUFFIX = /^[a-z0-9]{4,16}$/u
const DIGEST_IMAGE = /^[^\s@]+@sha256:[a-f0-9]{64}$/u
const TAG_IMAGE = /^[^\s@]+(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/u
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u
const SECRET_TARGET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const NUMERIC_USER = /^(\d+)(?::(\d+))?$/u
const LABEL_KEY = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/u
const CAPABILITY = /^CAP_[A-Z_]+$/u
const FORBIDDEN_NETWORKS: ReadonlySet<string> = new Set(["host", "bridge", "none", "ingress", "docker_gwbridge"])
const FORBIDDEN_TMPFS_TARGETS = ["/proc", "/sys", "/dev", "/run/secrets", "/var/run", "/run/docker.sock"]

/** A uid and gid, the job's user and the owner of its secret files. */
interface UserIds {
    readonly user: string
    readonly uid: string
    readonly gid: string
}

const userOf = (spec: SwarmJobSpec): UserIds => {
    const user = spec.user ?? DEFAULT_USER
    const match = NUMERIC_USER.exec(user)
    const uid = match?.[1]
    if (uid === undefined) throw invalid("user", "a numeric uid or uid:gid")
    const gid = match?.[2] ?? uid
    if ((uid === "0" || gid === "0") && spec.unsafe?.allowRoot !== true) throw invalid("user", "not root unless unsafe.allowRoot")
    return { user, uid, gid }
}

const imageOf = (spec: SwarmJobSpec): string => {
    if (DIGEST_IMAGE.test(spec.image)) return spec.image
    if (spec.allowTag === true && TAG_IMAGE.test(spec.image)) return spec.image
    throw invalid("image", spec.allowTag === true ? "an image reference" : "pinned by digest (repo@sha256:...) unless allowTag")
}

const wholeAtLeast = (value: number, minimum: number, field: string): number => {
    if (!Number.isSafeInteger(value) || value < minimum) throw invalid(field, `a whole number of at least ${String(minimum)}`)
    return value
}

const nanoCpus = (cpus: number, field: string): number => {
    if (!Number.isFinite(cpus) || cpus <= 0) throw invalid(field, "a positive number of CPUs")
    return Math.round(cpus * 1e9)
}

const envOf = (env: Readonly<Record<string, string>> | undefined): readonly string[] =>
    Object.entries(env ?? {}).map(([key, value]) => {
        if (!ENV_KEY.test(key)) throw invalid(`env.${key.slice(0, 64)}`, "a variable name")
        if (value.includes("\u0000")) throw invalid(`env.${key}`, "no NUL character")
        return `${key}=${value}`
    })

const secretsOf = (mounts: readonly SwarmSecretMount[] | undefined, ids: UserIds): readonly EngineSecretReference[] => {
    const seen = new Set<string>()
    return (mounts ?? []).map((mount, index) => {
        if (!SECRET_TARGET.test(mount.target) || mount.target.includes("..")) throw invalid(`secretRefs.${String(index)}.target`, "a file name of letters, digits, '.', '_' and '-'")
        if (seen.has(mount.target)) throw invalid(`secretRefs.${String(index)}.target`, "unique")
        seen.add(mount.target)
        if (mount.secret.id === "" || mount.secret.name === "") throw invalid(`secretRefs.${String(index)}.secret`, "an id and a name")
        const mode = mount.mode ?? DEFAULT_SECRET_MODE
        if (!Number.isInteger(mode) || mode < 0 || mode > 0o777) throw invalid(`secretRefs.${String(index)}.mode`, "a file mode from 0 to 0o777")
        return { File: { Name: mount.target, UID: ids.uid, GID: ids.gid, Mode: mode }, SecretID: mount.secret.id, SecretName: mount.secret.name }
    })
}

const tmpfsOf = (mounts: readonly SwarmTmpfsMount[] | undefined): readonly EngineTmpfsMount[] =>
    (mounts ?? []).map((mount, index) => {
        const field = `tmpfs.${String(index)}`
        const target = mount.target.replace(/\/+$/u, "")
        if (!mount.target.startsWith("/") || mount.target.split("/").includes("..") || mount.target.includes("\u0000")) throw invalid(`${field}.target`, "an absolute path")
        if (target === "" || FORBIDDEN_TMPFS_TARGETS.some((forbidden) => target === forbidden || target.startsWith(`${forbidden}/`))) {
            throw invalid(`${field}.target`, "not the root, a system path or the secrets folder")
        }
        const sizeBytes = wholeAtLeast(mount.sizeBytes, 1, `${field}.sizeBytes`)
        if (mount.mode !== undefined && (!Number.isInteger(mount.mode) || mount.mode < 0 || mount.mode > 0o7777)) throw invalid(`${field}.mode`, "a mode from 0 to 0o7777")
        return { Type: "tmpfs", Target: target, TmpfsOptions: mount.mode === undefined ? { SizeBytes: sizeBytes } : { SizeBytes: sizeBytes, Mode: mount.mode } }
    })

const constraintsOf = (constraints: readonly string[] | undefined): readonly string[] =>
    (constraints ?? []).map((constraint, index) => {
        if (constraint.trim() === "") throw invalid(`placement.${String(index)}`, "a constraint")
        return constraint
    })

const networksOf = (networks: readonly string[] | undefined): readonly string[] =>
    (networks ?? []).map((network, index) => {
        if (network.trim() === "" || FORBIDDEN_NETWORKS.has(network.toLowerCase())) throw invalid(`networks.${String(index)}`, "an overlay network, never host, bridge, none or ingress")
        return network
    })

const labelsOf = (labels: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> => {
    for (const key of Object.keys(labels ?? {})) {
        if (!LABEL_KEY.test(key)) throw invalid(`labels.${key.slice(0, 64)}`, "a label key")
        if (key.startsWith(LABEL_PREFIX)) throw invalid(`labels.${key}`, `not under ${LABEL_PREFIX}, which the package owns`)
    }
    return labels ?? {}
}

const capabilitiesOf = (added: readonly string[] | undefined): readonly string[] =>
    (added ?? []).map((capability, index) => {
        if (!CAPABILITY.test(capability) || capability === "CAP_SYS_ADMIN") throw invalid(`unsafe.addCapabilities.${String(index)}`, "a CAP_ name other than CAP_SYS_ADMIN")
        return capability
    })

/** The service name of a job: the prefix and a random suffix, at most 57 characters (Swarm allows 63). */
export const jobNameOf = (namePrefix: string, suffix: string): string => {
    if (!NAME_PREFIX.test(namePrefix)) throw invalid("namePrefix", "lowercase letters, digits and '-', 1 to 40, starting with a letter")
    if (!NAME_SUFFIX.test(suffix)) throw invalid("nameSuffix", "4 to 16 lowercase letters or digits")
    return `${namePrefix}-${suffix}`
}

/**
 * The `POST /services/create` body of a job, every secure default set: a numeric non-root user, a read-only root
 * filesystem, ALL capabilities dropped, no new privileges, the default seccomp and AppArmor profiles, an init process,
 * a pids limit, CPU and memory limits, restart condition none, tmpfs as the only mounts, overlay networks only, and the
 * `ReplicatedJob` mode with one completion. The spec is checked first; nothing reaches the Engine when it is refused.
 */
export const buildJobService = (spec: SwarmJobSpec, name: string, createdAt: number): EngineJobServiceSpec => {
    const ids = userOf(spec)
    const image = imageOf(spec)
    const limits = spec.resources?.limits ?? {}
    const reservations = spec.resources?.reservations ?? {}
    const pids = wholeAtLeast(limits.pids ?? DEFAULT_PIDS, spec.unsafe?.unlimitedPids === true ? 0 : 1, "resources.limits.pids")
    const memoryBytes = wholeAtLeast(limits.memoryBytes ?? DEFAULT_MEMORY_BYTES, 4 * 1024 * 1024, "resources.limits.memoryBytes")
    const labels: Record<string, string> = { ...labelsOf(spec.labels), [JOB_LABEL]: "true" }
    if (spec.deadlineSeconds !== undefined) labels[DEADLINE_LABEL] = String(createdAt + wholeAtLeast(spec.deadlineSeconds, 1, "deadlineSeconds") * 1000)
    if (spec.command?.length === 0) throw invalid("command", "at least one word when given")
    if (spec.workingDir?.startsWith("/") === false) throw invalid("workingDir", "an absolute path")
    return {
        Name: name,
        Labels: labels,
        TaskTemplate: {
            ContainerSpec: {
                Image: image,
                ...(spec.command === undefined ? {} : { Command: [...spec.command] }),
                ...(spec.args === undefined ? {} : { Args: [...spec.args] }),
                Env: envOf(spec.env),
                ...(spec.workingDir === undefined ? {} : { Dir: spec.workingDir }),
                User: ids.user,
                ReadOnly: spec.unsafe?.writableRootFilesystem !== true,
                Privileges: { NoNewPrivileges: true, Seccomp: { Mode: "default" }, AppArmor: { Mode: "default" } },
                CapabilityDrop: ["ALL"],
                CapabilityAdd: capabilitiesOf(spec.unsafe?.addCapabilities),
                Mounts: tmpfsOf(spec.tmpfs),
                Secrets: secretsOf(spec.secretRefs, ids),
                Init: true,
                TTY: false,
            },
            Resources: {
                Limits: { NanoCPUs: nanoCpus(limits.cpus ?? DEFAULT_CPUS, "resources.limits.cpus"), MemoryBytes: memoryBytes, Pids: pids },
                Reservations: {
                    ...(reservations.cpus === undefined ? {} : { NanoCPUs: nanoCpus(reservations.cpus, "resources.reservations.cpus") }),
                    ...(reservations.memoryBytes === undefined ? {} : { MemoryBytes: wholeAtLeast(reservations.memoryBytes, 1, "resources.reservations.memoryBytes") }),
                },
            },
            RestartPolicy: { Condition: "none", MaxAttempts: 0 },
            Placement: { Constraints: constraintsOf(spec.placement) },
            Networks: networksOf(spec.networks).map((target) => ({ Target: target })),
            LogDriver: { Name: JOB_LOG_DRIVER.Name, Options: { ...JOB_LOG_DRIVER.Options } },
        },
        Mode: { ReplicatedJob: { MaxConcurrent: 1, TotalCompletions: 1 } },
    }
}
