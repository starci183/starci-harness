/** One environment variable read from a key of a Secret, never written into the Job. */
export interface SecretEnvSource {
    /** The Secret's name. */
    readonly secret: string
    /** The key within it. */
    readonly key: string
}

/** CPU and memory for one side of the container's resources. */
export interface ResourceAmounts {
    /** A CPU quantity (`250m`, `1`). */
    readonly cpu?: string
    /** A memory quantity (`256Mi`, `1Gi`). */
    readonly memory?: string
}

/** The container's resource requests and limits. */
export interface JobResources {
    readonly requests?: ResourceAmounts
    readonly limits?: ResourceAmounts
}

/** A scratch directory: the only writable place of a read-only root filesystem. */
export interface EmptyDirVolume {
    /** The volume name, an RFC 1123 label. */
    readonly name: string
    /** Where the container sees it: an absolute path. */
    readonly mountPath: string
    /** The most the directory may hold (`64Mi`); every scratch directory is bounded. */
    readonly sizeLimit: string
    /** `Memory` for a tmpfs, counted against the container's memory; leave out for node disk. */
    readonly medium?: "Memory"
}

/** The labels the pod carries so the NetworkPolicies of the chart select it; the package creates no NetworkPolicy. */
export interface JobNetwork {
    readonly labels: Readonly<Record<string, string>>
}

/**
 * The secure defaults a caller may switch off, one field each, with the reason that is written on the Job as the annotation
 * `starci.dev/unsafe`. Host networking, the host PID and IPC namespaces, host paths, privileged containers and any restart policy but
 * `Never` cannot be switched on at all.
 */
export interface JobUnsafe {
    /** Why the defaults do not hold for this Job; required and non-empty. */
    readonly reason: string
    /** Let the container run as root (drops `runAsNonRoot`). */
    readonly runAsRoot?: true
    /** Let the container write to its root filesystem. */
    readonly writableRootFilesystem?: true
    /** Let a process gain more privileges than its parent (setuid binaries). */
    readonly allowPrivilegeEscalation?: true
    /** Mount the service account token into the pod (needed only by a Job that calls the API itself). */
    readonly automountServiceAccountToken?: true
    /** Capabilities to add back after `drop: ALL` (`NET_BIND_SERVICE`). */
    readonly addCapabilities?: readonly string[]
    /** Run without the runtime's default seccomp profile. */
    readonly seccompUnconfined?: true
}

/** One one-off Job: one container, run once, removed `ttlSecondsAfterFinished` after it ends. */
export interface JobSpec {
    /** The start of the Job's name; the package appends `-` and a random suffix. An RFC 1123 label of at most 50 characters. */
    readonly namePrefix: string
    /** The image, pinned by digest (`registry/name@sha256:...`) unless `allowTag` is set. */
    readonly image: string
    /** Admit an image by tag; the tag must still be explicit and not `latest`. */
    readonly allowTag?: boolean
    /** The entrypoint; leave out for the image's. */
    readonly command?: readonly string[]
    /** The arguments; leave out for the image's. */
    readonly args?: readonly string[]
    /** Plain environment values: never a secret (use `secretEnv`). */
    readonly env?: Readonly<Record<string, string>>
    /** Environment variables read from Secret keys at start, by name. */
    readonly secretEnv?: Readonly<Record<string, SecretEnvSource>>
    /** Resource requests and limits. */
    readonly resources?: JobResources
    /** How long the Job may run before Kubernetes ends it, in seconds. Defaults to 3600. */
    readonly activeDeadlineSeconds?: number
    /** How long a finished Job stays readable before Kubernetes deletes it, in seconds. Defaults to 600. */
    readonly ttlSecondsAfterFinished?: number
    /** How many times a failed pod is retried. Defaults to 0. */
    readonly backoffLimit?: number
    /** The service account the pod runs as; its token is not mounted unless `unsafe.automountServiceAccountToken`. */
    readonly serviceAccountName?: string
    /** The user id the container runs as (at least 1 unless `unsafe.runAsRoot`). */
    readonly runAsUser?: number
    /** The group id the container runs as. */
    readonly runAsGroup?: number
    /** Labels of the Job and its pod. */
    readonly labels?: Readonly<Record<string, string>>
    /** Annotations of the Job and its pod. */
    readonly annotations?: Readonly<Record<string, string>>
    /** Scratch directories. */
    readonly volumes?: readonly EmptyDirVolume[]
    /** The pod's network labels. */
    readonly network?: JobNetwork
    /** The secure defaults this Job switches off, with the reason. */
    readonly unsafe?: JobUnsafe
}

/** The Job `run` created. */
export interface JobRef {
    readonly name: string
    readonly namespace: string
}

/** Where a Job is. */
export type JobPhase = "pending" | "running" | "succeeded" | "failed"

/** Why a Job failed, from its `Failed` (or `FailureTarget`) condition. */
export interface JobFailure {
    /** The condition's reason (`BackoffLimitExceeded`, `DeadlineExceeded`, `PodFailurePolicy`). */
    readonly reason: string
    /** The condition's message. */
    readonly message: string
}

/** A Job's state, read from its status and conditions. */
export interface JobStatus extends JobRef {
    readonly phase: JobPhase
    /** When the Job object was created. */
    readonly createdAt: Date | null
    /** When the Job controller started it. */
    readonly startedAt: Date | null
    /** When it succeeded or failed. */
    readonly finishedAt: Date | null
    /** Why it failed; null unless `phase` is `failed`. */
    readonly failure: JobFailure | null
    /** Pods running or pending now. */
    readonly active: number
    readonly succeeded: number
    readonly failed: number
    /** The Job's labels. */
    readonly labels: Readonly<Record<string, string>>
}

/** What `wait` takes. */
export interface JobWaitOptions {
    /** How long to wait for the Job to succeed or fail, in milliseconds. */
    readonly timeoutMs: number
}

/** What `logs` takes. */
export interface JobLogOptions {
    /** The last lines to return (1 to 10000). Defaults to 1000. */
    readonly tailLines?: number
    /** The most bytes to return (1 to 10485760); the text is cut to it. Defaults to 1048576. */
    readonly limitBytes?: number
}

/** The log of a Job's pod. */
export interface JobLogs {
    /** The pod the log was read from: the newest of the Job. */
    readonly pod: string
    readonly text: string
}

/** What `list` takes. */
export interface JobListOptions {
    /** A label selector, joined with the package's own `app.kubernetes.io/managed-by` label. */
    readonly labelSelector?: string
    /** The most Jobs per page (1 to 500). Defaults to 100. */
    readonly limit?: number
    /** The `next` token of the previous page. */
    readonly continueFrom?: string
}

/** One page of Jobs. */
export interface JobPage {
    readonly items: readonly JobStatus[]
    /** The token of the next page, or null on the last one. */
    readonly next: string | null
}
