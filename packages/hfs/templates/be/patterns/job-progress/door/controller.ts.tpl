import { Controller, Query, Sse } from "@nestjs/common"
import type { Observable } from "rxjs"
import { CurrentPrincipal } from "@modules/domain/identity"
import { FollowsJobs, rootsOf } from "@modules/domain/job-follow"
import type { Principal } from "@modules/platform/cqrs"
import { InjectJobFollow, type JobFollow, type JobFollowMessage } from "@modules/platform/jobs"

@Controller("jobs")
/** The one door through which a client follows jobs. Who may follow what is the word of `JobFollowAccessService`. */
export class JobProgressController {
    constructor(@InjectJobFollow() private readonly jobs: JobFollow) {}

    /**
     * Server-sent events on `GET /jobs/stream?roots=<id>,<id>` (20 at most): `event: snapshot` first with where every job of those chains stands, then `event: job` for each change and
     * `event: beat` when nothing did for a while. A frame carries ids, keys, numbers and times only. The stream ends when the caller may follow no more.
     */
    @FollowsJobs()
    @Sse("stream")
    stream(@CurrentPrincipal() principal: Principal, @Query("roots") roots: unknown): Promise<Observable<JobFollowMessage>> {
        return this.jobs.follow({ caller: principal, principalId: principal.id, roots: rootsOf(roots) })
    }
}
