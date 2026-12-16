import { ATTEMPTS, BACKOFF_MS, jobNameOf } from "./queue.policy"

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

    it("uses the queue name as the BullMQ job name", () => {
        expect(jobNameOf("orders")).toBe("orders")
    })
})
