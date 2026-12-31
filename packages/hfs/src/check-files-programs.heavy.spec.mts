import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { appRepo, FILES } from "../test/helpers/check-cache-structure-support.mts"
import { nativeTestNode } from "../test/fixtures/heavy-node.mts"
import { checkProgramFiles } from "./check-files-programs.mjs"
import type { JestEnvironment } from "../cache/test-family.mjs"

function input(repoRoot: string, files: string[]) {
    const reasons: string[] = []
    return { repoRoot, files, tracked: Object.keys(FILES), env: process.env, execute: nativeTestNode,
        run: () => { throw new Error("a file check must not launch a build") },
        explain: (reason: string) => { reasons.push(reason) }, reasons }
}

test("test runs the chosen spec and transitive readers, isolates coverage and reports failed and missing outcomes", async t => {
    const cwd = appRepo(t)
    const a = "be/src/a.spec.ts", b = "be/src/b.spec.ts", c = "be/src/c.spec.ts"
    const chosen: string[][] = []
    let scratch = ""
    const jest: JestEnvironment = {
        specs: [a, b, c], configHash: "test", closureOf: spec => spec === b ? ["be/src/notes.ts"] : [],
        run(specs, dir) {
            chosen.push([...specs])
            scratch = dir
            return { status: 1, output: "one failure" }
        },
        readCoverage: () => [{ spec: "src/b.spec.ts", passed: false, sources: {}, loaded: [] }]
    }
    const request = input(cwd, [a, "be/src/notes.ts"])
    request.tracked.push(a, b, c)
    const result = await checkProgramFiles({ ...request, gate: "test" }, () => Promise.resolve(jest))
    assert.deepEqual(chosen, [[a, b]])
    assert.deepEqual(result.expanded, [b])
    assert.equal(result.checked, 2)
    assert.deepEqual(result.findings.map(item => item.path).sort(), [a, b])
    assert.equal(fs.existsSync(scratch), false)
    assert.equal(fs.existsSync(path.join(cwd, "be/coverage")), false)
    const empty = await checkProgramFiles({ ...request, files: ["README.md"], gate: "test" }, () => Promise.resolve(jest))
    assert.equal(empty.checked, 0)
    assert.equal(chosen.length, 1)
})

test("selected unit checks omit instrumentation unless a coverage consumer asks for it", async t => {
    const cwd = appRepo(t)
    const request = input(cwd, ["be/src/notes.ts"])
    const sent: (readonly string[])[] = []
    request.execute = child => {
        assert.equal(child.workers, 1)
        sent.push(child.args)
        return Promise.resolve({ status: 0, stdout: "", stderr: "", signal: null })
    }
    const spec = "be/src/notes.spec.ts"
    for (const options of [{}, { coverageDirectory: path.join(cwd, "scratch") }]) {
        const checked = await checkProgramFiles({ ...request, ...options, gate: "test" }, (discovery) => Promise.resolve({
            specs: [spec, "be/src/consumer.spec.ts"], configHash: "test", closureOf: () => ["be/src/notes.ts"],
            async run() {
                assert.ok("diagnosticsOnly" in discovery && discovery.diagnosticsOnly === true)
                const { execute } = discovery
                assert.ok(execute)
                await execute({ kind: "test", label: "jest", args: ["jest", "--coverage", "--ci"], cwd, maxBuffer: 1024 })
                return { status: 1, output: "one failure" }
            },
            readCoverage: () => [{ spec: "src/notes.spec.ts", passed: false, sources: {}, loaded: [] }]
        }))
        assert.equal(checked.checked, 2, "the consumer loads the source too, coverage or not")
    }
    assert.deepEqual(sent.map(args => args.includes("--coverage")), [false, true])
    assert.deepEqual(sent.map(args => args.includes("--coverageDirectory")), [false, true])
})

test("every spec that loads a named source runs, although the source has a colocated spec", async t => {
    const cwd = appRepo(t)
    const source = "be/src/state.policy.ts", own = "be/src/state.policy.spec.ts", reader = "be/src/state.service.spec.ts"
    const chosen: string[][] = []
    const jest: JestEnvironment = {
        specs: [own, reader, "be/src/unrelated.spec.ts"], configHash: "test",
        closureOf: spec => spec === own ? [source] : spec === reader ? ["be/src/state.service.ts", source] : [],
        run(specs) { chosen.push([...specs]); return { status: 0, output: "" } },
        readCoverage: () => [own, reader].map(spec => ({ spec: spec.slice(3), passed: true, sources: {}, loaded: [] }))
    }
    const result = await checkProgramFiles({ ...input(cwd, [source]), gate: "test" }, () => Promise.resolve(jest))
    assert.deepEqual(chosen, [[own, reader]])
    assert.equal(result.checked, 2)
})
