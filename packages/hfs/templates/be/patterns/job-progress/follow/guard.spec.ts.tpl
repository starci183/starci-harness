import type { ExecutionContext } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { mock } from "@starci/jest-preset"
import type { Request } from "express"
import type { Principal } from "@modules/platform/cqrs"
import type { JobFollow } from "@modules/platform/jobs"
import { rootsOf } from "./job-follow-roots.policy"
import { FollowsJobs } from "./job-follow.decorators"
import { JobFollowGuard } from "./job-follow.guard"

const principal: Principal = { id: "user-1", role: "authenticated" }

class Door {
    @FollowsJobs()
    stream(): void {}

    other(): void {}
}

/** The slice of the request the guard reads; an absent principal is an explicit undefined, never a mock function. */
interface GuardRequest {
    query: Request["query"]
    principal: Principal | undefined
}

const build = async () => {
    const jobs = mock<JobFollow>()
    jobs.assertMayFollow.mockResolvedValue(undefined)
    const moduleRef = await Test.createTestingModule({ providers: [JobFollowGuard] })
        .useMocker(() => jobs)
        .compile()
    return { guard: moduleRef.get(JobFollowGuard), jobs }
}

const contextOf = (handler: () => void, caller: Principal | undefined) => {
    const http = mock<ReturnType<ExecutionContext["switchToHttp"]>>()
    http.getRequest.mockReturnValue(mock<GuardRequest>({ query: { roots: "a,b" }, principal: caller }))
    const context = mock<ExecutionContext>()
    context.getHandler.mockReturnValue(handler)
    context.getClass.mockReturnValue(Door)
    context.getType.mockReturnValue("http")
    context.switchToHttp.mockReturnValue(http)
    return context
}

describe("JobFollowGuard", () => {
    it("asks for the caller and the roots before the door runs", async () => {
        const { guard, jobs } = await build()

        await expect(guard.canActivate(contextOf(Door.prototype.stream, principal))).resolves.toBe(true)

        expect(jobs.assertMayFollow).toHaveBeenCalledWith({ caller: principal, principalId: "user-1", roots: ["a", "b"] })
    })

    it("passes the refusal of the follow service on", async () => {
        const { guard, jobs } = await build()
        const refused = new Error("JOBS_FOLLOW_REFUSED")
        jobs.assertMayFollow.mockRejectedValue(refused)

        await expect(guard.canActivate(contextOf(Door.prototype.stream, principal))).rejects.toBe(refused)
    })

    it("refuses a caller who is not signed in", async () => {
        const { guard, jobs } = await build()

        await expect(guard.canActivate(contextOf(Door.prototype.stream, undefined))).resolves.toBe(false)

        expect(jobs.assertMayFollow).not.toHaveBeenCalled()
    })

    it("leaves a door that follows no jobs alone", async () => {
        const { guard, jobs } = await build()

        await expect(guard.canActivate(contextOf(Door.prototype.other, undefined))).resolves.toBe(true)

        expect(jobs.assertMayFollow).not.toHaveBeenCalled()
    })

    it("reads the roots in both forms, each once", () => {
        expect(rootsOf("a, b,a,")).toEqual(["a", "b"])
        expect(rootsOf(["a", "b,c"])).toEqual(["a", "b", "c"])
        expect(rootsOf(undefined)).toEqual([])
    })
})
