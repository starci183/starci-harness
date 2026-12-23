import { Test } from "@nestjs/testing"
import { FakeClock, mockEntityManager } from "@starci/jest-preset"
import { CLOCK } from "@modules/platform/clock"
import { databaseRetention } from "@modules/platform/queue"
import { JobsErrorCode } from "./errors/jobs.error"
import { JOBS_MANAGERS, JOBS_OPTIONS } from "./jobs.decorators"
import { JOBS_PRUNE_BATCH, JobPruneService } from "./job-prune.service"

const PRUNE_SQL = 'SELECT * FROM "shop_jobs"."job_prune_by_kind"($1, $2, $3)'
const AT = "2026-02-03T04:05:06.000Z"

const build = async (batches: ReadonlyArray<ReadonlyArray<object>>, withManager = true) => {
    const em = mockEntityManager()
    for (const rows of batches) em.query.mockResolvedValueOnce([...rows])
    const moduleRef = await Test.createTestingModule({
        providers: [
            JobPruneService,
            { provide: JOBS_MANAGERS, useValue: withManager ? [em] : [] },
            { provide: JOBS_OPTIONS, useValue: { schema: "shop_jobs" } },
            { provide: CLOCK, useValue: new FakeClock(AT) },
        ],
    }).compile()
    return { service: moduleRef.get(JobPruneService), em }
}

describe("JobPruneService", () => {
    it("stops after one batch when fewer than JOBS_PRUNE_BATCH jobs are deleted", async () => {
        const { service, em } = await build([[{ queue_rows: "12", job_rows: "12", effect_rows: "0" }]])

        const result = await service.prune()

        expect(result).toEqual({ queueRows: 12, jobRows: 12, effectRows: 0, batches: 1 })
        expect(em.query).toHaveBeenCalledTimes(1)
        expect(em.query).toHaveBeenCalledWith(PRUNE_SQL, [new Date(AT), JOBS_PRUNE_BATCH, databaseRetention])
    })

    it("continues across full batches until a partial batch finishes", async () => {
        const { service, em } = await build([
            [{ queue_rows: String(JOBS_PRUNE_BATCH), job_rows: String(JOBS_PRUNE_BATCH), effect_rows: "0" }],
            [{ queue_rows: "35", job_rows: "40", effect_rows: "2" }],
        ])

        const result = await service.prune()

        expect(result).toEqual({
            queueRows: JOBS_PRUNE_BATCH + 35,
            jobRows: JOBS_PRUNE_BATCH + 40,
            effectRows: 2,
            batches: 2,
        })
        expect(em.query).toHaveBeenCalledTimes(2)
    })

    it("stops at the configured batch ceiling", async () => {
        const full = [{ queue_rows: String(JOBS_PRUNE_BATCH), job_rows: String(JOBS_PRUNE_BATCH), effect_rows: "0" }]
        const { service, em } = await build([full, full])

        const result = await service.prune(2)

        expect(result.batches).toBe(2)
        expect(em.query).toHaveBeenCalledTimes(2)
    })

    it("throws ConnectionMissing when no manager is registered", async () => {
        const { service } = await build([], false)

        await expect(service.prune()).rejects.toMatchObject({ code: JobsErrorCode.ConnectionMissing })
    })
})
