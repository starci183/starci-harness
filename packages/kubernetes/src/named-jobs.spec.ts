import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { V1Job } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { FakeApis, FakeClock, apiFailure, testSettings } from "./fake-apis.spec.ts"
import { SPEC_HASH_ANNOTATION, jobManifest } from "./job-manifest.ts"
import type { JobSpec } from "./job-spec.ts"
import { KubernetesJobs } from "./jobs.ts"

const image = `ghcr.io/starci/worker@sha256:${"b".repeat(64)}`
const spec: JobSpec = { name: "backup-now", image, args: ["backup"] }
const other: JobSpec = { name: "backup-now", image, args: ["restore"] }
const FAILED = { failed: 1, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded", message: "the pod failed" }] }

const present = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

/** A cluster's Jobs by name, as the API keeps them: a taken name is 409, a delete is by uid and takes one read to be gone. */
class StoreApis extends FakeApis {
    readonly jobs = new Map<string, V1Job>()
    created = 0
    deleted = 0

    constructor() {
        super()
        this.batch.createNamespacedJob = ({ body }) => {
            const name = present(body.metadata?.name)
            if (this.jobs.has(name)) return Promise.reject(apiFailure(409, "already exists", "AlreadyExists"))
            this.created += 1
            const job: V1Job = { spec: present(body.spec), metadata: { name, annotations: present(body.metadata?.annotations), uid: `uid-${String(this.created)}` }, status: { active: 1 } }
            this.jobs.set(name, job)
            return Promise.resolve(job)
        }
        this.batch.readNamespacedJob = ({ name }) => {
            const job = this.jobs.get(name)
            if (job === undefined) return Promise.reject(apiFailure(404, "not found", "NotFound"))
            const answer = structuredClone(job)
            if (job.metadata?.deletionTimestamp !== undefined) this.jobs.delete(name)
            return Promise.resolve(answer)
        }
        this.batch.deleteNamespacedJob = ({ name, body }) => {
            const job = this.jobs.get(name)
            if (job === undefined) return Promise.reject(apiFailure(404, "not found", "NotFound"))
            if (body?.preconditions?.uid !== job.metadata?.uid) return Promise.reject(apiFailure(409, "uid differs", "Conflict"))
            const metadata = present(job.metadata)
            if (metadata.deletionTimestamp === undefined) this.deleted += 1
            metadata.deletionTimestamp = new Date()
            return Promise.resolve({ kind: "Status" })
        }
    }

    end(name: string, status: V1Job["status"]): void {
        present(this.jobs.get(name)).status = present(status)
    }
}

const setup = (): { apis: StoreApis; jobs: KubernetesJobs } => {
    const apis = new StoreApis()
    return { apis, jobs: new KubernetesJobs(apis, testSettings(new FakeClock())) }
}

const refusedWith = (code: string) => (error: unknown) => error instanceof KubernetesError && error.code === code

describe("KubernetesJobs.run under a fixed name", () => {
    it("creates once and follows the Job that stands, running or succeeded", async () => {
        const { apis, jobs } = setup()
        assert.deepEqual(await jobs.run(spec), { name: "backup-now", namespace: "jobs", created: true })
        assert.equal((await jobs.run(spec)).created, false)
        apis.end("backup-now", { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] })
        assert.equal((await jobs.run(spec, { whenFailed: "replace" })).created, false)
        assert.deepEqual([apis.created, apis.deleted], [1, 0])
    })

    it("refuses a failed Job by default, with its failure", async () => {
        const { apis, jobs } = setup()
        await jobs.run(spec)
        apis.end("backup-now", FAILED)
        await assert.rejects(jobs.run(spec), (error: unknown) => {
            assert.ok(error instanceof KubernetesError)
            assert.equal(error.code, KUBERNETES_ERROR_CODES.JobFailed)
            assert.equal(error.detail, "BackoffLimitExceeded: the pod failed")
            assert.equal(error.context.reason, "BackoffLimitExceeded")
            return true
        })
        assert.deepEqual([apis.created, apis.deleted], [1, 0])
    })

    it("replaces a failed Job when asked: removed, waited for, started anew", async () => {
        const { apis, jobs } = setup()
        await jobs.run(spec)
        apis.end("backup-now", FAILED)
        assert.equal((await jobs.run(spec, { whenFailed: "replace" })).created, true)
        assert.deepEqual([apis.created, apis.deleted], [2, 1])
    })

    it("refuses another spec under the name, running or failed, replace or not", async () => {
        const { apis, jobs } = setup()
        await jobs.run(spec)
        await assert.rejects(jobs.run(other), refusedWith(KUBERNETES_ERROR_CODES.Conflict))
        apis.end("backup-now", FAILED)
        await assert.rejects(jobs.run(other, { whenFailed: "replace" }), refusedWith(KUBERNETES_ERROR_CODES.Conflict))
        assert.deepEqual([apis.created, apis.deleted], [1, 0])
    })

    it("creates one Job for two callers at once", async () => {
        const { apis, jobs } = setup()
        const answers = await Promise.all([jobs.run(spec), jobs.run(spec)])
        assert.deepEqual(answers.map((answer) => answer.created).sort(), [false, true])
        assert.equal(apis.created, 1)
    })

    it("replaces once for two callers at once, never removing the new Job", async () => {
        const { apis, jobs } = setup()
        await jobs.run(spec)
        apis.end("backup-now", FAILED)
        const answers = await Promise.all([jobs.run(spec, { whenFailed: "replace" }), jobs.run(spec, { whenFailed: "replace" })])
        assert.deepEqual(answers.map((answer) => answer.created).sort(), [false, true])
        assert.deepEqual([apis.created, apis.deleted], [2, 1])
        assert.equal(apis.jobs.get("backup-now")?.metadata?.uid, "uid-2")
    })

    it("hashes the same spec alike whatever the order of its keys, and takes exactly one of name and namePrefix", () => {
        const hash = (job: JobSpec): string => present(jobManifest(job, "backup-now", "jobs").metadata?.annotations?.[SPEC_HASH_ANNOTATION])
        assert.equal(hash({ name: "backup-now", image, env: { A: "1" }, labels: { x: "1", y: "2" } }), hash({ labels: { y: "2", x: "1" }, env: { A: "1" }, image, name: "backup-now" }))
        assert.notEqual(hash(spec), hash(other))
        assert.throws(() => jobManifest({ image } as unknown as JobSpec, "a", "jobs"), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
        assert.throws(() => jobManifest({ image, name: "a", namePrefix: "a" } as unknown as JobSpec, "a", "jobs"), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
    })

    it("mounts an existing claim and sets the volume group", () => {
        const manifest = jobManifest({ name: "backup-now", image, fsGroup: 2000, volumes: [{ name: "backup", mountPath: "/backup", claim: "nightly", readOnly: true }] }, "backup-now", "jobs")
        const pod = present(manifest.spec?.template.spec)
        assert.deepEqual(pod.volumes, [{ name: "backup", persistentVolumeClaim: { claimName: "nightly", readOnly: true } }])
        assert.deepEqual(pod.containers[0]?.volumeMounts, [{ name: "backup", mountPath: "/backup", readOnly: true }])
        assert.equal(pod.securityContext?.fsGroup, 2000)
    })

    it("waits for the container to run, then tells its exit code", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings(new FakeClock()))
        const pod = (state: object, phase: string) => ({ metadata: { name: "a-1" }, spec: { containers: [{ name: "job" }] }, status: { phase, containerStatuses: [{ name: "job", image: "", imageID: "", ready: false, restartCount: 0, state }] } })
        apis.pods = [pod({ running: {} }, "Running")]
        assert.deepEqual(await jobs.waitRunning("a", { timeoutMs: 10_000 }), { name: "a-1", phase: "Running", running: true, exitCode: null })
        apis.pods = [pod({ terminated: { exitCode: 2 } }, "Failed")]
        assert.equal((await jobs.pod("a"))?.exitCode, 2)
        apis.pods = []
        assert.equal(await jobs.pod("a"), null)
        await assert.rejects(jobs.waitRunning("a", { timeoutMs: 10_000 }), refusedWith(KUBERNETES_ERROR_CODES.WaitTimeout))
    })
})
