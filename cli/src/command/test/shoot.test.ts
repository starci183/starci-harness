import assert from "node:assert/strict"
import test from "node:test"
import { buildShootArgv, testShootVerb } from "./shoot.js"

void test("test shoot verb takes its capture command after --", () => {
    assert.deepEqual(testShootVerb.path, ["test", "shoot"])
    for (const flag of ["command", "port", "ready-url"]) assert.ok(flag in testShootVerb.flags, flag)
})

void test("buildShootArgv fills {port} and {url} in the command, and refuses no command", () => {
    const argv = buildShootArgv({ command: ["node", "scripts/capture.mjs", "--url", "{url}", "--port", "{port}"], port: 3560 })
    assert.deepEqual(argv, ["node", "scripts/capture.mjs", "--url", "http://localhost:3560", "--port", "3560"])
    assert.throws(() => buildShootArgv({ command: [] }), /no capture command passed/u)
})
