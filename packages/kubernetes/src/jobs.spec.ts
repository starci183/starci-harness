import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { BatchV1ApiCreateNamespacedJobRequest, V1Job, V1Pod } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { FakeApis, FakeClock, FakeTimer, apiFailure, settle, testSettings } from "./fake-apis.spec.ts"
import { KubernetesJobs, cutToBytes } from "./jobs.ts"
import type { JobSpec } from "./job-spec.ts"

const spec: JobSpec = { namePrefix: "import", image: `ghcr.io/starci/worker@sha256:${"b".repeat(64)}` }

const rejection = async (action: Promise<unknown>): Promise<KubernetesError> => {
    try {
        await action
    } catch (error) {
        assert.ok(error instanceof KubernetesError, String(error))
        return error
    }
    return assert.fail("the call should have been refused")
}

const running: V1Job = { metadata: { name: "import-abcdefgh" }, status: { active: 1, ready: 1 } }
const done: V1Job = { metadata: { name: "import-abcdefgh" }, status: { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] } }
const failed: V1Job = { metadata: { name: "import-abcdefgh" }, status: { failed: 1, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded", message: "Job has reached the specified backoff limit" }] } }

describe("KubernetesJobs.run", () => {
    it("creates the checked manifest in the module's namespace and answers its name", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings())
        const ref = await jobs.run(spec)
        assert.match(ref.name, /^import-[a-z0-9]{8}$/u)
        assert.equal(ref.namespace, "jobs")
        const [call] = apis.callsOf("createNamespacedJob")
        assert.ok(call)
        const param = call.param as BatchV1ApiCreateNamespacedJobRequest
        assert.equal(param.namespace, "jobs")
        assert.equal(param.body.metadata?.name, ref.name)
        assert.equal(param.body.spec?.template.spec?.securityContext?.runAsNonRoot, true)
    })

    it("sends nothing when the spec breaks a rule", async () => {
        const apis = new FakeApis()
        const error = await rejection(new KubernetesJobs(apis, testSettings()).run({ ...spec, image: "ghcr.io/starci/worker:1" }))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.SpecInvalid)
        assert.equal(apis.calls.length, 0)
    })

    it("maps an API refusal to a coded error with the status, the API's words and the name", async () => {
        const apis = new FakeApis()
        apis.failWith = apiFailure(403, 'jobs.batch is forbidden: User "system:serviceaccount:jobs:api" cannot create resource "jobs"')
        const error = await rejection(new KubernetesJobs(apis, testSettings()).run(spec))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.Forbidden)
        assert.equal(error.kind, "forbidden")
        assert.equal(error.status, 403)
        assert.match(error.detail, /cannot create resource "jobs"/u)
        assert.equal(error.context.operation, "jobs.create")
        assert.equal(error.context.namespace, "jobs")
        assert.match(String(error.context.name), /^import-/u)
    })

    it("rejects with KUBERNETES_TIMEOUT when the API does not answer within requestTimeoutMs", async () => {
        const apis = new FakeApis()
        apis.hang = true
        const error = await rejection(new KubernetesJobs(apis, testSettings(new FakeClock(), 5)).run(spec))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.Timeout)
        assert.equal(error.context.operation, "jobs.create")
    })
})

describe("KubernetesJobs.status and wait", () => {
    it("reads one Job by name in the namespace", async () => {
        const apis = new FakeApis()
        apis.jobReads = [running]
        const status = await new KubernetesJobs(apis, testSettings()).status("import-abcdefgh")
        assert.equal(status.phase, "running")
        assert.deepEqual(apis.callsOf("readNamespacedJob")[0]?.param, { name: "import-abcdefgh", namespace: "jobs" })
    })

    it("refuses a name that is no RFC 1123 label before calling, and maps a missing Job to KUBERNETES_NOT_FOUND", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings())
        assert.equal((await rejection(jobs.status("Import"))).code, KUBERNETES_ERROR_CODES.SpecInvalid)
        assert.equal(apis.calls.length, 0)
        apis.failWith = apiFailure(404, 'jobs.batch "import-abcdefgh" not found', "NotFound")
        assert.equal((await rejection(jobs.status("import-abcdefgh"))).code, KUBERNETES_ERROR_CODES.NotFound)
    })

    it("polls at the interval until the Job succeeds, and resolves a failed Job with its failure", async () => {
        const clock = new FakeClock()
        const apis = new FakeApis()
        apis.jobReads = [running, running, done]
        const status = await new KubernetesJobs(apis, testSettings(clock)).wait("import-abcdefgh", { timeoutMs: 60_000 })
        assert.equal(status.phase, "succeeded")
        assert.deepEqual(clock.sleeps, [2_000, 2_000])
        apis.jobReads = [failed]
        const end = await new KubernetesJobs(apis, testSettings(clock)).wait("import-abcdefgh", { timeoutMs: 60_000 })
        assert.deepEqual(end.failure, { reason: "BackoffLimitExceeded", message: "Job has reached the specified backoff limit" })
    })

    it("rejects with KUBERNETES_WAIT_TIMEOUT once timeoutMs passes, never sleeping past it", async () => {
        const clock = new FakeClock()
        const apis = new FakeApis()
        apis.jobReads = [running]
        const error = await rejection(new KubernetesJobs(apis, testSettings(clock)).wait("import-abcdefgh", { timeoutMs: 5_000 }))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.WaitTimeout)
        assert.equal(error.context.phase, "running")
        assert.deepEqual(clock.sleeps, [2_000, 2_000, 1_000])
        assert.equal(apis.callsOf("readNamespacedJob").length, 4)
    })

    it("refuses a timeout that is not a positive whole number", async () => {
        const jobs = new KubernetesJobs(new FakeApis(), testSettings())
        assert.equal((await rejection(jobs.wait("import-abcdefgh", { timeoutMs: 0 }))).code, KUBERNETES_ERROR_CODES.SpecInvalid)
    })
})

describe("KubernetesJobs.wait over a watch", () => {
    const at = (base: V1Job, resourceVersion: string): V1Job => ({ metadata: { name: "import-abcdefgh", resourceVersion }, ...(base.status === undefined ? {} : { status: base.status }) })

    const waiting = (): { apis: FakeApis; timer: FakeTimer; clock: FakeClock; jobs: KubernetesJobs } => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobReads = [at(running, "41")]
        const timer = new FakeTimer()
        const clock = new FakeClock()
        return { apis, timer, clock, jobs: new KubernetesJobs(apis, testSettings(clock, 1_000, timer)) }
    }

    it("reads the Job, watches that one Job from the read's resource version, and answers the event that finishes it without polling", async () => {
        const { apis, timer, clock, jobs } = waiting()
        const ending = jobs.wait("import-abcdefgh", { timeoutMs: 60_000 })
        await settle()
        const stream = apis.stream()
        assert.equal(stream.path, "/apis/batch/v1/namespaces/jobs/jobs")
        assert.deepEqual(stream.query, { fieldSelector: "metadata.name=import-abcdefgh", allowWatchBookmarks: true, timeoutSeconds: 60, resourceVersion: "41" })
        stream.send("BOOKMARK", { metadata: { resourceVersion: "50" } })
        stream.send("MODIFIED", at(running, "51"))
        stream.send("MODIFIED", at(done, "52"))
        const status = await ending
        assert.equal(status.phase, "succeeded")
        assert.equal(stream.aborted, true)
        assert.deepEqual(timer.pending(), [])
        assert.deepEqual(clock.sleeps, [])
        assert.equal(apis.callsOf("readNamespacedJob").length, 1)
    })

    it("answers a Job deleted after it finished, and rejects with KUBERNETES_NOT_FOUND for one deleted before", async () => {
        const first = waiting()
        const ending = first.jobs.wait("import-abcdefgh", { timeoutMs: 60_000 })
        await settle()
        first.apis.stream().send("DELETED", at(failed, "60"))
        assert.equal((await ending).phase, "failed")
        const second = waiting()
        const lost = second.jobs.wait("import-abcdefgh", { timeoutMs: 60_000 })
        await settle()
        second.apis.stream().send("DELETED", at(running, "61"))
        const error = await rejection(lost)
        assert.equal(error.code, KUBERNETES_ERROR_CODES.NotFound)
        assert.equal(error.context.operation, "jobs.wait")
    })

    it("rejects with KUBERNETES_WAIT_TIMEOUT when timeoutMs passes on the watch, with the last phase it saw", async () => {
        const { apis, timer, jobs } = waiting()
        apis.jobReads = [at({ status: {} }, "41")]
        const ending = jobs.wait("import-abcdefgh", { timeoutMs: 5_000 })
        await settle()
        apis.stream().send("MODIFIED", at(running, "42"))
        assert.equal(timer.fire(), 5_000)
        const error = await rejection(ending)
        assert.equal(error.code, KUBERNETES_ERROR_CODES.WaitTimeout)
        assert.equal(error.context.phase, "running")
        assert.equal(apis.stream().aborted, true)
    })

    it("falls back to polling when the stream ends, fails or answers an ERROR before the Job finishes", async () => {
        for (const end of ["clean", "refused", "error"] as const) {
            const { apis, clock, jobs } = waiting()
            if (end === "refused") apis.watchStatus = 403
            apis.jobReads = [at(running, "41"), running, done]
            const ending = jobs.wait("import-abcdefgh", { timeoutMs: 60_000 })
            await settle()
            if (end === "clean") apis.stream().end()
            if (end === "error") apis.stream().send("ERROR", { kind: "Status", code: 410, message: "too old resource version" })
            assert.equal((await ending).phase, "succeeded", end)
            assert.deepEqual(clock.sleeps, [2_000, 2_000], end)
            assert.equal(apis.streams.length, 1, end)
        }
    })

    it("polls when no stream can be opened, and when the read already shows the Job finished it opens none", async () => {
        const { apis, jobs } = waiting()
        apis.jobReads = [done]
        assert.equal((await jobs.wait("import-abcdefgh", { timeoutMs: 1_000 })).phase, "succeeded")
        assert.equal(apis.callsOf("watch").length, 0)
        apis.watchRefusedWith = new Error("watch refused")
        apis.jobReads = [running, done]
        assert.equal((await jobs.wait("import-abcdefgh", { timeoutMs: 60_000 })).phase, "succeeded")
        assert.equal(apis.callsOf("watch").length, 1)
    })
})

describe("KubernetesJobs.logs", () => {
    const pod = (name: string, at: string): V1Pod => ({ metadata: { name, creationTimestamp: new Date(at) } })

    it("reads the newest pod's log of the job container with the tail and byte limits", async () => {
        const apis = new FakeApis()
        apis.pods = [pod("import-abcdefgh-old", "2026-12-17T08:00:00Z"), pod("import-abcdefgh-new", "2026-12-17T08:05:00Z"), pod("import-abcdefgh-mid", "2026-12-17T08:02:00Z")]
        apis.podLog = "line 1\nline 2\n"
        const logs = await new KubernetesJobs(apis, testSettings()).logs("import-abcdefgh", { tailLines: 50, limitBytes: 4_096 })
        assert.deepEqual(logs, { pod: "import-abcdefgh-new", text: "line 1\nline 2\n" })
        assert.deepEqual(apis.callsOf("listNamespacedPod")[0]?.param, { namespace: "jobs", labelSelector: "job-name=import-abcdefgh" })
        assert.deepEqual(apis.callsOf("readNamespacedPodLog")[0]?.param, { name: "import-abcdefgh-new", namespace: "jobs", container: "job", tailLines: 50, limitBytes: 4_096 })
    })

    it("defaults to 1000 lines and 1 MiB, and cuts an answer over the byte limit without splitting a character", async () => {
        const apis = new FakeApis()
        apis.pods = [pod("p", "2026-12-17T08:00:00Z")]
        apis.podLog = "ab€cd"
        const jobs = new KubernetesJobs(apis, testSettings())
        await jobs.logs("import-abcdefgh")
        assert.deepEqual(apis.callsOf("readNamespacedPodLog")[0]?.param, { name: "p", namespace: "jobs", container: "job", tailLines: 1_000, limitBytes: 1_048_576 })
        assert.equal((await jobs.logs("import-abcdefgh", { limitBytes: 4 })).text, "ab")
        assert.equal((await jobs.logs("import-abcdefgh", { limitBytes: 5 })).text, "ab€")
        assert.equal(cutToBytes("abc", 3), "abc")
    })

    it("refuses limits out of range before calling, and a Job with no pod with KUBERNETES_NOT_FOUND", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings())
        for (const options of [{ tailLines: 0 }, { tailLines: 10_001 }, { limitBytes: 0 }, { limitBytes: 10_485_761 }, { limitBytes: 1.5 }]) {
            assert.equal((await rejection(jobs.logs("import-abcdefgh", options))).code, KUBERNETES_ERROR_CODES.SpecInvalid, JSON.stringify(options))
        }
        assert.equal(apis.calls.length, 0)
        const missing = await rejection(jobs.logs("import-abcdefgh"))
        assert.equal(missing.code, KUBERNETES_ERROR_CODES.NotFound)
        assert.equal(missing.detail, "the Job has no pod yet")
    })
})

describe("KubernetesJobs.cancel and list", () => {
    it("deletes with foreground propagation and answers false for a Job already gone", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings())
        assert.equal(await jobs.cancel("import-abcdefgh"), true)
        assert.deepEqual(apis.callsOf("deleteNamespacedJob")[0]?.param, { name: "import-abcdefgh", namespace: "jobs", propagationPolicy: "Foreground" })
        apis.failWith = apiFailure(404, "not found", "NotFound")
        assert.equal(await jobs.cancel("import-abcdefgh"), false)
        apis.failWith = apiFailure(403)
        assert.equal((await rejection(jobs.cancel("import-abcdefgh"))).code, KUBERNETES_ERROR_CODES.Forbidden)
    })

    it("lists only the package's Jobs, narrowed by the caller's selector, a page at a time", async () => {
        const apis = new FakeApis()
        apis.jobList = { metadata: { _continue: "token-2" }, items: [running, done] }
        const jobs = new KubernetesJobs(apis, testSettings())
        const page = await jobs.list({ labelSelector: "tenant=t-1", limit: 2 })
        assert.deepEqual(page.items.map((item) => item.phase), ["running", "succeeded"])
        assert.equal(page.next, "token-2")
        assert.deepEqual(apis.callsOf("listNamespacedJob")[0]?.param, { namespace: "jobs", labelSelector: "app.kubernetes.io/managed-by=starci-kubernetes,tenant=t-1", limit: 2 })
        apis.jobList = { metadata: { _continue: "" }, items: [] }
        const last = await jobs.list({ continueFrom: "token-2" })
        assert.equal(last.next, null)
        assert.deepEqual(apis.callsOf("listNamespacedJob")[1]?.param, { namespace: "jobs", labelSelector: "app.kubernetes.io/managed-by=starci-kubernetes", limit: 100, _continue: "token-2" })
        apis.jobList = { items: [] }
        assert.equal((await jobs.list()).next, null)
    })

    it("refuses an empty or multi-line selector and a limit out of range", async () => {
        const jobs = new KubernetesJobs(new FakeApis(), testSettings())
        for (const options of [{ labelSelector: " " }, { labelSelector: "a=b\nc=d" }, { limit: 501 }]) {
            assert.equal((await rejection(jobs.list(options))).code, KUBERNETES_ERROR_CODES.SpecInvalid)
        }
    })
})
