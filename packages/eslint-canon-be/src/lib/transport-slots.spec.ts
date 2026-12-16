import assert from "node:assert/strict"
import test from "node:test"
import { isHttpServingApp, servesRest } from "./transport-slots.ts"

test("isHttpServingApp: api apps and server apps declaring http or graphql serve HTTP; worker, cli and non-HTTP server apps do not", () => {
    assert.equal(isHttpServingApp({ kind: "api" }), true)
    assert.equal(isHttpServingApp({ kind: "server", transports: ["http"] }), true)
    assert.equal(isHttpServingApp({ kind: "server", transports: ["graphql", "queue"] }), true)
    assert.equal(isHttpServingApp({ kind: "server", transports: ["queue", "message"] }), false)
    assert.equal(isHttpServingApp({ kind: "server" }), false)
    assert.equal(isHttpServingApp({ kind: "worker" }), false)
    assert.equal(isHttpServingApp({ kind: "cli" }), false)
})

test("servesRest: considers api apps and HTTP-serving server apps", () => {
    assert.equal(servesRest([{ kind: "api", contract: "rest" }]), true)
    assert.equal(servesRest([{ kind: "server", transports: ["http", "queue"], contract: "rest" }]), true)
    assert.equal(servesRest([{ kind: "server", transports: ["graphql"], contract: "graphql" }]), false)
    assert.equal(servesRest([{ kind: "server", transports: ["queue", "message"], contract: "rest" }]), false)
    assert.equal(servesRest([{ kind: "api", contract: "rest" }, { kind: "server", transports: ["http"] }]), false)
    assert.equal(servesRest([{ kind: "api", contract: "rest" }, { kind: "server", transports: ["queue"] }]), true)
})
