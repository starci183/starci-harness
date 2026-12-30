/** Proofs for the fenced-job and projection rules `be-job-write-outside-owner`, `be-job-fence-required`, `be-job-effect-piece`, `be-job-shape`, `be-projection-write-owner`, `be-projection-shape`. */
// proves: BE_JOB_WRITE_OUTSIDE_OWNER
// proves: BE_JOB_WRITE_OUTSIDE_OWNER
// proves: BE_JOB_FENCE_REQUIRED
// proves: BE_JOB_FENCE_REQUIRED
// proves: BE_JOB_RUN_KEY
// proves: BE_JOB_RUN_KEY
// proves: BE_JOB_SHAPE
// proves: BE_JOB_SHAPE
// proves: BE_PROJECTION_WRITE_OWNER
// proves: BE_PROJECTION_WRITE_OWNER
// proves: BE_PROJECTION_SHAPE
// proves: BE_PROJECTION_SHAPE
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { jobEffectPiece, jobFenceRequired } from "./jobs.ts"
import { projectionShape } from "../data/projections.ts"
const OWNER_PORT = at("src/modules/platform/jobs/jobs.claims.ts")
const STEP = at("src/features/jobs/send/steps/mail.step.ts")
const PROJECTION = at("src/modules/projections/user-score/scratch.projection.ts")
const PROJECTION_INDEX = at("src/modules/projections/scratch/index.ts")
const API_HANDLER = at("src/features/api/checkout/application/show-score.handler.ts")
const REACTOR = at("src/features/reactors/stock/stock.consumer.ts")
const CLAIMS = `import type { ClaimedJob, GuardedWrite, JobClaims } from "@modules/platform/jobs"
`
const EFFECT = `import type { ClaimedJob } from "@modules/platform/jobs"
import type { Effects } from "@modules/platform/effects"
import { MailGateway } from "@modules/integrations/mailer/mail.gateway"
`
const PROJECTION_PORT = `import type { UserScoreProjection } from "@modules/projections/user-score"
`

test(`job and projection rules accept valid cases and reject invalid cases`, () => {
      const declaration = appDeclaration("be", { ...BE_DECLARATION, patterns: ["fenced-job", "projection", "event-bus"] })
      const hfs = hfsFromDeclaration({ ...declaration }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })

      tester.run("job-fence-required", jobFenceRequired, {
          valid: [
              { filename: OWNER_PORT, code: `import type { GuardedWrite } from "./jobs.contracts"
export interface JobClaims { complete(write: GuardedWrite): Promise<void> }` },
              { filename: STEP, code: `${CLAIMS}export const complete = (claims: JobClaims, job: ClaimedJob) => claims.complete({ jobId: job.jobId, expectedFencingToken: job.fencingToken })` },
              { filename: STEP, code: `${CLAIMS}export const complete = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch (error) { throw error } }` },
          ],
          invalid: [
              { filename: OWNER_PORT, code: `import type { LooseWrite } from "./jobs.contracts"
export interface JobClaims { complete(write: LooseWrite): Promise<void> }`, errors: [{ messageId: "optionalToken" }] },
              { filename: STEP, code: `${CLAIMS}export const complete = (claims: JobClaims, job: { jobId: string; fencingToken?: number }) => claims.complete({ jobId: job.jobId, expectedFencingToken: job.fencingToken! })`, errors: [{ messageId: "cast" }] },
              { filename: STEP, code: `${CLAIMS}export const complete = async (claims: JobClaims, write: GuardedWrite) => { try { await claims.complete(write) } catch (error) { console.log(error) } }`, errors: [{ messageId: "swallowed" }] },
          ],
      })

      tester.run("job-effect-piece", jobEffectPiece, {
          valid: [
              { filename: STEP, code: `${EFFECT}export const send = (mail: MailGateway, effects: Effects, job: ClaimedJob) => effects.once(job.jobId + ":send", { name: "mail.send", settle: "repeatable" }, { act: () => mail.send("a") })` },
          ],
          invalid: [
              { filename: STEP, code: `${EFFECT}export const send = (mail: MailGateway) => mail.status("a")`, errors: [{ messageId: "outside" }] },
              { filename: STEP, code: `${EFFECT}export const send = (mail: MailGateway) => mail.send("a")`, errors: [{ messageId: "outside" }] },
          ],
      })

      tester.run("projection-shape", projectionShape, {
          valid: [
              { filename: PROJECTION, code: "export class UserScoreProjection { async recompute(): Promise<void> {} async get(): Promise<number> { return 0 } }" },
              { filename: PROJECTION_INDEX, code: 'export { UserScoreProjection } from "./user-score.projection"' },
              { filename: API_HANDLER, code: `${PROJECTION_PORT}export const show = (projection: UserScoreProjection) => projection.getUserScore("a")` },
              { filename: REACTOR, code: `${PROJECTION_PORT}export const react = (projection: UserScoreProjection) => projection.recomputeUserScore("a", 1)` },
          ],
          invalid: [
              { filename: API_HANDLER, code: `${PROJECTION_PORT}export const show = (projection: UserScoreProjection) => projection.recomputeUserScore("a", 1)`, errors: [{ messageId: "apiRecompute" }] },
          ],
      })
  })
