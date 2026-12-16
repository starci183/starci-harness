import { invalid } from "./errors.ts"

/** A text, or a holder that reveals it on demand (the app's `Secret`), so a secret never travels as a bare field. */
export type SecretInput = string | SecretHolder

/** A holder that reveals a secret on demand. */
export interface SecretHolder {
    reveal(): string
}

/** The Engine on this host: a unix socket, or a Windows named pipe. */
export interface SwarmSocketConnection {
    readonly kind: "socket"
    /** The socket or pipe path. Defaults to `/var/run/docker.sock` (`//./pipe/docker_engine` on Windows). Point it at a socket proxy or a launcher, not the raw socket (README "Security"). */
    readonly path?: string
}

/** The client certificate, key and the CA that signs the Engine's certificate; TCP without TLS is not offered. */
export interface SwarmTlsSettings {
    /** The PEM CA bundle the Engine's certificate must chain to. */
    readonly ca: SecretInput
    /** The PEM client certificate. */
    readonly cert: SecretInput
    /** The PEM client key. */
    readonly key: SecretInput
    /** The name the Engine's certificate must carry, when it is not `host`. */
    readonly servername?: string
}

/** The Engine over TCP with mutual TLS (the Engine's `--tlsverify`). */
export interface SwarmTcpConnection {
    readonly kind: "tcp"
    readonly host: string
    readonly port: number
    readonly tls: SwarmTlsSettings
}

/** No Engine: the adapters are bound and every call refuses with SWARM_OFF, so an environment without Swarm still boots. */
export interface SwarmOffConnection {
    readonly kind: "off"
}

/** Where the Engine API is. */
export type SwarmConnection = SwarmSocketConnection | SwarmTcpConnection | SwarmOffConnection

/** Time as the package reads and waits on it; a spec passes a fake one. */
export interface SwarmClock {
    /** The current time. */
    now(): Date
    /** Resolves after `milliseconds`. */
    sleep(milliseconds: number): Promise<void>
}

/** A callback a `SwarmTimers` scheduled; `cancel` keeps it from running. */
export interface SwarmScheduled {
    cancel(): void
}

/** Timers as a watch arms them (its backoff and its re-read timer); a spec passes fake ones that it moves by hand. */
export interface SwarmTimers {
    /** Runs `callback` once after `milliseconds`. */
    schedule(callback: () => void, milliseconds: number): SwarmScheduled
}

/** The settings of the Swarm package, parsed by the app (BE-CONFIG-2); the package reads no environment. */
export interface SwarmOptions {
    readonly connection: SwarmConnection
    /** The Engine API version every path is prefixed with (`/v1.44/...`). Defaults to `1.44`; at least `1.44`. */
    readonly apiVersion?: string
    /** How long one Engine call may take, in milliseconds. Defaults to 30000. */
    readonly requestTimeoutMs?: number
    /** How often `wait` reads a job's status, in milliseconds. Defaults to 2000. */
    readonly pollIntervalMs?: number
    /** How many times a service update is tried when the version index moved under it. Defaults to 3. */
    readonly updateAttempts?: number
    /** The clock. Defaults to the system clock. */
    readonly clock?: SwarmClock
    /** The timers of a watch. Defaults to Node's `setTimeout`. */
    readonly timers?: SwarmTimers
    /** A number in [0, 1) for the jitter of a watch's reconnect backoff. Defaults to `Math.random`. */
    readonly random?: () => number
    /** The random suffix of a job or secret name. Defaults to 8 hex characters from `node:crypto`. */
    readonly nameSuffix?: () => string
}

/** The API version the package is written against: the first with `TaskTemplate.Networks` as the only networks field and `Privileges.Seccomp` and `AppArmor` on services. */
export const DEFAULT_API_VERSION = "1.44"
/** The time one Engine call may take when the options name none. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
/** The status poll interval of `wait` when the options name none. */
export const DEFAULT_POLL_INTERVAL_MS = 2_000
/** The attempts of a service update when the options name none. */
export const DEFAULT_UPDATE_ATTEMPTS = 3
/** The Engine socket on Linux. */
export const DEFAULT_UNIX_SOCKET = "/var/run/docker.sock"
/** The Engine pipe on Windows. */
export const DEFAULT_WINDOWS_PIPE = "//./pipe/docker_engine"

/** The text a `SecretInput` holds. */
export const revealed = (secret: SecretInput): string => (typeof secret === "string" ? secret : secret.reveal())

/** The system clock. */
export const systemClock: SwarmClock = {
    now: () => new Date(),
    sleep: (milliseconds) =>
        new Promise((resolve) => {
            setTimeout(resolve, milliseconds)
        }),
}

/** Node's own timers. */
export const systemTimers: SwarmTimers = {
    schedule: (callback, milliseconds) => {
        const timer = setTimeout(callback, milliseconds)
        return {
            cancel: () => {
                clearTimeout(timer)
            },
        }
    },
}

/** The options with every default applied and checked, the form the package works on. */
export interface SwarmSettings {
    readonly apiVersion: string
    readonly requestTimeoutMs: number
    readonly pollIntervalMs: number
    readonly updateAttempts: number
    readonly clock: SwarmClock
    readonly timers: SwarmTimers
    readonly random: () => number
    readonly nameSuffix: (() => string) | undefined
}

const API_VERSION = /^1\.(\d{2})$/u
const MIN_API_MINOR = 44

const positiveInteger = (value: number, field: string): number => {
    if (!Number.isInteger(value) || value < 1) throw invalid(field, "a whole number of at least 1")
    return value
}

/** Applies the defaults and refuses an API version older than 1.44 or a non-positive number. */
export const resolveSettings = (options: SwarmOptions): SwarmSettings => {
    const apiVersion = options.apiVersion ?? DEFAULT_API_VERSION
    const minor = API_VERSION.exec(apiVersion)?.[1]
    if (minor === undefined || Number(minor) < MIN_API_MINOR) throw invalid("apiVersion", "1.44 or newer, written 1.NN")
    return {
        apiVersion,
        requestTimeoutMs: positiveInteger(options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS, "requestTimeoutMs"),
        pollIntervalMs: positiveInteger(options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS, "pollIntervalMs"),
        updateAttempts: positiveInteger(options.updateAttempts ?? DEFAULT_UPDATE_ATTEMPTS, "updateAttempts"),
        clock: options.clock ?? systemClock,
        timers: options.timers ?? systemTimers,
        random: options.random ?? Math.random,
        nameSuffix: options.nameSuffix,
    }
}
