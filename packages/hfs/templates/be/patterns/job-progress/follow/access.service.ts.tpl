import { Injectable } from "@nestjs/common"
import type { JobFollowAccess, JobFollowRequest } from "@modules/platform/jobs"

@Injectable()
/**
 * Who may follow jobs, asked before a stream opens and again while it is open. As generated a caller follows its own jobs only; the reads are filtered by `principalId` in the database,
 * so a root of somebody else answers nothing. An app whose jobs run for a tenant says here who belongs to it, and answers false for everybody else.
 */
export class JobFollowAccessService implements JobFollowAccess {
    /** True only for a caller whose id is the principal the jobs run for. */
    mayFollow({ caller, principalId }: JobFollowRequest): Promise<boolean> {
        return Promise.resolve("id" in caller && caller.id === principalId)
    }
}
