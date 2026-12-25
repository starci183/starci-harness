import assert from "node:assert/strict"
import { test } from "node:test"
import { classifyFailure } from "./index.ts"

class SampleError extends Error {
    readonly code: string

    constructor(code: string) {
        super(code)
        this.code = code
    }
}

const withCode = (code: string): Error => Object.assign(new Error(code), { code })

test("a failureClass the error carries wins, and a value that is no class is ignored", () => {
    assert.equal(classifyFailure(Object.assign(new Error("bad row"), { failureClass: "input" }), SampleError), "input")
    assert.equal(classifyFailure(Object.assign(new SampleError("SAMPLE_INPUT_INVALID"), { failureClass: "transient" }), SampleError), "transient")
    assert.equal(classifyFailure(Object.assign(new Error("odd"), { failureClass: "sometimes" }), SampleError), "code")
})

test("an error of the app's domain family is config when its code names a configuration or connection, else input", () => {
    assert.equal(classifyFailure(new SampleError("SAMPLE_INPUT_INVALID"), SampleError), "input")
    assert.equal(classifyFailure(new SampleError("SAMPLE_CONFIG_MISSING"), SampleError), "config")
    assert.equal(classifyFailure(new SampleError("SAMPLE_CONNECTION_REFUSED"), SampleError), "config")
})

test("a dropped connection, a timeout or a lock conflict is transient; any other failure is code", () => {
    for (const code of ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN", "EPIPE", "40001", "40P01", "57P01"]) assert.equal(classifyFailure(withCode(code), SampleError), "transient", code)
    assert.equal(classifyFailure(withCode("ENOENT"), SampleError), "code")
    assert.equal(classifyFailure(Object.assign(new Error("numeric"), { code: 40001 }), SampleError), "code", "a non-string code is no driver code")
    assert.equal(classifyFailure(new Error("boom"), SampleError), "code")
    assert.equal(classifyFailure("text", SampleError), "code")
    assert.equal(classifyFailure(null, SampleError), "code")
})

test("a database that cannot be reached is transient, by the SQLSTATE the server sent", () => {
    for (const code of ["08000", "08001", "08003", "08004", "08006", "53200", "53300", "57014", "57P01", "57P02", "57P03"]) assert.equal(classifyFailure(withCode(code), SampleError), "transient", code)
    for (const code of ["08P01", "42883", "23505", "22P02"]) assert.equal(classifyFailure(withCode(code), SampleError), "code", code)
})

test("a host that is gone or cannot be reached is transient: a stopped container leaves no name and no route behind", () => {
    for (const code of ["ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "ECONNABORTED"]) assert.equal(classifyFailure(withCode(code), SampleError), "transient", code)
})

test("a connection the driver itself reports as gone carries no code and is known by the driver's own sentence, whole", () => {
    const texts = [
        "Connection terminated",
        "Connection terminated unexpectedly",
        "Connection terminated due to connection timeout",
        "timeout expired",
        "timeout exceeded when trying to connect",
        "Query read timeout",
        "Client has encountered a connection error and is not queryable",
        "Client was closed and is not queryable",
    ]
    for (const text of texts) assert.equal(classifyFailure(new Error(text), SampleError), "transient", text)
    assert.equal(classifyFailure(new Error("the report says: Connection terminated"), SampleError), "code", "a text that only quotes the sentence")
    assert.equal(classifyFailure(Object.assign(new Error("Connection terminated"), { code: "42601" }), SampleError), "code", "a code decides before the text")
    assert.equal(classifyFailure(new SampleError("Connection terminated"), SampleError), "input", "an error of the app is judged by its own family")
})

test("a query error is judged by the driver error it wraps", () => {
    const wrapped = (driverError: unknown): Error => Object.assign(new Error("Error: the query failed"), { query: "select 1", driverError })
    assert.equal(classifyFailure(wrapped(new Error("Connection terminated unexpectedly")), SampleError), "transient")
    assert.equal(classifyFailure(wrapped(withCode("57P03")), SampleError), "transient")
    assert.equal(classifyFailure(wrapped(withCode("42883")), SampleError), "code")
    assert.equal(classifyFailure(wrapped(null), SampleError), "code")
})

/** An error as Node's `fetch` throws it: the outer one says nothing, its cause does. */
const fetchFailed = (cause: unknown): TypeError => new TypeError("fetch failed", { cause })

test("a call that failed for a moment is transient, though the client keeps the reason in the cause", () => {
    for (const code of ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "EPIPE", "ECONNABORTED", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET"]) {
        assert.equal(classifyFailure(fetchFailed(withCode(code)), SampleError), "transient", code)
        assert.equal(classifyFailure(new Error("the export failed", { cause: fetchFailed(withCode(code)) }), SampleError), "transient", `${code}, two deep`)
    }
    assert.equal(classifyFailure(new DOMException("The operation was aborted due to timeout", "TimeoutError"), SampleError), "transient")
    assert.equal(classifyFailure(new Error("no answer", { cause: new DOMException("late", "TimeoutError") }), SampleError), "transient")
    assert.equal(classifyFailure(new DOMException("This operation was aborted", "AbortError"), SampleError), "code", "somebody gave up on purpose")
})

test("a cause that no later try outlives leaves the failure a defect", () => {
    for (const code of ["ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "ERR_TLS_CERT_ALTNAME_INVALID", "ERR_INVALID_URL", "UND_ERR_INVALID_ARG", "40001"]) {
        assert.equal(classifyFailure(fetchFailed(withCode(code)), SampleError), "code", code)
    }
    assert.equal(classifyFailure(fetchFailed(undefined), SampleError), "code")
    assert.equal(classifyFailure(fetchFailed("ECONNREFUSED"), SampleError), "code", "a text is no error")
})

test("of a host with several addresses one that failed for a moment is enough", () => {
    const tried = (...codes: string[]): AggregateError => new AggregateError(codes.map(withCode), "")
    assert.equal(classifyFailure(fetchFailed(tried("ENETUNREACH", "ECONNREFUSED")), SampleError), "transient")
    assert.equal(classifyFailure(tried("ENETUNREACH", "ETIMEDOUT"), SampleError), "transient")
    assert.equal(classifyFailure(fetchFailed(tried("ENETUNREACH", "ENOTFOUND")), SampleError), "code")
})

test("the word of an owner counts before any cause, on the error and on the way down", () => {
    const refused = withCode("ECONNREFUSED")
    assert.equal(classifyFailure(Object.assign(fetchFailed(refused), { failureClass: "input" }), SampleError), "input")
    assert.equal(classifyFailure(Object.assign(new SampleError("SAMPLE_INPUT_INVALID"), { cause: fetchFailed(refused) }), SampleError), "input")
    assert.equal(classifyFailure(Object.assign(new SampleError("SAMPLE_CONFIG_MISSING"), { cause: refused }), SampleError), "config")
    // what lies below an owner's error is that owner's to judge: the class stays what it is without a look at the causes
    assert.equal(classifyFailure(new Error("outer", { cause: Object.assign(new SampleError("SAMPLE_INPUT_INVALID"), { cause: refused }) }), SampleError), "code")
    assert.equal(classifyFailure(new Error("outer", { cause: Object.assign(fetchFailed(refused), { failureClass: "input" }) }), SampleError), "code")
})

test("causes that lead back to themselves, or go on for ever, end", () => {
    const first = new Error("first")
    const second = new Error("second", { cause: first })
    first.cause = second
    assert.equal(classifyFailure(first, SampleError), "code")
    const deep = Array.from({ length: 1000 }).reduce<Error>((cause) => new Error("deeper", { cause }), withCode("ECONNREFUSED"))
    assert.equal(classifyFailure(deep, SampleError), "code")
    const self = new AggregateError([], "itself")
    self.errors.push(self, withCode("ECONNRESET"))
    assert.equal(classifyFailure(self, SampleError), "transient")
})
