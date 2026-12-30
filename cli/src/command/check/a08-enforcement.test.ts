import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { markersIn } from "./markers.js"
import type { LooseningMarker } from "../../shared/config/policy.js"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

void test("cache-verify.yml triggers on lint-rule version bumps on main, never on a push of dev", () => {
    const workflow = readFileSync(resolve(REPO_ROOT, ".github", "workflows", "cache-verify.yml"), "utf8")
    assert.match(workflow, /^\s*push:\s*$/mu)
    assert.doesNotMatch(workflow, /^\s*-\s*dev\s*$/mu)
    assert.match(workflow, /^\s*-\s*main\s*$/mu)
    assert.match(workflow, /packages\/eslint-\*\/package\.json/u)
    assert.match(workflow, /packages\/stylelint-\*\/package\.json/u)
    assert.match(workflow, /packages\/hfs\/runtime\/knowledge\/hfs\/canon-pins\.yaml/u)
    assert.match(workflow, /contexts\/package\/stack\/pins\.yaml/u)
})

void test("markers.ts preserves the non-zero --max-warnings warning-budget check while allowing --max-warnings=0", () => {
    const banned = new Set<LooseningMarker>(["gate-widening"])
    const badEq = markersIn("shell", "npx eslint --max-warnings=5 src/\n", banned)
    assert.equal(badEq.length, 1)
    assert.deepEqual(
        badEq.map((hit) => [hit.marker, hit.label]),
        [["gate-widening", "a warning budget"]],
    )

    const badSpace = markersIn("shell", "npx eslint --max-warnings 1 src/\n", banned)
    assert.equal(badSpace.length, 1)
    assert.deepEqual(
        badSpace.map((hit) => hit.marker),
        ["gate-widening"],
    )

    const zeroEq = markersIn("shell", "npx eslint --max-warnings=0 src/\n", banned)
    assert.deepEqual(zeroEq, [])
})
