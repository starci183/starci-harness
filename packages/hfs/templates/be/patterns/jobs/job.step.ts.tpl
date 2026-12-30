import { Injectable } from "@nestjs/common"
import { InjectJobClaims, type ClaimedJob, type JobClaims, type JobStep } from "@modules/platform/jobs"

@Injectable()
/** One external effect of the @@job@@ job. */
export class @@Step@@Step implements JobStep {
    constructor(@InjectJobClaims() private readonly claims: JobClaims) {}

    /**
     * Records the step with the token this worker holds FIRST, so a stale token stops here before any effect; then makes the
     * one delegating call the step is allowed (`be-feature-thin` `BE_FEATURE_THIN`), handing the module service the claimed job.
     */
    async run(job: ClaimedJob): Promise<void> {
        await this.claims.advance({ jobId: job.jobId, expectedFencingToken: job.fencingToken, step: "@@step@@" })
        // The one delegating call: the module service reads the payload with `payloadOf(job, @@jobUpper@@_JOB)`, writes through `claims.withFence(...)`,
        // and acts outside through `actOf(claims, effects, job, "@@step@@", @@jobUpper@@_JOB, "<effect>")`, an effect the declaration of the job names:
        // the intent is committed before the act, so a resumed job knows what it already did.
    }
}
