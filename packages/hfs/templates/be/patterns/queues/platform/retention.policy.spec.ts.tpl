import { brokerRetention, databaseRetention, retentionOf } from "./retention.policy"

describe("queue retention", () => {
    it("uses the same fallback for unlisted kinds and inherited properties", () => {
        const fallback = retentionOf("__proto__")
        expect(brokerRetention("__proto__")).toEqual({
            removeOnComplete: { age: fallback.completedSeconds },
            removeOnFail: { age: fallback.failedSeconds },
        })
        expect(databaseRetention).toContain(`"defaultDays":${fallback.doneDays}`)
    })
})
