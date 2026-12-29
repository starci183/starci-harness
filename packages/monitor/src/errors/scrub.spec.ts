import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { scrubText } from "../index.ts"
import { accountIdOf, correlationIdOf, nameOf } from "./scrub.ts"

/** What must not be in the answer, by the text it came in. */
const GONE: readonly (readonly [what: string, text: string, secret: string])[] = [
    ["an e-mail", "no user lan.nguyen+a@example.com here", "lan.nguyen"],
    ["an e-mail in another script", "no user nguyễn.lan@thư.vn here", "nguyễn"],
    ["an encoded e-mail", "GET /u/lan%40example.com failed", "lan"],
    ["an e-mail in full-width letters", "no user lan＠example.com", "lan"],
    ["an e-mail split by an invisible character", "no user lan\u200b@example.com", "lan"],
    ["a mobile number", "cannot reach 0912 345 678", "345"],
    ["a number with a country code", "cannot reach +84 (0)91-234-5678", "234"],
    ["a number glued to a word", "user0912345678 is gone", "0912345678"],
    ["a citizen's number", "id 079203001234 is taken", "079203001234"],
    ["a password in JSON", "bad body {\"password\":\"hu nter\\\"2\",\"a\":1}", "nter"],
    ["a password cut off", "bad body {\"password\":\"hunter two", "two"],
    ["a token in a form", "refresh_token=abc.def&x=1", "abc"],
    ["a bearer", "sent Authorization: Bearer abcdef123", "abcdef123"],
    ["a JWT", "bad eyJhbGciOi.eyJzdWIi.c2ln", "eyJzdWIi"],
    ["the user of a URL", "cannot open postgres://app:s3cret@db:5432/x", "s3cret"],
    ["a provider's key", "key sk-proj-abcdefgh1234 refused", "abcdefgh"],
    ["a cookie", "cookie: sid=12ab", "12ab"],
    ["a query string", "GET https://a.example/x?name=Lan&city=Hue failed", "Lan"],
    ["a name behind a credential in the query", "GET https://x.test/a?token=abc123&name=Lan&ward=Hue failed", "Lan"],
    ["a name behind a credential in the middle of the query", "GET /a?page=2&password=x1&name=Lan failed", "Lan"],
    ["a name behind a bracket in the query", "GET /a?ids=[1,2]&name=Lan failed", "Lan"],
    ["a name behind a key with brackets", "GET /a?filter[name]=Lan failed", "Lan"],
    ["a quoted credential behind a question mark", "bad input ?password=\"hu nter2\" refused", "nter2"],
    ["a name behind an apostrophe in the query", "GET /a?name=O'Brien&ward=Hue failed", "Hue"],
    ["an IPv4 address", "connect ECONNREFUSED 10.1.2.3:5432", "10.1.2.3"],
    ["an IPv6 address", "connect ECONNREFUSED 2001:db8:0:1::7 now", "2001"],
    ["the loopback", "connect ECONNREFUSED ::1 now", "::1"],
    ["a value Postgres repeats", "invalid input syntax for type uuid: \"Nguyen Van A\"", "Nguyen"],
    ["a key Postgres repeats", "Key (full_name)=(Nguyen Van A) already exists.", "Nguyen"],
    ["a row Postgres repeats", "Failing row contains (1, Nguyen Van A, null).", "Nguyen"],
    ["a body JSON.parse repeats", "Unexpected token 'N', ...\"name\": Nguyen Van A\"... is not valid JSON", "Van A"],
    ["a text of an object", "bad input {\"name\": \"Nguyen Van A\"}", "Nguyen"],
    ["a long secret", "signature AbCd1234AbCd1234AbCd1234AbCd1234AbCd1234AbCd refused", "AbCd1234"],
]

describe("scrubText", () => {
    for (const [what, text, secret] of GONE) {
        it(`takes out ${what}`, () => {
            const clean = scrubText(text)
            assert.ok(!clean.includes(secret), `${JSON.stringify(clean)} still holds it`)
        })
    }

    it("ends the query at the quote that closes the address", () => {
        assert.equal(scrubText("fetch('https://a.example/x?q=1') failed"), "fetch('https://a.example/x?[query]') failed")
    })

    it("leaves what tells a developer where to look", () => {
        for (const text of [
            "Cannot read properties of undefined (reading 'id')",
            "relation \"workflow_runs\" does not exist",
            "duplicate key value violates unique constraint \"uq_members_workspace_account\"",
            "Cannot find module '@starci/monitor@0.1.0'",
            "timeout exceeded when trying to connect after 5000 ms",
            "at 12:30:45 the lease was lost",
        ]) assert.equal(scrubText(text), text)
    })

    it("cuts a long text and does not grow slow on one made to be slow", () => {
        assert.equal(scrubText("a ".repeat(4000)).length, 1003)
        const started = performance.now()
        for (const piece of ["a", "a.", "1", "1-", "\"", ":", "(", "a@", "token", "0:", "://", "?a", "eyJaaaaa."]) scrubText(piece.repeat(4000))
        assert.ok(performance.now() - started < 1000)
    })
})

describe("the ids that may leave", () => {
    it("keeps an internal account id and drops what could be a person's", () => {
        assert.equal(accountIdOf("0f8fad5b-d9cb-469f-a165-70867728950e"), "0f8fad5b-d9cb-469f-a165-70867728950e")
        for (const value of ["0912345678", "091-234-5678", "lan@example.com", "Nguyen Van A", "", 42, undefined]) assert.equal(accountIdOf(value), undefined)
    })

    it("keeps a correlation id only when it is one", () => {
        assert.equal(correlationIdOf("req-7f3a"), "req-7f3a")
        for (const value of ["0912345678", "lan@example.com", "a b", "x".repeat(129)]) assert.equal(correlationIdOf(value), undefined)
    })

    it("keeps a name of the code", () => {
        assert.equal(nameOf("/workflows/:id"), "/workflows/:id")
        assert.equal(nameOf("Nguyen Van A"), "other")
    })
})
