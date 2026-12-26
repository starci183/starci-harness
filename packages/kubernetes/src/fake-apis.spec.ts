import { Readable } from "node:stream"
import type { Writable } from "node:stream"
import { ApiException, HttpMethod, RequestContext } from "@kubernetes/client-node"
import type { ConfigurationOptions, V1Job, V1JobList, V1Pod, V1PodList, V1Status } from "@kubernetes/client-node"
import type { AppsApi, CoreApi, ExecApi, JobsApi, KubernetesApis, LogApi, LogQuery, ObjectsApi, WatchApi } from "./client.ts"
import type { KubernetesClock, KubernetesSettings, KubernetesTimer } from "./kubernetes.options.ts"
import type { WorkloadObject } from "./workloads.ts"

/** One call the fake received: the method, the object parameter and the request options. */
export interface RecordedCall {
    readonly method: string
    readonly param: unknown
    readonly options: ConfigurationOptions | undefined
}

/** A clock a spec moves: `sleep` advances it at once. */
export class FakeClock implements KubernetesClock {
    at: number
    readonly sleeps: number[] = []

    constructor(start = Date.UTC(2026, 11, 17, 8, 0, 0)) {
        this.at = start
    }

    now(): Date {
        return new Date(this.at)
    }

    sleep(milliseconds: number): Promise<void> {
        this.sleeps.push(milliseconds)
        this.at += milliseconds
        return Promise.resolve()
    }
}

/** One callback a spec's timer holds. */
export interface ScheduledCall {
    readonly at: number
    readonly milliseconds: number
    readonly run: () => void
    cancelled: boolean
    ran: boolean
}

/** A timer a spec runs by hand: `schedule` only records, `fire` runs the earliest pending callback, `pending` lists what waits. */
export class FakeTimer implements KubernetesTimer {
    readonly calls: ScheduledCall[] = []
    at = 0

    schedule(callback: () => void, milliseconds: number): () => void {
        const call: ScheduledCall = { at: this.at + milliseconds, milliseconds, run: callback, cancelled: false, ran: false }
        this.calls.push(call)
        return () => {
            call.cancelled = true
        }
    }

    /** The callbacks neither run nor cancelled, earliest first. */
    pending(): ScheduledCall[] {
        return this.calls.filter((call) => !call.cancelled && !call.ran).sort((left, right) => left.at - right.at)
    }

    /** Runs the earliest pending callback and answers its delay; fails the spec when nothing waits. */
    fire(): number {
        const [next] = this.pending()
        if (next === undefined) throw new Error("no timer is pending")
        next.ran = true
        this.at = next.at
        next.run()
        return next.milliseconds
    }
}

/** Lets every queued promise callback run (the watch delivers events on the microtask queue). */
export const settle = (): Promise<void> =>
    new Promise((resolve) => {
        setImmediate(resolve)
    })

/** One watch stream a spec drives: `send` delivers an event line, `end` closes it as the client does (`null` for a clean end). */
export class FakeStream {
    readonly path: string
    readonly query: Readonly<Record<string, string | number | boolean | undefined>>
    readonly controller = new AbortController()
    ended = false
    readonly #callback: (type: string, object: unknown) => void
    readonly #done: (cause: unknown) => void

    constructor(path: string, query: Readonly<Record<string, string | number | boolean | undefined>>, callback: (type: string, object: unknown) => void, done: (cause: unknown) => void) {
        this.path = path
        this.query = query
        this.#callback = callback
        this.#done = done
        // The client ends a stream it aborts through `done` with the AbortError, as node-fetch reports it.
        this.controller.signal.addEventListener("abort", () => {
            this.end(Object.assign(new Error("The operation was aborted."), { name: "AbortError", type: "aborted" }))
        })
    }

    get aborted(): boolean {
        return this.controller.signal.aborted
    }

    send(type: string, object: unknown): void {
        if (!this.ended) this.#callback(type, object)
    }

    end(cause: unknown = null): void {
        if (this.ended) return
        this.ended = true
        this.#done(cause)
    }
}

/** The `Error` the client's `Watch` hands to `done` when the API answers a stream with a status other than 200. */
export const watchRefusal = (statusCode: number): Error => Object.assign(new Error(`HTTP ${String(statusCode)}`), { statusCode })

/** An `ApiException` as the client throws it for an HTTP status, with a Status body. */
export const apiFailure = (code: number, message = "refused", reason = "Forbidden"): ApiException<string> =>
    new ApiException<string>(code, `HTTP-Code: ${String(code)}`, JSON.stringify({ kind: "Status", status: "Failure", message, reason, code }), {})

/**
 * The API clients replaced at the provider boundary: every call is recorded, answers come from the fields, `failWith` rejects the next
 * calls with that value, and `hang` never answers. A watch is refused (as a cluster that cannot be reached) until a spec sets
 * `watchRefusedWith` to null; then each `watch` opens a `FakeStream`, or answers `watchStatus` through `done` as the client does.
 */
export class FakeApis implements KubernetesApis {
    readonly calls: RecordedCall[] = []
    /** The Jobs `readNamespacedJob` answers, in order; the last one repeats. */
    jobReads: V1Job[] = []
    jobList: V1JobList = { items: [] }
    /** The pages `listNamespacedJob` answers first, in order, before `jobList`. */
    jobPages: V1JobList[] = []
    /** The lists' failures, in order, before any answer: one per call. */
    listFailures: Error[] = []
    readonly streams: FakeStream[] = []
    watchRefusedWith: Error | null = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:6443"), { code: "ECONNREFUSED" })
    /** A status the API answers the next stream with (through `done`, before the call resolves). */
    watchStatus: number | null = null
    watchHang = false
    /** Opens the stream a `watchHang` call held back. */
    openLate: () => void = () => undefined
    pods: V1Pod[] = []
    podLog = ""
    failWith: Error | null = null
    hang = false

    readonly batch: JobsApi = {
        createNamespacedJob: (param, options) => this.#answer("createNamespacedJob", param, options, (): V1Job => param.body),
        readNamespacedJob: (param, options) =>
            this.#answer("readNamespacedJob", param, options, (): V1Job => (this.jobReads.length > 1 ? this.jobReads.shift() : this.jobReads[0]) ?? {}),
        listNamespacedJob: (param, options) => {
            const failure = this.listFailures.shift()
            if (failure !== undefined) {
                this.calls.push({ method: "listNamespacedJob", param, options })
                return Promise.reject(failure)
            }
            return this.#answer("listNamespacedJob", param, options, (): V1JobList => this.jobPages.shift() ?? this.jobList)
        },
        deleteNamespacedJob: (param, options) => this.#answer("deleteNamespacedJob", param, options, () => ({ kind: "Status", status: "Success" })),
    }

    readonly core: CoreApi = {
        listNamespacedPod: (param, options) => this.#answer("listNamespacedPod", param, options, (): V1PodList => ({ items: this.pods })),
        readNamespacedPodLog: (param, options) => this.#answer("readNamespacedPodLog", param, options, () => this.podLog),
        patchNamespacedSecret: (param, options) => this.#answer("patchNamespacedSecret", param, options, () => ({ metadata: { name: param.name } })),
    }

    /** The workloads a read answers, in order; the last one repeats. */
    workloadReads: WorkloadObject[] = []

    readonly apps: AppsApi = {
        readNamespacedDeployment: (param, options) => this.#answer("readNamespacedDeployment", param, options, () => this.#workload()),
        readNamespacedStatefulSet: (param, options) => this.#answer("readNamespacedStatefulSet", param, options, () => this.#workload()),
        readNamespacedDaemonSet: (param, options) => this.#answer("readNamespacedDaemonSet", param, options, () => this.#workload()),
        patchNamespacedDaemonSet: (param, options) => this.#answer("patchNamespacedDaemonSet", param, options, () => ({ metadata: { name: param.name } }) as never),
        patchNamespacedDeploymentScale: (param, options) => this.#answer("patchNamespacedDeploymentScale", param, options, () => ({ metadata: { name: param.name } })),
        patchNamespacedStatefulSetScale: (param, options) => this.#answer("patchNamespacedStatefulSetScale", param, options, () => ({ metadata: { name: param.name } })),
        patchNamespacedDeployment: (param, options) => this.#answer("patchNamespacedDeployment", param, options, () => ({ metadata: { name: param.name } })),
        patchNamespacedStatefulSet: (param, options) => this.#answer("patchNamespacedStatefulSet", param, options, () => ({ metadata: { name: param.name } })),
    }

    readonly watch: WatchApi = {
        watch: (path, queryParams, callback, done) => {
            this.calls.push({ method: "watch", param: { path, queryParams }, options: undefined })
            if (this.watchHang) {
                return new Promise<AbortController>((resolve) => {
                    this.openLate = () => {
                        const stream = new FakeStream(path, { ...queryParams }, callback, done)
                        this.streams.push(stream)
                        resolve(stream.controller)
                    }
                })
            }
            if (this.watchRefusedWith !== null) return Promise.reject(this.watchRefusedWith)
            const stream = new FakeStream(path, { ...queryParams }, callback, done)
            this.streams.push(stream)
            if (this.watchStatus !== null) {
                const status = this.watchStatus
                this.watchStatus = null
                stream.end(watchRefusal(status))
            }
            return Promise.resolve(stream.controller)
        },
    }

    /** What `objects.read` answers; null is a 404. */
    object: Record<string, unknown> | null = null
    /** What `objects.list` answers, page by page. */
    objectPages: { items: Record<string, unknown>[]; next?: string }[] = []

    readonly objects: ObjectsApi = {
        read: ((header: unknown) => {
            this.calls.push({ method: "objects.read", param: header, options: undefined })
            if (this.failWith !== null) return Promise.reject(this.failWith)
            return this.object === null ? Promise.reject(apiFailure(404, "not found", "NotFound")) : Promise.resolve(this.object)
        }) as ObjectsApi["read"],
        list: ((...args: unknown[]) =>
            this.#answer("objects.list", args, undefined, () => {
                const page = this.objectPages.shift() ?? { items: [] }
                return { items: page.items, metadata: { _continue: page.next ?? "" } }
            })) as ObjectsApi["list"],
        replace: ((body: unknown) => this.#answer("objects.replace", body, undefined, () => body)) as ObjectsApi["replace"],
        create: ((body: unknown) => this.#answer("objects.create", body, undefined, () => body)) as ObjectsApi["create"],
        patch: ((body: unknown, ...rest: unknown[]) => this.#answer("objects.patch", [body, ...rest], undefined, () => body)) as ObjectsApi["patch"],
        delete: (header: unknown, ...rest: unknown[]) =>
            this.#answer("objects.delete", [header, ...rest], undefined, () => {
                this.object = null
                return { kind: "Status" }
            }),
    }

    /** What the next exec does with its streams; the default ends with success and no output. */
    execScript: (io: FakeExecIo) => void = (io) => {
        io.end({ status: "Success" })
    }
    execSocket: FakeSocket | null = null

    readonly exec: ExecApi = {
        exec: (namespace: string, pod: string, container: string, command: string[], stdout: Writable, stderr: Writable, stdin: Readable | null, _tty: boolean, status: (value: V1Status) => void) => {
            this.calls.push({ method: "exec", param: { namespace, pod, container, command }, options: undefined })
            if (this.failWith !== null) return Promise.reject(this.failWith)
            const socket = new FakeSocket()
            this.execSocket = socket
            setImmediate(() => {
                this.execScript({ stdout, stderr, stdin, socket, end: status })
            })
            return Promise.resolve(socket)
        },
    }

    /** The followed log: its chunks, and the failure that ends it instead of a clean end. */
    logChunks: string[] = []
    logFailure: Error | null = null
    readonly logQueries: LogQuery[] = []

    readonly log: LogApi = {
        open: (query) => {
            this.logQueries.push(query)
            const failure = this.logFailure
            const chunks = [...this.logChunks]
            return Promise.resolve(
                Readable.from(
                    (async function* () {
                        await Promise.resolve()
                        yield* chunks
                        if (failure !== null) throw failure
                    })(),
                    { objectMode: false },
                ),
            )
        },
    }

    #workload(): never {
        return ((this.workloadReads.length > 1 ? this.workloadReads.shift() : this.workloadReads[0]) ?? {}) as never
    }

    /** The newest stream; fails the spec when none was opened. */
    stream(): FakeStream {
        const stream = this.streams.at(-1)
        if (stream === undefined) throw new Error("no watch stream was opened")
        return stream
    }

    /** The calls of one method. */
    callsOf(method: string): RecordedCall[] {
        return this.calls.filter((call) => call.method === method)
    }

    #answer<T>(method: string, param: unknown, options: ConfigurationOptions | undefined, value: () => T): Promise<T> {
        this.calls.push({ method, param, options })
        if (this.hang) return new Promise<T>(() => undefined)
        if (this.failWith !== null) return Promise.reject(this.failWith)
        return Promise.resolve(value())
    }
}

/** The socket of a fake exec. */
export class FakeSocket {
    bufferedAmount = 0
    closed = false
    readonly #listeners = new Map<string, () => void>()

    on(event: "close" | "error", listener: () => void): void {
        this.#listeners.set(event, listener)
    }

    close(): void {
        this.closed = true
    }

    /** The connection drops. */
    drop(): void {
        this.#listeners.get("close")?.()
    }
}

/** The streams and the status callback a fake exec hands its script. */
export interface FakeExecIo {
    readonly stdout: Writable
    readonly stderr: Writable
    readonly stdin: Readable | null
    readonly socket: FakeSocket
    readonly end: (status: V1Status) => void
}

/** The settings of a spec: namespace `jobs`, a short request timeout, the fake clock and timer, and a random source fixed at 0.5. */
export const testSettings = (clock: KubernetesClock = new FakeClock(), requestTimeoutMs = 1_000, timer: KubernetesTimer = new FakeTimer(), random: () => number = () => 0.5): KubernetesSettings => ({
    namespace: "jobs",
    requestTimeoutMs,
    pollIntervalMs: 2_000,
    clock,
    timer,
    random,
})

/** The Content-Type the request options of a call set, by running their middleware on a request. */
export const contentTypeOf = async (options: ConfigurationOptions | undefined): Promise<string | undefined> => {
    const request = new RequestContext("https://api.test/apis", HttpMethod.PATCH)
    request.setHeaderParam("Content-Type", "application/json-patch+json")
    for (const middleware of options?.middleware ?? []) await middleware.pre(request).toPromise()
    return request.getHeaders()["Content-Type"]
}
