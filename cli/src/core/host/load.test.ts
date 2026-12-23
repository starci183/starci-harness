import assert from "node:assert/strict"
import test from "node:test"
import { headTurn, idleServer } from "./load.js"

void test("host load names a server that served nothing for the limit, and nothing else", () => {
    const at = Date.parse("2026-12-24T02:00:00Z")
    const server = { workedAt: "2026-12-24T01:30:00Z", label: "slot run shoot: npx next dev", pid: 7, weight: 2559, cwd: "/lane/fe" }
    assert.equal(idleServer(server, 20, at), "idle server: slot run shoot: npx next dev (pid 7, /lane/fe) served nothing for 30m and holds 2559 MiB and its slot; its lane can stop it")
    assert.equal(idleServer({ ...server, workedAt: "2026-12-24T01:45:00Z" }, 20, at), undefined)
    assert.equal(idleServer({ ...server, workedAt: null }, 20, at), undefined, "a command that is no server")
})

void test("the status names what holds the head, never a start that does not come", () => {
    assert.equal(headTurn({ admits: false, reason: "0 of 65536 MiB in use; big needs 24576 MiB" }), "0 of 65536 MiB in use; big needs 24576 MiB")
    assert.equal(headTurn({ admits: true, reason: "" }), "admitted at its next poll")
})
