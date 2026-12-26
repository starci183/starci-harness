import type { KubernetesError, KubernetesErrorCode } from "./errors.ts"

/** One environment variable read from a key of a Secret, never written into the Job. */
export interface SecretEnvSource {
    /** The Secret's name. */
    readonly secret: string
    /** The key within it. */
    readonly key: string
    /** Start without the variable when the Secret or the key is not there. */
    readonly optional?: boolean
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

/** A claim that already exists in the namespace (a backup folder); the Job never creates or deletes it. */
export interface ClaimVolume {
    /** The volume name, an RFC 1123 label. */
    readonly name: string
    /** Where the container sees it: an absolute path. */
    readonly mountPath: string
    /** The PersistentVolumeClaim's name. */
    readonly claim: string
    /** Mount it read-only. */
    readonly readOnly?: boolean
}

/** A volume of a Job: a scratch directory, or an existing claim. */
export type JobVolume = EmptyDirVolume | ClaimVolume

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
export type JobSpec = JobSpecBase & JobNaming

/** How a Job is named: a prefix the package completes, or a fixed name a second `run` finds again. Exactly one of them. */
export type JobNaming =
    | {
          /** The start of the Job's name; the package appends `-` and a random suffix. An RFC 1123 label of at most 50 characters. */
          readonly namePrefix: string
          readonly name?: never
      }
    | {
          /** The Job's whole name (an RFC 1123 label): a second `run` with the same name and spec follows the Job that stands. */
          readonly name: string
          readonly namePrefix?: never
      }

/** Everything of a Job but its name. */
export interface JobSpecBase {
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
    /** Scratch directories and existing claims. */
    readonly volumes?: readonly JobVolume[]
    /** The group that owns the mounted volumes, so a non-root Job can write to a claim. */
    readonly fsGroup?: number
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

/** What `run` answers. */
export interface JobRun extends JobRef {
    /** False when a Job of this fixed name and spec already stood and nothing was created. */
    readonly created: boolean
}

/** What `run` takes beside the spec; only a fixed name reads it. */
export interface JobRunOptions {
    /** What to do when the Job of this name stands and failed: `refuse` (default, `KUBERNETES_JOB_FAILED`) or `replace` it. */
    readonly whenFailed?: "refuse" | "replace"
    /** How long to wait for a Job being removed to be gone, in milliseconds. Defaults to 180000. */
    readonly replaceTimeoutMs?: number
}

/** The newest pod of a Job. */
export interface JobPod {
    readonly name: string
    /** `Pending`, `Running`, `Succeeded`, `Failed` or `Unknown`. */
    readonly phase: string
    /** True while the container runs, so `pods.exec` reaches it. */
    readonly running: boolean
    /** The exit code of the container once it ended, else null. */
    readonly exitCode: number | null
}

/** What `follow` takes. */
export interface JobFollowOptions {
    /** Start this many lines before the end; leave out for the whole log. */
    readonly tailLines?: number
    /** Ends the stream; the iteration then returns. */
    readonly signal?: AbortSignal
    /** How long to wait for the Job's pod to start, in milliseconds. Defaults to 60000. */
    readonly waitForPodMs?: number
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
    /** The Job object's `metadata.uid`: unique across every Job ever created, so a key that survives a name reused; empty if absent. */
    readonly uid: string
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

/**
 * What a watch delivers about one Job: `added` the first time the watch sees it, `finished` exactly once per watch when its phase first
 * reads succeeded or failed (also for a Job already finished when the watch starts), `changed` when its status changes otherwise, and
 * `removed` when it is deleted (or found gone by a re-list, with the last status the watch knew).
 */
export type JobWatchEventType = "added" | "changed" | "finished" | "removed"

/** One event of a watch. */
export interface JobWatchEvent {
    readonly type: JobWatchEventType
    readonly job: JobStatus
}

/** What a watch calls per event: the events of one Job one at a time, in order; a throw or rejection reaches `onError` and the watch goes on. */
export type JobWatchHandler = (event: JobWatchEvent) => Promise<void> | void

/** The reconnect backoff of a watch: each wait is drawn from [half, all] of `min(maxMs, initialMs * 2^attempt)`. */
export interface JobWatchBackoff {
    /** The first ceiling, in milliseconds (1 to 600000). Defaults to 1000. */
    readonly initialMs?: number
    /** The highest ceiling, in milliseconds (`initialMs` to 3600000). Defaults to 30000. */
    readonly maxMs?: number
}

/** What `watch` takes. */
export interface JobWatchOptions {
    /** A label selector, joined with the package's own `app.kubernetes.io/managed-by` label. */
    readonly labelSelector?: string
    /** Receives every failure the watch survives: a lost or refused stream, a failed re-list, a handler that threw. */
    readonly onError?: (error: KubernetesError) => void
    /** The reconnect backoff. */
    readonly backoff?: JobWatchBackoff
    /** How long the API server keeps one stream open before it ends it and the watch reconnects, in seconds (1 to 3600). Defaults to 300. */
    readonly timeoutSeconds?: number
}

/** The health of a watch. */
export interface JobWatchState {
    /** True while a stream is open. */
    readonly connected: boolean
    /** When the watch last heard from the API: a list answered, an event or a bookmark. */
    readonly lastEventAt: Date | null
    /** How many times the watch has listed or opened a stream again after the first. */
    readonly reconnects: number
    /** The code of the last failure of the stream or a list; handler failures are not counted here. */
    readonly lastError: KubernetesErrorCode | null
    /** True once `stop` was called. */
    readonly stopped: boolean
}

/** A running watch of the Jobs this package created. */
export interface KubernetesJobWatch {
    /** The watch's health, for a readiness or liveness check. */
    state(): JobWatchState
    /** Ends the stream and the timers, waits for a handler call in progress, and drops the events not yet delivered; idempotent. */
    stop(): Promise<void>
}
