import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { claimedJob, JOB_ID } from "../../test/jobs-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { EffectsService } from "../effects/effects.service.ts"
import { outsideCall } from "../effects/not-made.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { actOf, completedIn, inline, payloadOf } from "./jobs.acts.ts"
import { JobClaimService } from "./jobs.claims.ts"

const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const world = () => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_effect_open: () => [{ state: "new", result: null, sealed: null, round: 0, said: false }], job_effect_keep: () => [{}], job_fence: () => [{}], job_complete: () => [{}] })
    const store = { manager: database.manager, schema: "app_jobs" }
    return { database, claims: new JobClaimService(store, host, { id: "w", leaseMs: 1000 }), effects: new EffectsService(store, host) }
}

test("an act runs under a key made of its step and part, settled as its declaration says", async () => {
    const { claims, effects, database } = world()
    const act = actOf(claims, effects, claimedJob(), "send", definitionOf("mail", { effects: [{ name: "smtp", settle: "person" }] }), "smtp")
    assert.equal(await act("to:a", () => outsideCall(() => Promise.resolve("sent"))), "sent")
    assert.deepEqual(database.argsOf("job_effect_open")[0]?.slice(0, 3), [`${JOB_ID}:send:to%3Aa`, "smtp", "person"])
})

test("an effect the job does not declare is refused before anything is acted", () => {
    const { claims, effects } = world()
    assert.throws(() => actOf(claims, effects, claimedJob(), "send", definitionOf("mail"), "smtp"), refusedWith(JOBS_ERROR_CODES.EffectUndeclared))
})

test("a caller without a job acts as it is", async () => {
    assert.equal(await inline("part", () => outsideCall(() => Promise.resolve(7))), 7)
})

test("the last work of a job and its end are one commit", async () => {
    const { claims, database } = world()
    assert.equal(await completedIn(claims, claimedJob(), () => Promise.resolve("next")), "next")
    assert.deepEqual(database.calls.map(({ name }) => name), ["job_fence", "job_complete"])
    assert.deepEqual(database.transactions, ["committed"])
})

test("a payload is given in the type of its job, or refused", () => {
    assert.deepEqual(payloadOf(claimedJob(), definitionOf("mail")), { n: 1 })
    assert.throws(() => payloadOf(claimedJob(), definitionOf("mail", { guard: (payload): payload is object => payload === null })), refusedWith(JOBS_ERROR_CODES.PayloadRefused))
})
