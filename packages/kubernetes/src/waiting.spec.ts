/** What waiting and following must survive: a silent watch, a restarting API server, a pod that never starts, a Job on its way out. */
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import type { Server } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { inspect } from "node:util"
import { describe, it } from "node:test"
import type { V1Job, V1Pod } from "@kubernetes/client-node"
import { apisVia } from "./client.ts"
import { KubernetesClusters } from "./clusters.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError, mapApiFailure } from "./errors.ts"
import { FakeApis, FakeClock, FakeTimer, apiFailure, settle, testSettings } from "./fake-apis.spec.ts"
import { jobManifest } from "./job-manifest.ts"
import { KubernetesJobs } from "./jobs.ts"
import { MAX_LOG_LINE_LENGTH } from "./log-lines.ts"
import { KubernetesPods } from "./pods.ts"
import { rulesFor } from "./rbac/index.ts"
import { KubernetesWorkloads } from "./workloads.ts"

const image = `ghcr.io/starci/worker@sha256:${"b".repeat(64)}`
const running: V1Job = { metadata: { name: "a", resourceVersion: "41" }, status: { active: 1 } }
const done: V1Job = { metadata: { name: "a" }, status: { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] } }
const FAILED = { failed: 1, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded", message: "the pod failed" }] }
const lost = (): Error => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })

const pod = (phase: string, state: object): V1Pod => ({
    metadata: { name: "a-1" },
    spec: { containers: [{ name: "job" }] },
    status: { phase, containerStatuses: [{ name: "job", image: "", imageID: "", ready: false, restartCount: 0, state }] },
})

const refused = (code: string) => (error: unknown) => error instanceof KubernetesError && error.code === code

const detailOf = async (work: Promise<unknown>): Promise<string> => {
    try {
        await work
    } catch (error) {
        assert.ok(error instanceof KubernetesError)
        return error.detail
    }
    return assert.fail("it did not reject")
}

const standing = (args: string[], uid: string, more: Partial<V1Job> = {}): V1Job => {
    const job: V1Job = jobManifest({ name: "a", image, args }, "a", "jobs")
    Object.assign(job.metadata ?? {}, more.metadata, { uid })
    if (more.status !== undefined) job.status = more.status
    return job
}

describe("jobs.wait", () => {
    it("drops a watch that says nothing and reads again, long before the deadline", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobReads = [running, done]
        const timer = new FakeTimer()
        const ending = new KubernetesJobs(apis, testSettings(new FakeClock(), 1_000, timer)).wait("a", { timeoutMs: 1_800_000 })
        await settle()
        assert.ok(timer.fire() < 1_800_000)
        assert.equal((await ending).phase, "succeeded")
        assert.equal(apis.stream().aborted, true)
    })

    it("reads once more before it says the time is up", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobReads = [running, done]
        const timer = new FakeTimer()
        const ending = new KubernetesJobs(apis, testSettings(new FakeClock(), 1_000, timer)).wait("a", { timeoutMs: 5_000 })
        await settle()
        timer.fire()
        assert.equal((await ending).phase, "succeeded")
    })

    it("rides out an API server that answers 429 while it starts again", async () => {
        const apis = new FakeApis()
        let reads = 0
        apis.batch.readNamespacedJob = () => {
            reads += 1
            return reads === 2 ? Promise.reject(apiFailure(429, "storage is (re)initializing", "TooManyRequests")) : Promise.resolve(reads > 2 ? done : running)
        }
        assert.equal((await new KubernetesJobs(apis, testSettings()).wait("a", { timeoutMs: 60_000 })).phase, "succeeded")
    })
})

describe("jobs.run beside a Job on its way out", () => {
    it("waits for it to be gone, whatever its spec", async () => {
        const apis = new FakeApis()
        const old = standing(["x"], "u1", { metadata: { deletionTimestamp: new Date() } })
        let reads = 0
        apis.batch.createNamespacedJob = ({ body }) => (reads < 1 ? Promise.reject(apiFailure(409, "exists", "AlreadyExists")) : Promise.resolve(body))
        apis.batch.readNamespacedJob = () => {
            reads += 1
            return Promise.resolve(old)
        }
        assert.equal((await new KubernetesJobs(apis, testSettings()).run({ name: "a", image, args: ["y"] })).created, true)
    })

    /** A name that is taken, with what stands under it; a delete is recorded and changes what stands only when `after` says so. */
    const taken = (first: V1Job, after: V1Job | null) => {
        const apis = new FakeApis()
        let stands = first
        const policies: unknown[] = []
        apis.batch.createNamespacedJob = () => Promise.reject(apiFailure(409, "exists", "AlreadyExists"))
        apis.batch.readNamespacedJob = () => Promise.resolve(structuredClone(stands))
        apis.batch.deleteNamespacedJob = ({ body }) => {
            policies.push(body?.propagationPolicy)
            if (after === null) Object.assign(stands.metadata ?? {}, { deletionTimestamp: new Date() })
            else stands = after
            return Promise.resolve({ kind: "Status" })
        }
        return { jobs: new KubernetesJobs(apis, testSettings(new FakeClock())), policies }
    }

    it("removes a failed Job with its pods before it goes on, and gives up at the replace deadline", async () => {
        const { jobs, policies } = taken(standing(["x"], "u1", { status: FAILED }), null)
        await assert.rejects(jobs.run({ name: "a", image, args: ["x"] }, { whenFailed: "replace", replaceTimeoutMs: 10_000 }), refused(KUBERNETES_ERROR_CODES.WaitTimeout))
        assert.deepEqual(policies, ["Foreground"])
    })

    it("does not remove a second failed Job, which is another run's", async () => {
        const { jobs, policies } = taken(standing(["x"], "u1", { status: FAILED }), standing(["x"], "u2", { status: FAILED }))
        await assert.rejects(jobs.run({ name: "a", image, args: ["x"] }, { whenFailed: "replace", replaceTimeoutMs: 10_000 }), refused(KUBERNETES_ERROR_CODES.JobFailed))
        assert.equal(policies.length, 1)
    })
})

describe("waiting for a pod", () => {
    it("says why the API was not reached", async () => {
        const apis = new FakeApis()
        apis.failWith = lost()
        const detail = await detailOf(new KubernetesJobs(apis, testSettings(new FakeClock())).waitRunning("a", { timeoutMs: 10_000 }))
        assert.match(detail, /ECONNREFUSED/u)
    })

    it("says why the container waits, or why no node takes the pod", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings(new FakeClock()))
        apis.pods = [pod("Pending", { waiting: { reason: "ImagePullBackOff", message: "Back-off pulling image" } })]
        assert.match(await detailOf(jobs.waitRunning("a", { timeoutMs: 10_000 })), /ImagePullBackOff: Back-off pulling image/u)
        apis.pods = [{ metadata: { name: "a-1" }, status: { phase: "Pending", conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable", message: "0/1 nodes are available" }] } }]
        assert.match(await detailOf(jobs.waitRunning("a", { timeoutMs: 10_000 })), /Unschedulable: 0\/1 nodes are available/u)
    })

    it("rides out a lost link", async () => {
        const apis = new FakeApis()
        let lists = 0
        apis.core.listNamespacedPod = () => {
            lists += 1
            return lists === 1 ? Promise.reject(lost()) : Promise.resolve({ items: [pod("Running", { running: {} })] })
        }
        assert.equal((await new KubernetesJobs(apis, testSettings(new FakeClock())).waitRunning("a", { timeoutMs: 10_000 })).running, true)
    })

    it("lets waitReady ride out a lost link once it has read the workload", async () => {
        const apis = new FakeApis()
        let reads = 0
        apis.apps.readNamespacedDeployment = () => {
            reads += 1
            if (reads === 2) return Promise.reject(lost())
            const ready = reads > 2 ? 1 : 0
            return Promise.resolve({ spec: { replicas: 1 }, status: { replicas: 1, readyReplicas: ready, updatedReplicas: 1, availableReplicas: ready } } as never)
        }
        assert.equal((await new KubernetesWorkloads(apis, testSettings(new FakeClock())).waitReady("deployment", "web", { timeoutMs: 60_000 })).ready, 1)
    })
})

describe("jobs.follow", () => {
    const collect = async (lines: AsyncIterable<string>): Promise<string[]> => {
        const read: string[] = []
        for await (const line of lines) read.push(line)
        return read
    }

    it("gives the lines of the started pod", async () => {
        const apis = new FakeApis()
        apis.pods = [pod("Running", { running: {} })]
        apis.logChunks = ["one\ntw", "o\n"]
        assert.deepEqual(await collect(new KubernetesJobs(apis, testSettings(new FakeClock())).follow("a")), ["one", "two"])
        assert.equal(apis.logQueries[0]?.pod, "a-1")
    })

    it("gives up when no pod starts", async () => {
        const jobs = new KubernetesJobs(new FakeApis(), testSettings(new FakeClock()))
        await assert.rejects(collect(jobs.follow("a", { waitForPodMs: 10_000 })), refused(KUBERNETES_ERROR_CODES.WaitTimeout))
    })

    it("returns quietly when the caller has stopped listening, before or during the log", async () => {
        const apis = new FakeApis()
        apis.pods = [pod("Running", { running: {} })]
        apis.logChunks = ["one\n"]
        apis.logFailure = lost()
        const jobs = new KubernetesJobs(apis, testSettings(new FakeClock()))
        const stop = new AbortController()
        const read: string[] = []
        for await (const line of jobs.follow("a", { signal: stop.signal })) {
            read.push(line)
            stop.abort()
        }
        assert.deepEqual(read, ["one"])
        assert.deepEqual(await collect(jobs.follow("a", { signal: stop.signal })), [])
    })
})

describe("pods.exec with a broken stdin or a refused socket", () => {
    it("fails at once with its own error when stdin breaks", async () => {
        const apis = new FakeApis()
        apis.execScript = () => undefined
        const stdin = new Readable({ read: () => undefined })
        const work = new KubernetesPods(apis, testSettings()).exec("db", ["restore"], { container: "db", stdin })
        await settle()
        stdin.destroy(new Error("disk read failed"))
        await assert.rejects(work, refused(KUBERNETES_ERROR_CODES.StdinFailed))
        assert.equal(apis.execSocket?.closed, true)
    })

    it("listens to stdin before it looks the container up", async () => {
        const apis = new FakeApis()
        apis.execScript = () => undefined
        apis.pods = [{ metadata: { name: "db" }, spec: { containers: [{ name: "db" }] } }]
        const stdin = new Readable({ read: () => undefined })
        const list = apis.core.listNamespacedPod
        apis.core.listNamespacedPod = async (...args) => {
            stdin.destroy(new Error("no such file"))
            await settle()
            return list(...args)
        }
        await assert.rejects(new KubernetesPods(apis, testSettings()).exec("db", ["restore"], { stdin }), refused(KUBERNETES_ERROR_CODES.StdinFailed))
    })

    it("refuses a stdin that broke before the call", async () => {
        const apis = new FakeApis()
        apis.execScript = () => undefined
        const stdin = new Readable({ read: () => undefined })
        stdin.on("error", () => undefined)
        stdin.destroy(new Error("disk read failed"))
        await settle()
        await assert.rejects(new KubernetesPods(apis, testSettings()).exec("db", ["restore"], { container: "db", stdin }), refused(KUBERNETES_ERROR_CODES.StdinFailed))
        assert.equal(apis.callsOf("exec").length, 0)
    })

    it("keeps nothing of the socket's event, and reads a refused connection as unavailable", async () => {
        const apis = new FakeApis()
        const event = { type: "error", message: "connect ECONNREFUSED", error: lost(), target: { url: "wss://api/exec?command=s3cr3t" } }
        apis.failWith = event as unknown as Error
        await assert.rejects(new KubernetesPods(apis, testSettings()).exec("db", ["s3cr3t"], { container: "db" }), (error: unknown) => {
            assert.ok(error instanceof KubernetesError)
            assert.equal(error.code, KUBERNETES_ERROR_CODES.Unavailable)
            assert.equal(error.cause, undefined)
            assert.ok(!inspect(error, { depth: 8 }).includes("s3cr3t"))
            return true
        })
    })
})

describe("limits and refusals", () => {
    it("refuses a kubeconfig file that skips TLS verification, through a tunnel as well", async () => {
        const folder = await mkdtemp(join(tmpdir(), "kube-spec-"))
        const path = join(folder, "config")
        await writeFile(path, configText("https://api.internal:6443").replace('"server":', '"insecure-skip-tls-verify":true,"server":'))
        const tunnel = { endpoint: () => Promise.resolve({ host: "127.0.0.1", port: 1 }) }
        await assert.rejects(new KubernetesClusters().open({ kind: "kubeconfig", path, tunnel }), refused(KUBERNETES_ERROR_CODES.ConfigInvalid))
        await rm(folder, { recursive: true, force: true })
    })

    it("hands on a line that never ends in pieces", async () => {
        const apis = new FakeApis()
        apis.logChunks = ["a".repeat(MAX_LOG_LINE_LENGTH + 1), "b\n"]
        const lines: string[] = []
        for await (const line of new KubernetesPods(apis, testSettings()).follow("db")) lines.push(line)
        assert.deepEqual(lines.map((line) => line.length), [MAX_LOG_LINE_LENGTH, 2])
    })

    it("reads the client library's own two timeouts as timeouts", () => {
        for (const code of ["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]) {
            assert.equal(mapApiFailure(Object.assign(new Error("x"), { code }), { operation: "pods.follow", sensitive: false, context: {} }).code, KUBERNETES_ERROR_CODES.Timeout)
        }
    })

    it("grants exec into one pod without the others", () => {
        assert.deepEqual(rulesFor(["pods:exec/db-0"]), [
            { apiGroups: [""], resources: ["pods/exec"], verbs: ["create", "get"], resourceNames: ["db-0"] },
            { apiGroups: [""], resources: ["pods"], verbs: ["list"], resourceNames: ["db-0"] },
        ])
    })
})

/** A kubeconfig of one cluster at `server`, with a token inline. */
const configText = (server: string): string =>
    JSON.stringify({
        apiVersion: "v1",
        kind: "Config",
        clusters: [{ name: "c", cluster: { server } }],
        users: [{ name: "u", user: { token: "t" } }],
        contexts: [{ name: "x", context: { cluster: "c", user: "u", namespace: "jobs" } }],
        "current-context": "x",
    })

describe("an opened cluster", () => {
    it("is refused with its own error when the kubeconfig file is not there", async () => {
        await assert.rejects(new KubernetesClusters().open({ kind: "kubeconfig", path: "/nowhere/kubeconfig" }), refused(KUBERNETES_ERROR_CODES.ConfigInvalid))
    })

    it("stops its watches when it is closed", async () => {
        const cluster = await new KubernetesClusters({ timer: new FakeTimer() }).open({ kind: "kubeconfig-text", text: configText("https://127.0.0.1:1") })
        const watch = await cluster.jobs.watch({}, () => undefined)
        await cluster.close()
        assert.equal(watch.state().stopped, true)
        await assert.rejects(cluster.jobs.status("a"), refused(KUBERNETES_ERROR_CODES.Off))
    })

    it("follows a tunnel that moves", async () => {
        const hits: string[] = []
        const servers: Server[] = []
        // a bare socket: that it was dialled is all the spec needs, so it hangs up before any TLS
        const listen = async (label: string): Promise<number> => {
            const server = createServer((socket) => {
                if (hits.at(-1) !== label) hits.push(label)
                socket.destroy()
            })
            servers.push(server)
            await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
            const address = server.address()
            assert.ok(address !== null && typeof address !== "string")
            return address.port
        }
        const ports = [await listen("first"), await listen("second")]
        let asked = 0
        const tunnel = { endpoint: () => Promise.resolve({ host: "127.0.0.1", port: ports[asked++] ?? 0 }) }
        const cluster = await new KubernetesClusters().open({ kind: "kubeconfig-text", text: configText("https://api.internal:6443"), tunnel })
        await assert.rejects(cluster.jobs.status("a"))
        await assert.rejects(cluster.jobs.status("a"))
        await cluster.close()
        for (const server of servers) server.close()
        assert.deepEqual(hits, ["first", "second"])
    })

    it("answers each call with the clients of that moment", async () => {
        const first = new FakeApis()
        first.jobReads = [done]
        const second = new FakeApis()
        second.jobReads = [running]
        let current = first
        const jobs = new KubernetesJobs(apisVia(() => Promise.resolve(current)), testSettings())
        assert.equal((await jobs.status("a")).phase, "succeeded")
        current = second
        assert.equal((await jobs.status("a")).phase, "running")
    })
})
