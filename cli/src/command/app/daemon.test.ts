import test from "node:test"
import assert from "node:assert/strict"
import { daemonAction } from "./daemon.js"

void test("daemon management recognizes its foreground worker and lifecycle operations", () => {
    assert.equal(daemonAction("serve"), "serve")
    assert.equal(daemonAction("stop"), "stop")
    assert.equal(daemonAction("restart"), "restart")
    assert.throws(() => daemonAction("status"))
    assert.throws(() => daemonAction(""))
})
