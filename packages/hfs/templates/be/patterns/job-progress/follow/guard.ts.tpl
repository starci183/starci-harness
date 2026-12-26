import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common"
import type { Reflector } from "@nestjs/core"
import { InjectReflector } from "@modules/platform/composition"
import { requestOf } from "@modules/platform/http-security"
import { InjectJobFollow, type JobFollow } from "@modules/platform/jobs"
import { rootsOf } from "./job-follow-roots.policy"
import { FOLLOWS_JOBS_KEY } from "./job-follow.decorators"

@Injectable()
/**
 * Refuses a follower before the stream begins: a refusal from inside the stream would answer 200 and the client would come back for ever. Registered once as an `APP_GUARD`, after
 * the app's `AuthGuard`; a route without the mark passes untouched.
 */
export class JobFollowGuard implements CanActivate {
    constructor(
        @InjectReflector() private readonly reflector: Reflector,
        @InjectJobFollow() private readonly jobs: JobFollow,
    ) {}

    /** Admits a route that follows no jobs, and a signed-in caller who may follow what it asked for. */
    async canActivate(context: ExecutionContext): Promise<boolean> {
        if (this.reflector.getAllAndOverride<boolean | undefined>(FOLLOWS_JOBS_KEY, [context.getHandler(), context.getClass()]) !== true) return true
        const request = requestOf(context)
        if (request.principal === undefined) return false
        await this.jobs.assertMayFollow({ caller: request.principal, principalId: request.principal.id, roots: rootsOf(request.query["roots"]) })
        return true
    }
}
