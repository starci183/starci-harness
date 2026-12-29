import assert from "node:assert/strict"
import test from "node:test"
import { coverageExclusions } from "./sonar-scope.js"

void test("declarative test YAML adds no exclusions to an app's managed coverage block", () => {
    const base = { profiles: ["be"], tracked: "tracked", coverage: "none" }
    const slots = [
        { ...base, id: "logic", coverage: "required", path: "src/logic/" },
        { ...base, id: "test", path: "src/tests/<area>/*.spec.ts" },
        { ...base, id: "config", path: "config.yaml" },
        { ...base, id: "data", path: "src/tests/<area>/index.{yaml,yml}" },
    ]
    const manifest = { slots, be: { suffixes: ["service"], logicRoles: ["service"] } }
    assert.deepEqual(coverageExclusions(manifest, { sides: ["be"], providers: [] }), ["be/config.yaml", "be/src/tests/*/*.spec.ts"])
})
