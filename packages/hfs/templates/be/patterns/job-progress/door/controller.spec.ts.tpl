import { Test } from "@nestjs/testing"
import { mock } from "@starci/jest-preset"
import { of } from "rxjs"
import type { Principal } from "@modules/platform/cqrs"
import type { JobFollow } from "@modules/platform/jobs"
import { JobProgressController } from "./job-progress.controller"

describe("JobProgressController", () => {
    it("follows the roots asked for, of the caller itself", async () => {
        const messages = of({ type: "beat" as const, data: {} })
        const jobs = mock<JobFollow>()
        jobs.follow.mockResolvedValue(messages)
        const moduleRef = await Test.createTestingModule({ controllers: [JobProgressController] })
            .useMocker(() => jobs)
            .compile()
        const principal: Principal = { id: "user-1", role: "authenticated" }

        await expect(moduleRef.get(JobProgressController).stream(principal, "a,b")).resolves.toBe(messages)

        expect(jobs.follow).toHaveBeenCalledWith({ caller: principal, principalId: "user-1", roots: ["a", "b"] })
    })
})
