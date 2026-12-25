import { Test } from "@nestjs/testing"
import { FakeClock, fakeTransaction, mockEntityManager, type MockEntityManager } from "@starci/jest-preset"
import { CLOCK } from "@modules/platform/clock"
import { JobsError, JobsErrorCode } from "./errors/jobs.error"
import { JobClosureService, type ClosedJob } from "./job-closure.service"
import { JOBS_MANAGERS, JOBS_OPTIONS } from "./jobs.decorators"

const AT = "2026-02-03T04:05:06.000Z"
const CLOSE_SENT = 'SELECT * FROM "shop_jobs"."queue_close_sent"($1)'
const closed: ClosedJob = { id: "row-1", queue: "mail", createdAt: new Date(AT), belongs: { orderId: "order-1" } }

const build = async (managers: ReadonlyArray<MockEntityManager>) => {
    const moduleRef = await Test.createTestingModule({
        providers: [
            JobClosureService,
            { provide: JOBS_MANAGERS, useValue: [...managers] },
            { provide: JOBS_OPTIONS, useValue: { schema: "shop_jobs" } },
            { provide: CLOCK, useValue: new FakeClock(AT) },
        ],
    }).compile()
    return moduleRef.get(JobClosureService)
}

describe("JobClosureService", () => {
    it("closes the jobs that were handed over, reports them and commits", async () => {
        const tx = fakeTransaction(mockEntityManager({ query: [CLOSE_SENT, [closed]] }))
        const reported: Array<ClosedJob> = []

        await expect((await build([tx.em])).closeSent((jobs) => reported.push(...jobs))).resolves.toBe(1)

        expect(tx.em.query).toHaveBeenCalledWith(CLOSE_SENT, [new Date(AT)])
        expect(reported).toEqual([closed])
        expect(tx.commits).toBe(1)
    })

    it("closes nothing when the report fails, so no closed job goes unseen", async () => {
        const tx = fakeTransaction(mockEntityManager({ query: [CLOSE_SENT, [closed]] }))
        const broken = new JobsError({ code: JobsErrorCode.WorkerLost })

        await expect(
            (await build([tx.em])).closeSent(() => {
                throw broken
            }),
        ).rejects.toBe(broken)

        expect(tx.commits).toBe(0)
        expect(tx.rollbacks).toBe(1)
    })

    it("refuses without a database", async () => {
        await expect((await build([])).closeSent(() => undefined)).rejects.toMatchObject({ code: JobsErrorCode.ConnectionMissing })
    })
})
