import { Test } from "@nestjs/testing"
import { REDACTED, redactLogFields } from "./log-redaction.policy"

const LOG_REDACTION_POLICY: unique symbol = Symbol("logging.log-redaction")

/** The policy under test, resolved through a testing module as the unit spec standard asks. */
interface LogRedactionPolicy {
    readonly redactLogFields: typeof redactLogFields
}

const policy = async (): Promise<LogRedactionPolicy> => {
    const moduleRef = await Test.createTestingModule({
        providers: [{ provide: LOG_REDACTION_POLICY, useFactory: (): LogRedactionPolicy => ({ redactLogFields }) }],
    }).compile()
    return moduleRef.get<LogRedactionPolicy>(LOG_REDACTION_POLICY)
}

describe("redactLogFields", () => {
    let subject: LogRedactionPolicy

    beforeEach(async () => {
        subject = await policy()
    })

    it("masks a field whose name ends in a credential word, whatever its case and punctuation, and keeps the key", () => {
        const fields = { password: "p", webhookToken: "t", clientSecret: "s", "x-api-key": "k", Authorization: "a" }

        expect(subject.redactLogFields(fields)).toEqual({
            password: REDACTED,
            webhookToken: REDACTED,
            clientSecret: REDACTED,
            "x-api-key": REDACTED,
            Authorization: REDACTED,
        })
    })

    it("leaves a name that only holds such a word, and every plain value, as they are", () => {
        const at = new Date("2026-02-03T04:05:06.000Z")
        const fields = { tokenCount: 3, sessionId: "s-1", at, nothing: null, missing: undefined }

        expect(subject.redactLogFields(fields)).toEqual(fields)
        expect(subject.redactLogFields(fields).at).toBe(at)
    })

    it("masks inside nested objects and lists and changes nothing of what the caller passed", () => {
        const fields = { person: { id: "p-1", password: "p" }, calls: [{ cookie: "c", path: "/" }] }

        expect(subject.redactLogFields(fields)).toEqual({
            person: { id: "p-1", password: REDACTED },
            calls: [{ cookie: REDACTED, path: "/" }],
        })
        expect(fields.person.password).toBe("p")
    })

    it("writes the mark for an object or a list nested deeper than it walks", () => {
        const fields = { one: { two: { three: { four: { five: 5 } } } }, list: [[[["deep"]]]] }

        expect(subject.redactLogFields(fields)).toEqual({
            one: { two: { three: { four: REDACTED } } },
            list: [[[REDACTED]]],
        })
    })

    it("answers an empty record when the line has no fields", () => {
        expect(subject.redactLogFields(undefined)).toEqual({})
    })
})
