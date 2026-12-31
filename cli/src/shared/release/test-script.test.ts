import assert from "node:assert/strict"
import test from "node:test"
import { MOST_CHARS } from "./read-names.js"
import { ciTests, specsOf, splitTest, testCommands } from "./test-script.js"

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

const DIR = "packages/a"
const DEALING = { typecheck: "tsc", test: 'npm run typecheck && node scripts/node-test.mjs "**/*.spec.mts"' }
const LIGHT = [`${DIR}/a.spec.mts`, `${DIR}/b.spec.mts`]
const HEAVY = [1, 2, 3, 4, 5, 6, 7].map((at) => `${DIR}/h${String(at)}.heavy.spec.mts`)
const RUN = 'node scripts/node-test.mjs "**/*.spec.mts"'
const many = (count: number): readonly string[] => Array.from({ length: count }, (_, at) => `${DIR}/m${String(at)}.spec.mts`)

void test("CI runs the spec files that moved, the heavy ones in jobs of their own, and npm test where a step has one verdict", () => {
    const all = ciTests(DEALING, DIR, [...LIGHT, ...HEAVY], undefined)
    assert.equal(all.test, `${RUN} --group light`)
    assert.deepEqual(all.parts.map((job) => job.part), ["heavy 1/6", "heavy 2/6", "heavy 3/6", "heavy 4/6", "heavy 5/6", "heavy 6/6"])
    assert.equal(all.parts[1]?.test, `${RUN} --group heavy --shard 2/6`)
    assert.deepEqual(ciTests(DEALING, DIR, [...LIGHT, ...HEAVY], [`${DIR}/b.spec.mts`]), { test: 'node scripts/node-test.mjs "b.spec.mts"', parts: [] })
    assert.deepEqual(ciTests(DEALING, DIR, [...LIGHT, ...HEAVY], [`${DIR}/h3.heavy.spec.mts`]), { test: "", parts: [{ part: "heavy 1/1", test: 'node scripts/node-test.mjs "h3.heavy.spec.mts" --shard 1/1' }] })
    assert.deepEqual(ciTests(DEALING, DIR, LIGHT, undefined), { test: "npm test", parts: [] }, "few light files and no heavy one")
    assert.deepEqual(ciTests({ ...DEALING, pretest: "node x.js" }, DIR, LIGHT, [`${DIR}/b.spec.mts`]), { test: "npm test", parts: [] }, "npm runs more around it")
    assert.deepEqual(ciTests({ test: "node --test" }, DIR, undefined, undefined), { test: "npm test", parts: [] }, "one verdict for all")
})

void test("the light spec files are dealt out in three parts at most, and no part is smaller than a machine is worth", () => {
    const whole = ciTests(DEALING, DIR, many(429), undefined)
    assert.equal(whole.test, "", "parts that take long are all jobs of their own")
    assert.deepEqual(whole.parts, [1, 2, 3].map((at) => ({ part: `light ${String(at)}/3`, test: `${RUN} --group light --shard ${String(at)}/3` })))
    assert.deepEqual([199, 200, 299, 300].map((count) => ciTests(DEALING, DIR, many(count), undefined).parts.length), [0, 2, 2, 3])
    assert.deepEqual(ciTests(DEALING, DIR, many(199), undefined), { test: "npm test", parts: [] })
    const moved = ciTests(DEALING, DIR, many(429), many(200))
    assert.deepEqual(moved.parts.map((job) => job.part), ["light 1/2", "light 2/2"])
    const first = moved.parts[0]?.test ?? ""
    assert.ok(first.startsWith('node scripts/node-test.mjs "m0.spec.mts" ') && first.endsWith(" --shard 1/2"), first.slice(-60))
    assert.deepEqual(ciTests({ test: 'node --test "**/*.spec.mts"' }, DIR, many(429), undefined), { test: "npm test", parts: [] }, "a runner that deals no parts")
})
