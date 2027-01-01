import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { appRepo, FILES } from "../test/helpers/structure-fixture.mts"
import { installJest, jestSaying, type Said } from "../test/fixtures/jest-double.mts"
import type { HeavyNodeRequest } from "../runtime/scripts/api/node/run-node.mjs"
import type { SpecIndex } from "../check/related-specs.mjs"
import { checkProgramFiles } from "./check-files-programs.mjs"

/** A file check of `files` in an app whose specs load what `closures` says and whose Jest answers `said`. */
function input(repoRoot: string, files: string[], closures: Record<string, readonly string[]>, said: Said) {
    installJest(repoRoot)
    const asked: HeavyNodeRequest[] = []
    const index: SpecIndex = { specs: Object.keys(closures), closureOf: spec => closures[spec] ?? [] }
    const request = { repoRoot, files, tracked: [...Object.keys(FILES), ...index.specs], env: process.env, gate: "test" as const, execute: jestSaying(repoRoot, said, asked),
        run: () => { throw new Error("a file check must not launch a build") }, explain: () => undefined }
    const check = (more: { files?: string[]; coverageDirectory?: string } = {}) => checkProgramFiles({ ...request, ...more }, () => Promise.resolve(index))
    /** The specs each run was given, from the back end. */
    const chosen = () => asked.map(({ args }) => args.slice(args.indexOf("--runTestsByPath") + 1))
    return { asked, check, chosen }
}

const a = "be/src/a.spec.ts", b = "be/src/b.spec.ts", c = "be/src/c.spec.ts"

test("test runs the chosen spec and transitive readers, and reports failed and missing outcomes", async t => {
    const cwd = appRepo(t)
    const { asked, check, chosen } = input(cwd, [a, "be/src/notes.ts"], { [a]: [], [b]: ["be/src/notes.ts"], [c]: [] }, { specs: { [b]: { status: "failed" } } })
    const result = await check()
    assert.deepEqual(chosen(), [["src/a.spec.ts", "src/b.spec.ts"]])
    assert.deepEqual(result.expanded, [b])
    assert.equal(result.checked, 2)
    assert.deepEqual(result.findings.map(item => [item.path, item.message]), [[a, `${a} did not report a result.`], [b, `${b} failed.`]])
    const report = asked[0]?.args[(asked[0]?.args.indexOf("--outputFile") ?? 0) + 1]
    assert.equal(fs.existsSync(path.dirname(report as string)), false)
    assert.equal(fs.existsSync(path.join(cwd, "be/coverage")), false)
    const empty = await check({ files: ["README.md"] })
    assert.equal(empty.checked, 0)
    assert.equal(asked.length, 1)
})

test("selected unit checks omit instrumentation unless a coverage consumer asks for it, whose folder then holds the lcov", async t => {
    const cwd = appRepo(t)
    const own = "be/src/notes.spec.ts", consumer = "be/src/consumer.spec.ts", coverageDirectory = path.join(cwd, "scratch")
    const { asked, check } = input(cwd, ["be/src/notes.ts"], { [own]: [], [consumer]: ["be/src/notes.ts"] }, { specs: { [own]: { status: "passed" }, [consumer]: { status: "passed" } } })
    for (const options of [{}, { coverageDirectory }]) {
        const checked = await check(options)
        assert.deepEqual([checked.checked, checked.findings], [2, []], "the consumer loads the source too, coverage or not")
    }
    assert.deepEqual(asked.map(({ args, workers }) => [args.includes("--coverage"), workers]), [[false, 1], [true, 1]])
    assert.equal(fs.readFileSync(path.join(coverageDirectory, "lcov.info"), "utf8"), "be:measured")
    assert.equal(fs.existsSync(path.join(cwd, "be/coverage")), false)
})

test("every spec that loads a named source runs, although the source has a colocated spec", async t => {
    const source = "be/src/state.policy.ts", own = "be/src/state.policy.spec.ts", reader = "be/src/state.service.spec.ts"
    const { check, chosen } = input(appRepo(t), [source], { [own]: [source], [reader]: ["be/src/state.service.ts", source], "be/src/unrelated.spec.ts": [] }, { specs: { [own]: { status: "passed" }, [reader]: { status: "passed" } } })
    assert.equal((await check()).checked, 2)
    assert.deepEqual(chosen(), [["src/state.policy.spec.ts", "src/state.service.spec.ts"]])
})
