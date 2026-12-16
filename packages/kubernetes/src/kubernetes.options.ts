/** Inside a pod: the service account token, the cluster CA and the pod's namespace are read from the mounted service-account files. */
export interface InClusterConnection {
    readonly kind: "in-cluster"
}

/** Outside a cluster (a developer machine, a CI runner): a kubeconfig file and, optionally, one of its contexts. */
export interface KubeconfigConnection {
    readonly kind: "kubeconfig"
    /** The kubeconfig file. Leave out for the client's default lookup (`KUBECONFIG`, then `~/.kube/config`). */
    readonly path?: string
    /** The context to use. Leave out for the file's current context. */
    readonly context?: string
}

/** No cluster (docker compose dev): the module registers, and every call refuses with `KUBERNETES_OFF`. */
export interface OffConnection {
    readonly kind: "off"
}

/** How the module reaches the API server. */
export type KubernetesConnection = InClusterConnection | KubeconfigConnection | OffConnection

/** The time source of the package; a spec passes its own. */
export interface KubernetesClock {
    /** The current time. */
    now(): Date
    /** Resolves after `milliseconds`. */
    sleep(milliseconds: number): Promise<void>
}

/** Schedules a callback once; a spec passes its own so a watch's backoff and idle timers run when it says. */
export interface KubernetesTimer {
    /** Runs `callback` after `milliseconds`; the answer cancels it (a no-op once it ran). */
    schedule(callback: () => void, milliseconds: number): () => void
}

/** The settings of the module, parsed by the app (BE-CONFIG-2); the package reads no environment of its own. */
export interface KubernetesOptions {
    /** How to reach the API server. */
    readonly connection: KubernetesConnection
    /**
     * The one namespace every call works in. Defaults to the pod's own namespace in-cluster (the service-account namespace file),
     * to the context's namespace with a kubeconfig (else `default`), and to `default` when off.
     */
    readonly namespace?: string
    /** How long one API request may take, in milliseconds. Defaults to 30000. */
    readonly requestTimeoutMs?: number
    /** How often `wait` reads a Job's status, in milliseconds. Defaults to 2000. */
    readonly pollIntervalMs?: number
    /** The time source. Defaults to the system clock. */
    readonly clock?: KubernetesClock
    /** The timer of a watch's reconnect backoff and idle check. Defaults to `setTimeout`. */
    readonly timer?: KubernetesTimer
    /** The random source of a watch's backoff jitter, a number in [0, 1). Defaults to `Math.random`. */
    readonly random?: () => number
}

/** The time one API request may take when the options name none. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
/** The interval of `wait` when the options name none. */
export const DEFAULT_POLL_INTERVAL_MS = 2_000

/** The system clock. */
export const systemClock: KubernetesClock = {
    now: () => new Date(),
    sleep: (milliseconds) =>
        new Promise((resolve) => {
            setTimeout(resolve, milliseconds)
        }),
}

/** The system timer: `setTimeout` and `clearTimeout`. */
export const systemTimer: KubernetesTimer = {
    schedule: (callback, milliseconds) => {
        const handle = setTimeout(callback, milliseconds)
        return () => {
            clearTimeout(handle)
        }
    },
}

/** The options the services work on, every default applied. */
export interface KubernetesSettings {
    readonly namespace: string
    readonly requestTimeoutMs: number
    readonly pollIntervalMs: number
    readonly clock: KubernetesClock
    readonly timer: KubernetesTimer
    readonly random: () => number
}

const positive = (name: string, value: number): number => {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`kubernetes: ${name} must be a positive whole number, got ${String(value)}`)
    return value
}

/** Applies the defaults to everything but the namespace, which depends on the connection, and refuses a timeout or interval that cannot work. */
export const resolveSettings = (options: KubernetesOptions, namespace: string): KubernetesSettings => ({
    namespace,
    requestTimeoutMs: positive("requestTimeoutMs", options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS),
    pollIntervalMs: positive("pollIntervalMs", options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS),
    clock: options.clock ?? systemClock,
    timer: options.timer ?? systemTimer,
    random: options.random ?? Math.random,
})
