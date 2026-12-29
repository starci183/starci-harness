import assert from "node:assert/strict"
import test from "node:test"
import { MOST_CHARS } from "./read-names.js"
import { specsOf, splitTest, testCommands } from "./test-script.js"

const scripts = (more: Readonly<Record<string, string>>): Readonly<Record<string, string>> => ({ typecheck: "tsc", lint: "eslint .", build: "tsc", ...more })
const SPECS = 'node --test "src/**/*.spec.ts"'

void test("a chain falls into the steps the gate has and the rest, and loses no part of itself", () => {
    const split = splitTest(scripts({ test: `npm run typecheck && npm run check:tones && npm run lint && npm run build && ${SPECS}` }))
    assert.deepEqual(split, { typecheck: true, lint: true, build: true, rest: `npm run check:tones && ${SPECS}`, specs: undefined })
    assert.equal(splitTest(scripts({ test: `npm run lint && ${SPECS}` }))?.specs, "src/**/*.spec.ts")
    assert.equal(splitTest({}), undefined)
})

void test("a script that is more than a chain, or names a step the package does not declare, stays whole", () => {
    for (const script of ["npm run typecheck; node x.js", "npm run lint || true", "npm run lint | tee log", "npm run lint & node x.js"]) {
        assert.deepEqual(splitTest(scripts({ test: script })), { typecheck: false, lint: false, build: false, rest: script })
    }
    assert.equal(splitTest({ test: "npm run lint && node x.js" })?.rest, "npm run lint && node x.js")
})

void test("a coverage floor judges all spec files together, so they have one verdict", () => {
    assert.equal(splitTest({ test: 'node --test --experimental-test-coverage --test-coverage-lines=90 "src/**/*.spec.ts"' })?.specs, undefined)
})

void test("the spec files are the tree's, the build's when they lie in dist", () => {
    const ids = new Map(["packages/a/src/b.spec.ts", "packages/a/src/deep/c.spec.ts", "packages/a/src/d.ts", "packages/ab/src/b.spec.ts"].map((path) => [path, "1"]))
    assert.deepEqual(specsOf("packages/a", { test: SPECS }, { ids }), ["packages/a/src/b.spec.ts", "packages/a/src/deep/c.spec.ts"])
    assert.deepEqual(specsOf("packages/a", { test: 'node scripts/node-test.mjs "src/*.spec.ts"' }, { ids }), ["packages/a/src/b.spec.ts"])
    assert.equal(specsOf("packages/a", { test: 'node --test "dist/**/*.spec.js"' }, { ids }), "built")
    assert.equal(specsOf("packages/a", { test: "node --test src/b.spec.ts" }, { ids }), undefined)
})

void test("a run of some spec files names each of them once, in as many commands as that takes, and none is cut in its note", () => {
    const split = splitTest({ test: SPECS })
    assert.ok(split !== undefined)
    assert.deepEqual(testCommands(split, "packages/a", ["packages/a/src/b.spec.ts"]), ['node --test "src/b.spec.ts"'])
    assert.deepEqual(testCommands(split, "packages/a", undefined), [SPECS])
    const many = Array.from({ length: 900 }, (_, index) => `src/${String(index)}.spec.ts`)
    const commands = testCommands(split, "packages/a", many.map((file) => `packages/a/${file}`))
    assert.ok(commands.length > 1)
    assert.deepEqual(commands.flatMap((command) => [...command.matchAll(/"([^"]+)"/gu)].map(([, name]) => name)), many)
    for (const command of commands) assert.ok(command.startsWith("node --test ") && command.length < MOST_CHARS - 1000, String(command.length))
})
