import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { V1Job } from "@kubernetes/client-node"
import { jobStatusOf, phaseOf } from "./job-status.ts"

const created = new Date("2026-12-17T08:00:00Z")
const started = new Date("2026-12-17T08:00:05Z")
const ended = new Date("2026-12-17T08:01:00Z")

const job = (status: V1Job["status"]): V1Job => ({ metadata: { name: "import-abcdefgh", namespace: "jobs", creationTimestamp: created, labels: { a: "b" } }, ...(status === undefined ? {} : { status }) })

describe("phaseOf", () => {
    it("is pending with no status, no ready pod and no active pod", () => {
        assert.equal(phaseOf(job(undefined)), "pending")
        assert.equal(phaseOf(job({ active: 1, ready: 0 })), "pending")
    })

    it("is running with a ready pod, or an active one on a cluster that does not count ready pods", () => {
        assert.equal(phaseOf(job({ active: 1, ready: 1 })), "running")
        assert.equal(phaseOf(job({ active: 1 })), "running")
    })

    it("is succeeded on Complete or SuccessCriteriaMet, and failed on Failed or FailureTarget, ignoring conditions that are not True", () => {
        assert.equal(phaseOf(job({ conditions: [{ type: "Complete", status: "True" }] })), "succeeded")
        assert.equal(phaseOf(job({ active: 1, conditions: [{ type: "SuccessCriteriaMet", status: "True" }] })), "succeeded")
        assert.equal(phaseOf(job({ conditions: [{ type: "Failed", status: "True" }] })), "failed")
        assert.equal(phaseOf(job({ active: 1, ready: 1, conditions: [{ type: "FailureTarget", status: "True" }] })), "failed")
        assert.equal(phaseOf(job({ active: 1, ready: 1, conditions: [{ type: "Failed", status: "False" }, { type: "Suspended", status: "True" }] })), "running")
    })
})

describe("jobStatusOf", () => {
    it("reports a succeeded Job with its timings and no failure", () => {
        const status = jobStatusOf(job({ startTime: started, completionTime: ended, succeeded: 1, conditions: [{ type: "Complete", status: "True", lastTransitionTime: ended }] }), "jobs")
        assert.deepEqual(status, {
            name: "import-abcdefgh",
            uid: "",
            namespace: "jobs",
            phase: "succeeded",
            createdAt: created,
            startedAt: started,
            finishedAt: ended,
            failure: null,
            active: 0,
            succeeded: 1,
            failed: 0,
            labels: { a: "b" },
        })
    })

    it("takes a succeeded Job's end from its condition when completionTime is missing", () => {
        assert.deepEqual(jobStatusOf(job({ conditions: [{ type: "SuccessCriteriaMet", status: "True", lastTransitionTime: ended }] }), "jobs").finishedAt, ended)
    })

    it("reports a failed Job's reason, message and end from its Failed condition", () => {
        const status = jobStatusOf(
            job({ startTime: started, failed: 1, conditions: [{ type: "Failed", status: "True", reason: "DeadlineExceeded", message: "Job was active longer than specified deadline", lastTransitionTime: ended }] }),
            "jobs",
        )
        assert.equal(status.phase, "failed")
        assert.deepEqual(status.failure, { reason: "DeadlineExceeded", message: "Job was active longer than specified deadline" })
        assert.deepEqual(status.finishedAt, ended)
        assert.equal(status.failed, 1)
    })

    it("reads empty words and no dates when the API leaves them out, and the namespace of the call when the Job has none", () => {
        const status = jobStatusOf({ status: { conditions: [{ type: "Failed", status: "True" }] } }, "jobs")
        assert.equal(status.name, "")
        assert.equal(status.namespace, "jobs")
        assert.deepEqual(status.failure, { reason: "", message: "" })
        assert.equal(status.createdAt, null)
        assert.equal(status.finishedAt, null)
        assert.deepEqual(status.labels, {})
        assert.equal(jobStatusOf({ metadata: { creationTimestamp: new Date("nope") } }, "jobs").createdAt, null)
        assert.equal(jobStatusOf(job({ active: 1 }), "jobs").finishedAt, null)
    })
})
