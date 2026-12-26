import { Injectable } from "@nestjs/common"
import { FencedProcessor, type ClaimedJob } from "@modules/platform/jobs"
import { @@jobUpper@@_JOB } from "@modules/queues/@@job@@"
import { @@Step@@Step } from "../../steps/@@step@@.step"

@Injectable()
/** The processor of the @@job@@ job: the runner claims and settles, `process` runs the steps in order. */
export class @@Job@@Processor extends FencedProcessor {
    readonly queue: string = @@jobUpper@@_JOB.queue
    readonly job: string = @@jobUpper@@_JOB.name
    readonly definition: typeof @@jobUpper@@_JOB = @@jobUpper@@_JOB

    constructor(private readonly @@stepCamel@@Step: @@Step@@Step) {
        super()
    }

    /** Runs the steps of the job; a stale token makes a guarded write throw `JOBS_FENCED_OUT` and nothing else happens. */
    async process(job: ClaimedJob): Promise<void> {
        await this.@@stepCamel@@Step.run(job)
    }
}
