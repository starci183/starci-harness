import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ApiException } from "@kubernetes/client-node"
import { isDomainError } from "@starci/common"
import { KUBERNETES_ERROR_CODES, KUBERNETES_ERROR_KINDS, KubernetesError, codeOfStatus, mapApiFailure, statusMessageOf } from "./errors.ts"
import { apiFailure } from "./fake-apis.spec.ts"

const scope = { operation: "jobs.read", sensitive: false, context: { name: "x" } }

describe("codeOfStatus", () => {
    it("maps each HTTP status the API answers to one code", () => {
        const expected: Readonly<Record<number, string>> = {
            400: "KUBERNETES_REJECTED",
            401: "KUBERNETES_FORBIDDEN",
            403: "KUBERNETES_FORBIDDEN",
            404: "KUBERNETES_NOT_FOUND",
            408: "KUBERNETES_TIMEOUT",
            409: "KUBERNETES_CONFLICT",
            410: "KUBERNETES_NOT_FOUND",
            422: "KUBERNETES_REJECTED",
            429: "KUBERNETES_RATE_LIMITED",
            500: "KUBERNETES_UNAVAILABLE",
            503: "KUBERNETES_UNAVAILABLE",
            504: "KUBERNETES_TIMEOUT",
            302: "KUBERNETES_UNKNOWN",
        }
        for (const [status, code] of Object.entries(expected)) assert.equal(codeOfStatus(Number(status)), code, status)
    })
})

describe("mapApiFailure", () => {
    it("maps an ApiException by status, with the Status message and the cause kept", () => {
        const cause = apiFailure(409, 'jobs.batch "x" already exists', "AlreadyExists")
        const error = mapApiFailure(cause, scope)
        assert.equal(error.code, KUBERNETES_ERROR_CODES.Conflict)
        assert.equal(error.kind, "conflict")
        assert.equal(error.status, 409)
        assert.equal(error.detail, 'jobs.batch "x" already exists')
        assert.equal(error.cause, cause)
        assert.deepEqual(error.context, { operation: "jobs.read", name: "x" })
    })

    it("reads the message from a parsed body, a text body and no body", () => {
        assert.equal(mapApiFailure(new ApiException<unknown>(422, "m", { message: "spec.template: Invalid value" }, {}), scope).detail, "spec.template: Invalid value")
        assert.equal(statusMessageOf("upstream connect error\n or disconnect"), "upstream connect error or disconnect")
        assert.equal(statusMessageOf(undefined), "")
        assert.equal(statusMessageOf('{"kind":"Status"}'), "")
    })

    it("maps network failures by their system code and anything else to KUBERNETES_UNKNOWN", () => {
        const refused = Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:443"), { code: "ECONNREFUSED" })
        assert.equal(mapApiFailure(refused, scope).code, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(mapApiFailure(Object.assign(new Error("t"), { code: "ETIMEDOUT" }), scope).code, KUBERNETES_ERROR_CODES.Timeout)
        assert.equal(mapApiFailure(Object.assign(new Error("odd"), { code: "EODD" }), scope).code, KUBERNETES_ERROR_CODES.Unknown)
        assert.equal(mapApiFailure(new Error("boom"), scope).kind, "internal")
    })

    it("passes a KubernetesError through as it is", () => {
        const own = new KubernetesError(KUBERNETES_ERROR_CODES.Off)
        assert.equal(mapApiFailure(own, scope), own)
    })

    it("keeps neither the cause nor the API's words of a Secret operation, which may echo a value", () => {
        const cause = new ApiException<string>(422, "HTTP-Code: 422 Body: {\"data\":{\"token\":\"c2VjcmV0\"}}", JSON.stringify({ message: 'Secret "s" is invalid: data[token]: c2VjcmV0' }), {})
        const error = mapApiFailure(cause, { operation: "secrets.upsert", sensitive: true, context: { name: "s" } })
        assert.equal(error.code, KUBERNETES_ERROR_CODES.Rejected)
        assert.equal(error.status, 422)
        assert.equal(error.cause, undefined)
        assert.equal(error.detail, "")
        assert.equal(JSON.stringify({ error, message: error.message, stack: error.stack, detail: error.detail, context: error.context }).includes("c2VjcmV0"), false)
        const network = mapApiFailure(Object.assign(new Error("reset"), { code: "ECONNRESET" }), { operation: "secrets.upsert", sensitive: true, context: {} })
        assert.equal(network.cause, undefined)
        assert.equal(network.detail, "")
    })
})

describe("KubernetesError", () => {
    it("is a DomainError of @starci/common whose message is its code", () => {
        const error = new KubernetesError("KUBERNETES_NOT_FOUND", { status: 404, detail: "gone", context: { name: "x" } })
        assert.ok(isDomainError(error))
        assert.equal(error.name, "KubernetesError")
        assert.equal(error.message, "KUBERNETES_NOT_FOUND")
        assert.equal(error.kind, "not-found")
        assert.equal(new KubernetesError("KUBERNETES_OFF").status, null)
    })

    it("travels every code as a kind", () => {
        assert.deepEqual(Object.keys(KUBERNETES_ERROR_KINDS).sort(), Object.values(KUBERNETES_ERROR_CODES).sort())
    })
})
