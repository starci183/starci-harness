import { PassThrough, Readable, Transform, Writable } from "node:stream"
import type { V1Status } from "@kubernetes/client-node"
import { isRecord } from "@starci/common"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError, codeOfStatus, invalidSpec, mapApiFailure } from "./errors.ts"
import { followLog } from "./log-lines.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsLabel, requireDnsSubdomain, requireSelector, requireWhole } from "./policy.ts"

/** The bytes of output `exec` keeps per stream when the call gives no stream and names no limit. */
export const DEFAULT_EXEC_LIMIT_BYTES = 1_048_576
/** How long a program in a pod may run when the call names nothing, in milliseconds. */
export const DEFAULT_EXEC_TIMEOUT_MS = 600_000
/** Above this many bytes waiting in the socket, stdin waits. */
const STDIN_HIGH_WATER_BYTES = 4_194_304

/** One pod of the namespace. */
export interface PodSummary {
    readonly name: string
    /** `Pending`, `Running`, `Succeeded`, `Failed` or `Unknown`. */
    readonly phase: string
    /** True when its `Ready` condition holds. */
    readonly ready: boolean
    readonly containers: readonly string[]
    readonly node: string | null
}

/** What `list` takes. */
export interface PodListOptions {
    readonly labelSelector?: string
}

/** What `exec` takes beside the pod and the argument list. */
export interface PodExecOptions {
    /** The container; leave out for the pod's first. */
    readonly container?: string
    /** What the program reads on stdin. */
    readonly stdin?: string | Uint8Array | Readable
    /** Where stdout goes as it comes (the stream is ended with the program); without it the text is returned. */
    readonly stdout?: Writable
    /** Where stderr goes as it comes; without it the text is returned. */
    readonly stderr?: Writable
    /** The most bytes returned per stream (the last ones are kept). Defaults to 1048576. */
    readonly limitBytes?: number
    /** How long the program may run, in milliseconds. Defaults to 600000. */
    readonly timeoutMs?: number
    readonly signal?: AbortSignal
}

/** How a program in a pod ended; a non-zero exit is an answer, not an error. */
export interface PodExecResult {
    readonly exitCode: number
    /** Empty when the call gave its own stream. */
    readonly stdout: string
    /** Empty when the call gave its own stream. */
    readonly stderr: string
}

/** What `follow` takes. */
export interface PodFollowOptions {
    readonly container?: string
    readonly tailLines?: number
    readonly signal?: AbortSignal
}

/** A stream that keeps the last `limit` bytes written to it. */
const keeper = (limit: number): { stream: Writable; text: () => string } => {
    let kept = Buffer.alloc(0)
    const stream = new Writable({
        write(chunk: Buffer, _encoding, done) {
            const all = Buffer.concat([kept, chunk])
            kept = all.byteLength > limit ? all.subarray(all.byteLength - limit) : all
            done()
        },
    })
    return { stream, text: () => kept.toString("utf8") }
}

/** The exit code the API's Status of an ended program says, or null when it says the program never ran. */
export const exitCodeOf = (status: V1Status): number | null => {
    if (status.status === "Success") return 0
    if (status.reason !== "NonZeroExitCode") return null
    const cause = status.details?.causes?.find((entry) => entry.reason === "ExitCode")
    const code = Number(cause?.message)
    return Number.isInteger(code) ? code : null
}

/** The HTTP status a refused WebSocket upgrade carries only in its words. */
const UPGRADE_REFUSED = /Unexpected server response: (\d{3})/u

/**
 * A socket that could not be opened is rejected with the socket's own event, whose target holds the URL and so every argument of the program: nothing of the event is
 * kept, only what kind of failure its inner error was.
 */
const upgradeFailure = (error: unknown, context: Readonly<Record<string, unknown>>): KubernetesError => {
    if (error instanceof KubernetesError) return error
    const status = isRecord(error) && typeof error.message === "string" ? UPGRADE_REFUSED.exec(error.message)?.[1] : undefined
    if (status !== undefined) return new KubernetesError(codeOfStatus(Number(status)), { status: Number(status), context })
    const inner = isRecord(error) && error.error !== undefined ? error.error : error
    const mapped = mapApiFailure(inner, { operation: "pods.exec", sensitive: false, context })
    return new KubernetesError(mapped.code, { detail: mapped.detail, context })
}

/** What the socket of a running program is asked. */
interface ExecSocket {
    readonly bufferedAmount: number
    close(): void
    on(event: "close" | "error", listener: () => void): unknown
}

/** Lists the pods of one namespace, runs a program in one, and follows a log. */
export class KubernetesPods {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    async list(options: PodListOptions = {}): Promise<PodSummary[]> {
        const namespace = this.#settings.namespace
        const labelSelector = options.labelSelector === undefined ? undefined : requireSelector(options.labelSelector)
        const page = await this.#call("pods.list", "", this.#apis.core.listNamespacedPod({ namespace, ...(labelSelector === undefined ? {} : { labelSelector }) }))
        return page.items.map((pod) => ({
            name: pod.metadata?.name ?? "",
            phase: pod.status?.phase ?? "Unknown",
            ready: pod.status?.conditions?.some((condition) => condition.type === "Ready" && condition.status === "True") === true,
            containers: pod.spec?.containers.map((container) => container.name) ?? [],
            node: pod.spec?.nodeName ?? null,
        }))
    }

    /**
     * Runs a program with an argument list (no shell) in a container and answers its exit code. A connection lost before the program
     * ended rejects with `KUBERNETES_UNAVAILABLE`, past `timeoutMs` with `KUBERNETES_TIMEOUT`; the program may still be running then.
     */
    async exec(pod: string, command: readonly string[], options: PodExecOptions = {}): Promise<PodExecResult> {
        requireDnsSubdomain("pod", pod)
        if (command.length === 0) throw invalidSpec("exec takes a program and its arguments", { field: "command" })
        const limit = requireWhole("limitBytes", options.limitBytes ?? DEFAULT_EXEC_LIMIT_BYTES, 1, 104_857_600)
        const timeoutMs = requireWhole("timeoutMs", options.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS, 1, 86_400_000)
        const namespace = this.#settings.namespace
        const context = { operation: "pods.exec", namespace, name: pod }
        // Heard from before the first wait of this call: a stream that breaks with nobody listening ends the caller's process.
        const stdin = this.#watched(options.stdin, context)
        const container = options.container === undefined ? await this.#firstContainer(pod) : requireDnsLabel("container", options.container)
        const out = keeper(limit)
        const err = keeper(limit)
        const stdout = options.stdout ?? out.stream
        const stderr = options.stderr ?? err.stream
        let socket: ExecSocket | null = null
        let cancel = (): void => undefined
        let abort = (): void => undefined
        try {
            const exitCode = await new Promise<number>((resolve, reject) => {
                let settled = false
                const fail = (error: KubernetesError): void => {
                    if (settled) return
                    settled = true
                    socket?.close()
                    reject(error)
                }
                const lost = (): void => {
                    fail(new KubernetesError(KUBERNETES_ERROR_CODES.Unavailable, { detail: "the connection closed before the program ended", context }))
                }
                cancel = this.#settings.timer.schedule(() => {
                    fail(new KubernetesError(KUBERNETES_ERROR_CODES.Timeout, { detail: `the program did not end within ${String(timeoutMs)} ms`, context }))
                }, timeoutMs)
                abort = (): void => {
                    fail(new KubernetesError(KUBERNETES_ERROR_CODES.Timeout, { detail: "the call was aborted", context }))
                }
                if (options.signal?.aborted === true) {
                    abort()
                    return
                }
                // Told at once when it broke while the container was looked up; the program is then not started.
                if (stdin.whenBroken(fail)) return
                options.signal?.addEventListener("abort", abort, { once: true })
                const ended = (status: V1Status): void => {
                    if (settled) return
                    const code = exitCodeOf(status)
                    if (code === null) {
                        fail(new KubernetesError(KUBERNETES_ERROR_CODES.Rejected, { detail: status.message ?? "the program could not be started", context }))
                        return
                    }
                    settled = true
                    resolve(code)
                }
                const feed = this.#feedOf(options.stdin, () => socket)
                this.#apis.exec
                    .exec(namespace, pod, container, [...command], stdout, stderr, feed, false, ended)
                    .then(
                        (opened) => {
                            const running = opened as ExecSocket
                            socket = running
                            if (settled) {
                                running.close()
                                return
                            }
                            running.on("error", lost)
                            running.on("close", lost)
                        },
                        (error: unknown) => {
                            fail(upgradeFailure(error, context))
                        },
                    )
            })
            return { exitCode, stdout: out.text(), stderr: err.text() }
        } finally {
            cancel()
            options.signal?.removeEventListener("abort", abort)
        }
    }

    /** The lines a pod's container writes, as they come; see `jobs.follow`. */
    async *follow(pod: string, options: PodFollowOptions = {}): AsyncIterable<string> {
        requireDnsSubdomain("pod", pod)
        const container = options.container === undefined ? undefined : requireDnsLabel("container", options.container)
        yield* followLog(this.#apis, { namespace: this.#settings.namespace, pod, container, tailLines: options.tailLines, signal: options.signal })
    }

    /**
     * Listens to a stdin stream from now on, and refuses one that is broken or gone already: its error event would never come again. `whenBroken` hears of a break,
     * one that came before it was asked for as well, and then answers true.
     */
    #watched(stdin: PodExecOptions["stdin"], context: Readonly<Record<string, unknown>>): { whenBroken: (hear: (error: KubernetesError) => void) => boolean } {
        const failed = (cause: unknown): KubernetesError => new KubernetesError(KUBERNETES_ERROR_CODES.StdinFailed, { detail: "stdin broke before all of it was sent", cause, context })
        let broken: KubernetesError | null = null
        let listener: ((error: KubernetesError) => void) | null = null
        if (stdin instanceof Readable) {
            if (stdin.errored !== null || stdin.destroyed) throw failed(stdin.errored ?? undefined)
            stdin.once("error", (cause) => {
                broken = failed(cause)
                listener?.(broken)
            })
        }
        return {
            whenBroken: (hear) => {
                listener = hear
                if (broken !== null) hear(broken)
                return broken !== null
            },
        }
    }

    /** The stdin of an exec, held back while the socket has much to send. */
    #feedOf(stdin: PodExecOptions["stdin"], socket: () => ExecSocket | null): Readable | null {
        if (stdin === undefined) return null
        if (!(stdin instanceof Readable)) {
            const whole = new PassThrough()
            whole.end(stdin)
            return whole
        }
        const schedule = this.#settings.timer
        const paced = new Transform({
            transform(chunk: Buffer, _encoding, done) {
                const pass = (): void => {
                    if ((socket()?.bufferedAmount ?? 0) > STDIN_HIGH_WATER_BYTES) schedule.schedule(pass, 20)
                    else done(null, chunk)
                }
                pass()
            },
        })
        // Destroyed and not ended: an end would tell the program that it has all of its input.
        stdin.once("error", () => paced.destroy())
        return stdin.pipe(paced)
    }

    /** The API wants a container named for a pod with several; the first is the one kubectl takes. */
    async #firstContainer(pod: string): Promise<string> {
        const page = await this.#call("pods.list", pod, this.#apis.core.listNamespacedPod({ namespace: this.#settings.namespace, fieldSelector: `metadata.name=${pod}` }))
        const container = page.items[0]?.spec?.containers[0]?.name
        if (container === undefined) throw new KubernetesError(KUBERNETES_ERROR_CODES.NotFound, { detail: "there is no such pod", context: { operation: "pods.exec", name: pod } })
        return container
    }

    async #call<T>(operation: string, name: string, call: Promise<T>): Promise<T> {
        try {
            return await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: false, context: { namespace: this.#settings.namespace, ...(name === "" ? {} : { name }) } })
        }
    }
}
