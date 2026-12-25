import {
    ATTEMPTS,
    BACKOFF_MS,
    FOLLOW_AFTER_MS,
    FOLLOW_EVERY_MS,
    MAX_STALLED,
    jobNameOf,
    outboxDeliveryId,
    outboxDeliveryOf,
    tickDeliveryId,
} from "./queue.policy"

describe("queue policy", () => {
    it("declares the retry and retention budget of every job", () => {
        expect({
            attempts: ATTEMPTS,
            backoffMs: BACKOFF_MS,
        }).toEqual({
            attempts: 5,
            backoffMs: 1000,
        })
    })

    it("lets BullMQ hand a job out again however often its worker stopped", () => {
        expect(MAX_STALLED).toBe(Number.MAX_SAFE_INTEGER)
    })

    it("asks for an open row again after two minutes, and looks every ten seconds", () => {
        expect([FOLLOW_AFTER_MS, FOLLOW_EVERY_MS]).toEqual([120_000, 10_000])
    })

    it("reads the outbox row and the resume from a delivery id, and writes the same id back", () => {
        const id = "0197a5c0-7c1e-7000-8000-00000000000a"

        expect(outboxDeliveryOf(id)).toEqual({ id, resumeCount: 0 })
        expect(outboxDeliveryOf(`${id}.r12`)).toEqual({ id, resumeCount: 12 })
        expect(outboxDeliveryId({ id, resumeCount: 0 })).toBe(id)
        expect(outboxDeliveryId({ id, resumeCount: 12 })).toBe(`${id}.r12`)
    })

    it.each(["", "repeat%3Asweep%3A1770091506000", "0197a5c0-7c1e-7000-8000-00000000000a.r", "0197a5c0-7c1e-7000-8000-00000000000a.r1.r2", "0197a5c0-7c1e-7000-8000-00000000000a:r1"])(
        "finds no outbox row behind %j",
        (id) => {
            expect(outboxDeliveryOf(id)).toBeNull()
        },
    )

    it("writes a tick id without a colon, and never two ticks alike", () => {
        const ids = ["repeat:sweep:1770091506000", "repeat:a:b:1", "repeat:a%3Ab:1"].map(tickDeliveryId)

        expect(ids[0]).toBe("repeat%3Asweep%3A1770091506000")
        expect(ids.filter((id) => id.includes(":"))).toEqual([])
        expect(new Set(ids).size).toBe(3)
    })

    it("uses the queue name as the BullMQ job name", () => {
        expect(jobNameOf("orders")).toBe("orders")
    })
})
