import { Test } from "@nestjs/testing"
import { JobFollowAccessService } from "./job-follow-access.service"

const ask = async (caller: object): Promise<boolean> => {
    const moduleRef = await Test.createTestingModule({ providers: [JobFollowAccessService] }).compile()
    return moduleRef.get(JobFollowAccessService).mayFollow({ caller, principalId: "user-1", roots: ["a"] })
}

describe("JobFollowAccessService", () => {
    it("lets a caller follow its own jobs", async () => {
        await expect(ask({ id: "user-1" })).resolves.toBe(true)
    })

    it("refuses anybody else, and a caller with no id", async () => {
        await expect(ask({ id: "user-2" })).resolves.toBe(false)
        await expect(ask({})).resolves.toBe(false)
    })
})
