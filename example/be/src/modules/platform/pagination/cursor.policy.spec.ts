import { Test } from "@nestjs/testing"
import { decodeCursor, encodeCursor, MAX_CURSOR_LENGTH } from "./cursor.policy"

const SUBJECT = Symbol("pagination.cursor")
const SCOPE = "tasks:owner"
const POSITION = { createdAt: new Date("2026-01-01T12:00:00.001Z"), id: "a6309233-c4be-4987-901a-0474c7ffc886" }

const cursorPolicy = () => ({ encodeCursor, decodeCursor })

const build = async () => {
    const moduleRef = await Test.createTestingModule({
        providers: [{ provide: SUBJECT, useFactory: cursorPolicy }],
    }).compile()
    return moduleRef.get<ReturnType<typeof cursorPolicy>>(SUBJECT)
}

describe("Cursor policy", () => {
    describe("encodeCursor", () => {
        it("round trips both keys at millisecond precision without including the owner", async () => {
            const policy = await build()
            const cursor = policy.encodeCursor(SCOPE, POSITION)

            expect(policy.decodeCursor(SCOPE, cursor)).toEqual(POSITION)
            expect(Buffer.from(cursor, "base64url").toString()).not.toContain(SCOPE)
        })
    })

    describe("decodeCursor", () => {
        it("rejects the same keys from another list or owner", async () => {
            const policy = await build()
            const cursor = policy.encodeCursor(SCOPE, POSITION)

            expect(policy.decodeCursor("tasks:other", cursor)).toBeNull()
            expect(policy.decodeCursor("other:owner", cursor)).toBeNull()
            expect(policy.decodeCursor(SCOPE, cursor + "=")).toBeNull()
        })

        it("rejects invalid keys and malformed or oversized input", async () => {
            const policy = await build()
            const invalidDate = Buffer.from("not-a-date|" + POSITION.id).toString("base64url")

            expect(policy.decodeCursor(SCOPE, "")).toBeNull()
            expect(policy.decodeCursor(SCOPE, "a".repeat(MAX_CURSOR_LENGTH + 1))).toBeNull()
            expect(policy.decodeCursor(SCOPE, invalidDate)).toBeNull()
            expect(policy.decodeCursor(SCOPE, policy.encodeCursor(SCOPE, { ...POSITION, id: "bad" }))).toBeNull()
        })
    })
})
