import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { Writable } from "node:stream"
import { inspect } from "node:util"
import type { KubernetesCluster } from "./clusters.ts"
import type { KubernetesError } from "./errors.ts"
import { startFakeApi } from "./fake-api-server.spec.ts"
import type { FakeApi, FakeApiRoutes, WireSocket } from "./fake-api-server.spec.ts"
import type { JobWatchEvent, KubernetesJobWatch } from "./job-spec.ts"

/** Opens a cluster of the namespace `demo` on a fake API server. */
export type OpenCluster = (api: FakeApi) => Promise<KubernetesCluster>

/** The certificate a case serves over TLS. */
interface Tls {
    readonly key: string
    readonly cert: string
}

/** One proof over real sockets. */
interface WireCase {
    readonly name: string
    run(open: OpenCluster, tls?: Tls): Promise<void>
}

/** A promise and the call that settles it. */
interface Signal<T> {
    readonly promise: Promise<T>
    readonly resolve: (value: T) => void
}

const signal = <T = undefined>(): Signal<T> => {
    let resolve: (value: T) => void = () => undefined
    const promise = new Promise<T>((done) => {
        resolve = done
    })
    return { promise, resolve }
}

/** Turns the event loop until a state the API offers no event for holds; gives up before the test's own timeout. */
const until = async (holds: () => boolean): Promise<void> => {
    const deadline = Date.now() + 8_000
    while (!holds()) {
        if (Date.now() > deadline) throw new Error("the awaited state never came")
        await new Promise<void>((resolve) => {
            setImmediate(resolve)
        })
    }
}

/** The longest a case may take, short of the test's own timeout, so that its cluster and server are closed after a failure too. */
const CASE_DEADLINE_MS = 8_000

/** The case's own work, or a failure once it has taken too long. */
const withinDeadline = async (work: Promise<void>): Promise<void> => {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`the case did not end within ${String(CASE_DEADLINE_MS)} ms`))
        }, CASE_DEADLINE_MS)
    })
    try {
        await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

/** Starts a server, opens a cluster on it, and closes both after the case, whether it passed or not. */
const onCluster = async (routes: FakeApiRoutes, open: OpenCluster, tls: Tls | undefined, body: (cluster: KubernetesCluster, api: FakeApi) => Promise<void>): Promise<void> => {
    const api = await startFakeApi(routes, tls)
    try {
        const cluster = await open(api)
        try {
            await withinDeadline(body(cluster, api))
        } finally {
            await cluster.close()
        }
    } finally {
        await api.close()
    }
}

const json = (response: ServerResponse, status: number, body: unknown): void => {
    response.writeHead(status, { "content-type": "application/json" })
    response.end(JSON.stringify(body))
}

const refusal = (response: ServerResponse, code: number, reason: string): void => {
    json(response, code, { kind: "Status", apiVersion: "v1", status: "Failure", message: "refused", reason, code })
}

/** Starts a stream that stays open until the case ends it. */
const streaming = (response: ServerResponse, type: string): void => {
    response.writeHead(200, { "content-type": type })
    response.flushHeaders()
}

const event = (type: string, object: unknown): string => `${JSON.stringify({ type, object })}\n`

const jobList = (resourceVersion: string, items: unknown[]): unknown => ({ kind: "JobList", apiVersion: "batch/v1", metadata: { resourceVersion }, items })

const jobA = (resourceVersion: string, status: unknown): unknown => ({
    kind: "Job",
    apiVersion: "batch/v1",
    metadata: { name: "job-a", uid: "uid-a", namespace: "demo", resourceVersion, labels: { "app.kubernetes.io/managed-by": "starci-kubernetes" } },
    status,
})

const running = { active: 1, ready: 1 }
const complete = { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] }

const isWatch = (url: URL): boolean => url.searchParams.get("watch") === "true"

const codesOf = (errors: readonly KubernetesError[]): string[] => errors.map((error) => error.code)

const backoff = { initialMs: 1, maxMs: 5 }

/** The rejection of a call: its code, its status and the error itself. */
const failureOf = async (call: Promise<unknown>): Promise<{ readonly code: unknown; readonly status: unknown; readonly error: unknown }> => {
    try {
        await call
    } catch (error) {
        const { code, status } = error as { readonly code?: unknown; readonly status?: unknown }
        return { code, status, error }
    }
    throw new Error("the call did not reject")
}

const watchResumes: WireCase = {
    name: "a watch resumes where the stream ended, and lists again after 410",
    async run(open, tls) {
        const versions: (string | null)[] = []
        let lists = 0
        const fourth = signal()
        const routes: FakeApiRoutes = {
            request(url, response) {
                if (!isWatch(url)) {
                    lists += 1
                    json(response, 200, lists === 1 ? jobList("10", [jobA("10", running)]) : jobList("20", []))
                    return
                }
                versions.push(url.searchParams.get("resourceVersion"))
                streaming(response, "application/json")
                if (versions.length === 1) response.end(event("MODIFIED", jobA("11", complete)))
                if (versions.length === 2) {
                    assert.equal(versions[1], "11")
                    response.write(event("BOOKMARK", { kind: "Job", apiVersion: "batch/v1", metadata: { resourceVersion: "12" } }), () => {
                        response.socket?.destroy()
                    })
                }
                if (versions.length === 3) response.write(event("ERROR", { kind: "Status", apiVersion: "v1", status: "Failure", reason: "Expired", code: 410 }))
                if (versions.length === 4) fourth.resolve(undefined)
            },
        }
        await onCluster(routes, open, tls, async (cluster, api) => {
            const events: JobWatchEvent[] = []
            const errors: KubernetesError[] = []
            let watch: KubernetesJobWatch | null = null
            try {
                watch = await cluster.jobs.watch({ backoff, onError: (error) => errors.push(error) }, (heard) => {
                    events.push(heard)
                })
                await fourth.promise
                const watching = watch
                await until(() => watching.state().connected && events.length >= 3)
                assert.deepEqual(versions, ["10", "11", "12", "20"])
                assert.deepEqual(
                    events.map((heard) => [heard.type, heard.job.name]),
                    [
                        ["added", "job-a"],
                        ["finished", "job-a"],
                        ["removed", "job-a"],
                    ],
                )
                assert.equal(lists, 2)
                assert.deepEqual(codesOf(errors), ["KUBERNETES_UNAVAILABLE"])
                assert.equal(watching.state().connected, true)
                assert.equal(watching.state().reconnects, 3)
                assert.equal(api.seen.length, 6)
                for (const seen of api.seen) assert.equal(seen.authorization, "Bearer fake-token")
            } finally {
                await watch?.stop()
            }
        })
    },
}

const watchRefused: WireCase = {
    name: "a refused watch is told and tried again",
    async run(open, tls) {
        let streams = 0
        const second = signal()
        const routes: FakeApiRoutes = {
            request(url, response) {
                if (!isWatch(url)) {
                    json(response, 200, jobList("10", []))
                    return
                }
                streams += 1
                if (streams === 1) {
                    refusal(response, 403, "Forbidden")
                    return
                }
                streaming(response, "application/json")
                second.resolve(undefined)
            },
        }
        await onCluster(routes, open, tls, async (cluster) => {
            const errors: KubernetesError[] = []
            let watch: KubernetesJobWatch | null = null
            try {
                watch = await cluster.jobs.watch({ backoff, onError: (error) => errors.push(error) }, () => undefined)
                await second.promise
                const watching = watch
                await until(() => watching.state().connected)
                assert.deepEqual(codesOf(errors), ["KUBERNETES_FORBIDDEN"])
                assert.equal(errors[0]?.status, 403)
            } finally {
                await watch?.stop()
            }
        })
    },
}

const watchStops: WireCase = {
    name: "stop ends the stream",
    async run(open, tls) {
        const opened = signal()
        const closed = signal()
        const routes: FakeApiRoutes = {
            request(url, response) {
                if (!isWatch(url)) {
                    json(response, 200, jobList("10", []))
                    return
                }
                response.on("close", () => {
                    closed.resolve(undefined)
                })
                streaming(response, "application/json")
                opened.resolve(undefined)
            },
        }
        await onCluster(routes, open, tls, async (cluster, api) => {
            let watch: KubernetesJobWatch | null = null
            try {
                watch = await cluster.jobs.watch({ backoff }, () => undefined)
                await opened.promise
                const watching = watch
                await until(() => watching.state().connected)
                await watch.stop()
                await closed.promise
                // A round trip of its own: a retry the watch still held would have reached the server by now.
                await cluster.jobs.list()
                assert.equal(api.seen.length, 3)
                assert.equal(api.seen.filter((seen) => isWatch(seen.url)).length, 1)
            } finally {
                await watch?.stop()
            }
        })
    },
}

/** The bytes a frame of the exec protocol carries after its channel. */
const frame = (channel: number, text: string): Buffer => Buffer.concat([Buffer.from([channel]), Buffer.from(text)])

/** An upgrade route that hands each accepted socket to `use`. */
const upgrading = (use: (socket: WireSocket) => void): FakeApiRoutes => ({
    request(_url, response) {
        refusal(response, 404, "NotFound")
    },
    upgrade: () => use,
})

const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex")

const execCarries: WireCase = {
    name: "exec carries arguments, stdin and both outputs",
    async run(open, tls) {
        const stdin = Buffer.alloc(200_000)
        for (let index = 0; index < stdin.byteLength; index += 1) stdin[index] = index % 251
        const chunks: Buffer[] = []
        let protocol = ""
        const routes = upgrading((socket) => {
            protocol = socket.protocol
            socket.on("message", (data) => {
                if (data[0] === 0) chunks.push(data.subarray(1))
                if (data[0] === 255 && data[1] === 0) {
                    socket.send(frame(1, "out"))
                    socket.send(frame(2, "err"))
                    socket.send(frame(3, JSON.stringify({ status: "Success" })))
                }
            })
        })
        await onCluster(routes, open, tls, async (cluster, api) => {
            const result = await cluster.pods.exec("app-0", ["cat", "a b", "c&d"], { container: "app", stdin })
            const query = api.seen[0]?.url.searchParams
            assert.ok(query)
            assert.equal(protocol, "v5.channel.k8s.io")
            assert.deepEqual(query.getAll("command"), ["cat", "a b", "c&d"])
            assert.equal(query.get("container"), "app")
            assert.equal(query.get("stdin"), "true")
            assert.equal(query.get("tty"), "false")
            assert.equal(sha256(Buffer.concat(chunks)), sha256(stdin))
            assert.deepEqual(result, { exitCode: 0, stdout: "out", stderr: "err" })
        })
    },
}

const execNonZero: WireCase = {
    name: "exec answers a non-zero exit",
    async run(open, tls) {
        const routes = upgrading((socket) => {
            socket.send(frame(3, JSON.stringify({ status: "Failure", reason: "NonZeroExitCode", details: { causes: [{ reason: "ExitCode", message: "3" }] } })))
        })
        await onCluster(routes, open, tls, async (cluster) => {
            const result = await cluster.pods.exec("app-0", ["false"], { container: "app" })
            assert.equal(result.exitCode, 3)
        })
    },
}

const execRefused: WireCase = {
    name: "a refused exec tells the status and no argument",
    async run(open, tls) {
        const routes: FakeApiRoutes = {
            request(_url, response) {
                refusal(response, 404, "NotFound")
            },
            upgrade: () => 403,
        }
        await onCluster(routes, open, tls, async (cluster) => {
            const failure = await failureOf(cluster.pods.exec("app-0", ["run", "private-argument"], { container: "app" }))
            assert.equal(failure.code, "KUBERNETES_FORBIDDEN")
            assert.equal(failure.status, 403)
            assert.equal(inspect(failure.error, { depth: 10 }).includes("private-argument"), false)
        })
    },
}

const execLost: WireCase = {
    name: "a lost exec is unavailable",
    async run(open, tls) {
        const heard = signal()
        const accepted = signal<WireSocket>()
        const routes = upgrading((socket) => {
            accepted.resolve(socket)
            socket.send(frame(1, "part"))
        })
        await onCluster(routes, open, tls, async (cluster) => {
            const stdout = new Writable({
                write(_chunk, _encoding, done) {
                    heard.resolve(undefined)
                    done()
                },
            })
            const failed = failureOf(cluster.pods.exec("app-0", ["wait"], { container: "app", stdout }))
            await heard.promise
            const socket = await accepted.promise
            socket.terminate()
            assert.equal((await failed).code, "KUBERNETES_UNAVAILABLE")
        })
    },
}

const execAborted: WireCase = {
    name: "an aborted exec closes its socket",
    async run(open, tls) {
        const heard = signal()
        const closed = signal()
        const routes = upgrading((socket) => {
            socket.on("close", () => {
                closed.resolve(undefined)
            })
            socket.send(frame(1, "part"))
        })
        await onCluster(routes, open, tls, async (cluster) => {
            const abort = new AbortController()
            const stdout = new Writable({
                write(_chunk, _encoding, done) {
                    heard.resolve(undefined)
                    done()
                },
            })
            const failed = failureOf(cluster.pods.exec("app-0", ["wait"], { container: "app", stdout, signal: abort.signal }))
            await heard.promise
            abort.abort()
            assert.equal((await failed).code, "KUBERNETES_TIMEOUT")
            await closed.promise
        })
    },
}

/** A log route that hands the open response and its request to `use`. */
const logging = (use: (response: ServerResponse, request: IncomingMessage) => void): FakeApiRoutes => ({
    request(_url, response, request) {
        streaming(response, "text/plain")
        use(response, request)
    },
})

const followYields: WireCase = {
    name: "a followed log yields lines across chunks",
    async run(open, tls) {
        const opened = signal<ServerResponse>()
        const routes = logging((response) => {
            response.write("one\ntw")
            opened.resolve(response)
        })
        await onCluster(routes, open, tls, async (cluster, api) => {
            const lines: string[] = []
            let rest: ServerResponse | null = null
            for await (const line of cluster.pods.follow("app-0", { container: "app", tailLines: 5 })) {
                lines.push(line)
                if (rest === null) {
                    // The second chunk goes out only once the first has been read, so the two cannot arrive as one.
                    rest = await opened.promise
                    rest.end("o\nthree")
                }
            }
            const query = api.seen[0]?.url.searchParams
            assert.ok(query)
            assert.deepEqual(lines, ["one", "two", "three"])
            assert.equal(query.get("follow"), "true")
            assert.equal(query.get("container"), "app")
            assert.equal(query.get("tailLines"), "5")
        })
    },
}

const followAborted: WireCase = {
    name: "an aborted log ends quietly",
    async run(open, tls) {
        const closed = signal()
        const routes = logging((response) => {
            response.on("close", () => {
                closed.resolve(undefined)
            })
            response.write("one\n")
        })
        await onCluster(routes, open, tls, async (cluster) => {
            const abort = new AbortController()
            const lines: string[] = []
            for await (const line of cluster.pods.follow("app-0", { signal: abort.signal })) {
                lines.push(line)
                abort.abort()
            }
            assert.deepEqual(lines, ["one"])
            await closed.promise
        })
    },
}

const followLost: WireCase = {
    name: "a lost log is unavailable",
    async run(open, tls) {
        const opened = signal<ServerResponse>()
        const routes = logging((response) => {
            response.write("one\n")
            opened.resolve(response)
        })
        await onCluster(routes, open, tls, async (cluster) => {
            const lines: string[] = []
            const read = async (): Promise<void> => {
                for await (const line of cluster.pods.follow("app-0")) {
                    lines.push(line)
                    const response = await opened.promise
                    response.socket?.destroy()
                }
            }
            assert.equal((await failureOf(read())).code, "KUBERNETES_UNAVAILABLE")
            assert.deepEqual(lines, ["one"])
        })
    },
}

const followMissing: WireCase = {
    name: "a missing log says so",
    async run(open, tls) {
        const routes: FakeApiRoutes = {
            request(_url, response) {
                refusal(response, 404, "NotFound")
            },
        }
        await onCluster(routes, open, tls, async (cluster) => {
            const read = async (): Promise<void> => {
                for await (const line of cluster.pods.follow("app-0")) assert.fail(`no line was expected, got ${line}`)
            }
            const failure = await failureOf(read())
            assert.equal(failure.code, "KUBERNETES_NOT_FOUND")
            assert.equal(failure.status, 404)
        })
    },
}

const plainRefused: WireCase = {
    name: "a plain-http address is refused",
    async run(open) {
        const api = await startFakeApi({
            request(_url, response) {
                json(response, 200, jobList("10", []))
            },
        })
        try {
            // A kubeconfig text is refused when it is opened; a kubeconfig file at the first call, which the client refuses.
            const listed = async (): Promise<void> => {
                const cluster = await open(api)
                try {
                    await withinDeadline(cluster.jobs.list().then(() => undefined))
                } finally {
                    await cluster.close()
                }
            }
            const failure = await failureOf(listed())
            assert.ok(failure.code === "KUBERNETES_UNKNOWN" || failure.code === "KUBERNETES_CONFIG_INVALID", `refused with ${String(failure.code)}`)
            assert.equal(api.seen.length, 0)
        } finally {
            await api.close()
        }
    },
}

/** Watch, exec and followed logs, each against a server of its own. */
export const wireCases: readonly WireCase[] = [
    watchResumes,
    watchRefused,
    watchStops,
    execCarries,
    execNonZero,
    execRefused,
    execLost,
    execAborted,
    followYields,
    followAborted,
    followLost,
    followMissing,
    plainRefused,
]
