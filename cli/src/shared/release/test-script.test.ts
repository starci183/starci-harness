import assert from "node:assert/strict"
import test from "node:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { ciTests, packageJob, specsOf, splitTest } from "./test-script.js"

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

void test("the spec files are the checkout's, the build's when they lie in dist", (t) => {
    const root = mkdtempSync(join(tmpdir(), "starci-specs-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    for (const path of ["packages/a/src/b.spec.ts", "packages/a/src/deep/c.spec.ts", "packages/a/src/d.ts", "packages/a/templates/src/e.spec.ts", "packages/ab/src/b.spec.ts"]) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), "1")
    }
    assert.deepEqual(specsOf(root, "packages/a", { test: SPECS }), ["packages/a/src/b.spec.ts", "packages/a/src/deep/c.spec.ts"])
    assert.deepEqual(specsOf(root, "packages/a", { test: 'node scripts/node-test.mjs "src/*.spec.ts"' }), ["packages/a/src/b.spec.ts"])
    assert.equal(specsOf(root, "packages/a", { test: 'node --test "dist/**/*.spec.js"' }), "built")
    assert.equal(specsOf(root, "packages/a", { test: "node --test src/b.spec.ts" }), undefined)
})

const DIR = "packages/a"
const DEALING = { typecheck: "tsc", test: 'npm run typecheck && node scripts/node-test.mjs "**/*.spec.mts"' }
const LIGHT = [`${DIR}/a.spec.mts`, `${DIR}/b.spec.mts`]
const HEAVY = [1, 2, 3, 4, 5, 6, 7].map((at) => `${DIR}/h${String(at)}.heavy.spec.mts`)
const RUN = 'node scripts/node-test.mjs "**/*.spec.mts"'
const many = (count: number): readonly string[] => Array.from({ length: count }, (_, at) => `${DIR}/m${String(at)}.spec.mts`)

void test("CI runs the heavy spec files in jobs of their own, and npm test where a step has one verdict", () => {
    const all = ciTests(DEALING, [...LIGHT, ...HEAVY])
    assert.equal(all.test, `${RUN} --group light`)
    assert.deepEqual(all.parts.map((job) => job.part), ["heavy 1/6", "heavy 2/6", "heavy 3/6", "heavy 4/6", "heavy 5/6", "heavy 6/6"])
    assert.equal(all.parts[1]?.test, `${RUN} --group heavy --shard 2/6`)
    assert.deepEqual(ciTests(DEALING, LIGHT), { test: "npm test", parts: [] }, "few light files and no heavy one")
    assert.deepEqual(ciTests({ ...DEALING, pretest: "node x.js" }, [...LIGHT, ...HEAVY]), { test: "npm test", parts: [] }, "npm runs more around it")
    assert.deepEqual(ciTests({ test: "node --test" }, undefined), { test: "npm test", parts: [] }, "one verdict for all")
})

void test("the light spec files are dealt out in three parts at most, and no part is smaller than a machine is worth", () => {
    const whole = ciTests(DEALING, many(429))
    assert.equal(whole.test, "", "parts that take long are all jobs of their own")
    assert.deepEqual(whole.parts, [1, 2, 3].map((at) => ({ part: `light ${String(at)}/3`, test: `${RUN} --group light --shard ${String(at)}/3` })))
    assert.deepEqual([199, 200, 299, 300].map((count) => ciTests(DEALING, many(count)).parts.length), [0, 2, 2, 3])
    assert.deepEqual(ciTests({ test: 'node --test "**/*.spec.mts"' }, many(429)), { test: "npm test", parts: [] }, "a runner that deals no parts")
})

void test("a package job takes declarations, types, lint and its specs; none where npm test is those steps alone", () => {
    assert.deepEqual(packageJob(scripts({ test: `npm run lint && ${SPECS}` }), "npm test"), { steps: "declarations types lint", test: "npm test" })
    assert.deepEqual(packageJob(scripts({ test: "npm run typecheck && npm run lint" }), "npm test"), { steps: "declarations types lint", test: "" })
})
