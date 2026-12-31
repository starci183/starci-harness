/**
 * Twin tests for the fenced-job laws (`be-job-write-outside-owner` `BE_JOB_WRITE_OUTSIDE_OWNER`, `be-job-fence-required` `BE_JOB_FENCE_REQUIRED`, `be-job-effect-piece` `BE_JOB_EFFECT_PIECE`,
 * `be-job-shape` `BE_JOB_SHAPE`, `be-job-next-declared` `BE_JOB_NEXT_DECLARED`, `be-job-progress-shape` `BE_JOB_PROGRESS_SHAPE`).
 *
 *   node --test src/background/jobs.spec.ts
 *
 * The fixture project declares `JobClaims`, `JobStep`, `defineJob`, `JobProgress`, `FencedProcessor` and the job entity under
 * `platform/jobs`, `Effects` under `platform/effects`, a search queue's jobs under `queues/search` and a mail gateway under
 * `integrations/mailer`; a case's path decides its slot and tier.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, BE_DECLARATION, typedTester } from "../../fixtures/typed/tester.ts"
import { jobFenceRequired, jobProgressShape, rules } from "./jobs.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["fenced-job", "queue", "realtime"] } })

const OWNER = at("src/modules/platform/jobs/job-claim.service.ts")
const OWNER_PORT = at("src/modules/platform/jobs/jobs.claims.ts")
const DOMAIN = at("src/modules/domain/order/placing.service.ts")
const STEP = at("src/features/jobs/send/steps/mail.step.ts")

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

const CLAIMS = `import type { ClaimedJob, GuardedWrite, JobClaims } from "@modules/platform/jobs"
`

test("job-fence-required: every guarded write requires its token, never casts around it and is never swallowed", () => {
    assert.doesNotThrow(() => {
        tester.run("job-fence-required", jobFenceRequired, {
            valid: [
                { filename: OWNER_PORT, code: `import type { EntityManager } from "typeorm"\nimport type { ClaimedJob, GuardedWrite } from "./jobs.contracts"\nexport interface JobClaims {\n advance(write: GuardedWrite & { step: string }): Promise<void>\n complete(write: GuardedWrite): Promise<void>\n claim(params: { kind: string }): Promise<ClaimedJob | null>\n enqueue(tx: EntityManager, params: { kind: string }): Promise<string>\n runKey(job: ClaimedJob, step: string): string\n}` },
                { filename: STEP, code: `${CLAIMS}export const run = (claims: JobClaims, job: ClaimedJob) => claims.advance({ jobId: job.jobId, expectedFencingToken: job.fencingToken, step: "a" })` },
                { filename: STEP, code: `${CLAIMS}export const run = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch (error) { throw error } }` },
                { filename: STEP, code: `export const run = async (work: () => Promise<void>) => { try { await work() } catch { return } }` },
                { filename: OWNER, code: `${CLAIMS}export const run = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch { return } }` },
            ],
            invalid: [
                { filename: OWNER_PORT, code: `import type { LooseWrite } from "./jobs.contracts"\nexport interface JobClaims {\n advance(write: LooseWrite): Promise<void>\n}`, errors: [{ messageId: "optionalToken" }] },
                { filename: STEP, code: `${CLAIMS}export const run = (claims: JobClaims) => claims.complete({ jobId: "a", expectedFencingToken: undefined as unknown as number })`, errors: [{ messageId: "cast" }, { messageId: "cast" }] },
                { filename: STEP, code: `${CLAIMS}export const run = (claims: JobClaims, job: { jobId: string; fencingToken?: number }) => claims.complete({ jobId: job.jobId, expectedFencingToken: job.fencingToken! })`, errors: [{ messageId: "cast" }] },
                { filename: STEP, code: `${CLAIMS}export const run = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch (error) { console.log(error) } }`, errors: [{ messageId: "swallowed" }] },
            ],
        })
    })
})
const QUEUE_JOBS = at("src/modules/queues/search/other.jobs.ts")

const PROGRESS_HEAD = `import type { ClaimedJob, JobProgress, JobProgressTopic } from "@modules/platform/jobs"
import { defineJob } from "@modules/platform/jobs"
import { RealtimeHub } from "@modules/platform/realtime"
`
const PROGRESS_JOB = (progress: string): string => `${PROGRESS_HEAD}const guard = (value: unknown): value is { id: string } => typeof value === "object"
const topicOf = (payload: { id: string }): JobProgressTopic => ({ principalId: payload.id, root: "source:" + payload.id })
export const PROGRESS_JOB = defineJob<{ id: string }>({ name: "search.view", queue: "search", ladder: "background", payload: guard, onceKey: (payload) => payload.id, next: [], effects: [], progress: ${progress} })
void topicOf
`

test("job-progress-shape: the progress topic is principal first, and the frame publishes it", () => {
    assert.doesNotThrow(() => {
        tester.run("job-progress-shape", jobProgressShape, {
            valid: [
                { filename: QUEUE_JOBS, code: PROGRESS_JOB("{ topic: topicOf }") },
                { filename: QUEUE_JOBS, code: PROGRESS_JOB("undefined") },
                { filename: DOMAIN, code: `${PROGRESS_HEAD}export class Indexing { constructor(private readonly progress: JobProgress) {}\n run(job: ClaimedJob): Promise<void> { return this.progress.report(job, 1, 2, "search.read") } }` },
                // a function that takes no job may publish through the hub
                { filename: DOMAIN, code: `${PROGRESS_HEAD}export class Telling { constructor(private readonly hub: RealtimeHub) {}\n tell(): void { this.hub.publish("orders:a", {}) } }` },
            ],
            invalid: [
                { filename: DOMAIN, code: `${PROGRESS_HEAD}export class Indexing { constructor(private readonly hub: RealtimeHub) {}\n run(job: ClaimedJob): void { this.hub.publish("job-progress:" + job.jobId, { done: 1 }) } }`, errors: [{ messageId: "hub" }] },
                { filename: DOMAIN, code: `${PROGRESS_HEAD}export class Indexing { constructor(private readonly hub: RealtimeHub) {}\n run(job: ClaimedJob): void { [1].forEach((done) => this.hub.publish("job-progress:" + job.jobId, { done })) } }`, errors: [{ messageId: "hub" }] },
            ],
        })
    })
})
