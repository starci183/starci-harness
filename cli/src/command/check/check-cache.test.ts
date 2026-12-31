// The harness check cache (contexts/work/lane.md, shared/release/check-cache.ts): what a step read is its key, its reuse by the harness gate, what a change
// reruns, its reuse by CI's plan from the trusted base only, and forged-record detection. Over a throwaway repository with real commits shaped like the harness,
// through the real plan (`release affected`), keys, record writer and gate loop; only the steps' commands are replaced: a runner that keeps what ran, writes what a
// build writes and leaves the notes the recorder leaves (shared/release/read-trace.test.ts runs the real one). Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { affectedBy, climbsToRoot, outsideReads } from "../../shared/release/affected.js"
import { bookOf, ciReuse, closureOf, FORGED, greenRecord, isCachedKind, loadPrimitives, packageJob, parseVerdict, readTreeFiles, recordFile, trustOf, VERDICT_SCHEMA, verdictOf, verifyTrust, writeRecords } from "../../shared/release/check-cache.js"
import type { Verdict, VerifyRun } from "../../shared/release/check-cache.js"
import { harnessGateSteps, openGateCache, runGateSteps, runHarnessGate } from "../../shared/release/harness-gate.js"
import { fakeBuild, fakeRunner, fullPlan, gateOnce, harnessLike, manifest, scriptsIn } from "../../shared/release/check-cache-fixture.js"
import type { FakeRun, Repo } from "../../shared/release/check-cache-fixture.js"

void test("outside reads: a package's spec that climbs to the root names that top-level tree, and nothing it does not climb to", () => {
    const tops = ["contexts", "infra", "packages", "cli", "README.md"]
    assert.deepEqual(outsideReads("packages/hfs", ["const owner = new URL('../../../infra/roles.yaml', import.meta.url)"], tops), ["infra"])
    assert.deepEqual(outsideReads("packages/grammar", ['readFileSync(join(here, "..", "..", "..", "contexts", "ui"))'], tops), ["contexts"])
    assert.deepEqual(outsideReads("packages/gallery", ['import "../grammar/dist/index.js"', "const infra = 1"], tops), [])
    assert.deepEqual(outsideReads("packages/hfs", ['import type { Affected } from "../../cli/src/command/release/affected.js"'], tops), ["cli"])
})

void test("a node whose files climb to the repository root from below its folder is a root reader; one that reaches a sibling or its own root is not", () => {
    assert.equal(climbsToRoot("packages/hfs", ["const repoRoot = path.resolve(here, '..', '..', '..')"]), true)
    assert.equal(climbsToRoot("packages/grammar", ['new URL("../../../contexts/ui/screen.md", import.meta.url)']), true)
    assert.equal(climbsToRoot("packages/stylelint-canon", ['path.resolve(here, "..", "..", "eslint-canon-fe")']), false)
    assert.equal(climbsToRoot("packages/test-world", ['join(__dirname, "..", "..", "tsconfig.json")']), false)
    assert.equal(climbsToRoot("cli", ['join(here, "..", "..", "contexts")']), true)
})

/** What the gate runs after `change`, over a repository whose every step has a record: the steps, and the spec files of the tests that keep a verdict for each. */
const rerunAfter = async (change: Readonly<Record<string, string>>, options: FakeRun = {}, warm: FakeRun = {}): Promise<{ readonly ran: readonly string[]; readonly specs: readonly string[] }> => {
    const repo = harnessLike()
    try {
        await gateOnce(repo, warm)
        repo.commit()
        repo.commit(change)
        const { ran, specs } = await gateOnce(repo, options)
        const last = await gateOnce(repo, options)
        assert.deepEqual(last.ran.filter((step) => !isPreparationOf(step)), [], "what ran has its record: the gate after it runs nothing again")
        return { ran, specs }
    } finally {
        repo.done()
    }
}

const isPreparationOf = (step: string): boolean => step.startsWith("install ") || step.startsWith("build ")
const manifestIn = (version: string): string => manifest("@starci/grammar", { build: "tsc", typecheck: "tsc --noEmit" }, { version })

void test("what a step read is its key: a version, a changelog and a file nobody read run nothing", async () => {
    assert.deepEqual(await rerunAfter({ "packages/grammar/package.json": manifestIn("2.0.0") }), { ran: [], specs: [] }, "a version alone")
    assert.deepEqual(await rerunAfter({ "packages/heroicons/CHANGELOG.md": "# 2.0.0\n" }), { ran: [], specs: [] }, "a changelog")
    assert.deepEqual(await rerunAfter({ "packages/grammar/src/unread.ts": "export {}\n" }), { ran: [], specs: [] }, "a file no step opened")
})

void test("a version counts for the step that read it as content, and any other word of a manifest for every step of its package", async () => {
    const reads = { "typecheck packages/grammar": ["r packages/grammar/package.json"] }
    assert.deepEqual((await rerunAfter({ "packages/grammar/package.json": manifestIn("2.0.0") }, { reads }, { reads })).ran.filter((step) => !isPreparationOf(step)), ["typecheck packages/grammar"])
    const scripts = manifest("@starci/grammar", { build: "tsc --pretty", typecheck: "tsc --noEmit" })
    const { ran } = await rerunAfter({ "packages/grammar/package.json": scripts })
    assert.deepEqual(ran.filter((step) => step.endsWith("grammar")), ["install packages/grammar", "build packages/grammar", "typecheck packages/grammar", "declarations packages/grammar"])
})

void test("a dependant follows what its dependency gives out: its tests the built code, its types the declarations, none of them the source", async () => {
    const body = await rerunAfter({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
    assert.ok(body.ran.includes("test packages/gallery"), "the built code moved")
    assert.ok(!body.ran.includes("typecheck packages/gallery") && !body.ran.includes("build packages/gallery") || body.ran.indexOf("build packages/gallery") < body.ran.indexOf("test packages/gallery"), "a build of the dependant is preparation at most")
    assert.ok(!body.ran.includes("typecheck packages/gallery"), "its declarations did not")
    const type = await rerunAfter({ "packages/grammar/src/tabs.ts": "export const taps = 1\n" })
    assert.ok(type.ran.includes("typecheck packages/gallery") && type.ran.includes("test packages/gallery"), "a name in the declarations moved")
    const reads = { "test packages/gallery": ["r packages/gallery/src/board.ts"] }
    const apart = await rerunAfter({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" }, { reads }, { reads })
    assert.ok(!apart.ran.includes("test packages/gallery"), "a test that never loads the dependency stands")
})

void test("a test step keeps a verdict for each spec file: the ones that read what moved run, a new one runs, one that is gone is forgotten", async () => {
    const one = await rerunAfter({ "packages/heroicons/src/index.ts": "export const icon = 2\n" })
    assert.deepEqual(one.specs, ["packages/heroicons/src/index.spec.ts"])
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        rmSync(join(repo.root, "packages/heroicons/src/names.spec.ts"))
        repo.commit()
        assert.deepEqual((await gateOnce(repo)).ran, [], "a spec that is gone asks for nothing")
        repo.commit({ "packages/heroicons/src/more.spec.ts": "export {}\n" })
        assert.deepEqual((await gateOnce(repo)).specs, ["packages/heroicons/src/more.spec.ts"])
    } finally {
        repo.done()
    }
})

void test("a test step that judged nothing is red and keeps no record: a spec file that never ran, a pattern no file matches", async () => {
    const kept = recordFile("test", "packages/heroicons")
    const repo = harnessLike()
    try {
        const { gate, written } = await gateOnce(repo, { unrun: ["packages/heroicons/src/names.spec.ts"] })
        assert.equal(gate.verdict, "red")
        assert.match(gate.findings.map(({ message }) => message).join("\n"), /not judged: packages\/heroicons\/src\/names\.spec\.ts did not run/u)
        assert.ok(!written.files.includes(kept))
        assert.equal((await gateOnce(repo)).gate.verdict, "green")
        for (const name of ["names", "index"]) rmSync(join(repo.root, `packages/heroicons/src/${name}.spec.ts`))
        repo.commit()
        const none = await gateOnce(repo, { unrun: ["packages/heroicons/src/names.spec.ts", "packages/heroicons/src/index.spec.ts"] })
        assert.ok(none.ran.includes("test packages/heroicons"), "nothing was judged, so nothing stands")
        assert.match(none.gate.findings.map(({ message }) => message).join("\n"), /not judged: no spec file matches/u)
    } finally {
        repo.done()
    }
})

void test("what no note names counts as the whole source: a program that ran in the repository, a file no commit holds; a step without notes keeps no record", async () => {
    const program = { "typecheck packages/grammar": [`c {"words":["sh","x.sh"],"cwd":"","named":true}`] }
    const repo = harnessLike()
    try {
        const { written } = await gateOnce(repo, { silent: true })
        assert.deepEqual(written.files.filter((file) => !file.includes("/declarations/")), [], "nothing watched, nothing kept")
        await gateOnce(repo, { reads: program })
        assert.match(readFileSync(join(repo.root, recordFile("types", "packages/grammar")), "utf8"), /"0:w packages\/grammar"/u)
        repo.commit({ "packages/grammar/README.md": "any file of the package\n" })
        assert.ok((await gateOnce(repo, { reads: program })).ran.includes("typecheck packages/grammar"))
    } finally {
        repo.done()
    }
    const ignored = { "typecheck packages/grammar": ["r packages/grammar/package.json", "r infra/local.txt"] }
    const local = harnessLike()
    try {
        local.write({ "infra/local.txt": "x\n", ".gitignore": "infra/local.txt\n" })
        await gateOnce(local, { reads: ignored })
        assert.match(readFileSync(join(local.root, recordFile("types", "packages/grammar")), "utf8"), /"0:w packages\/grammar"/u)
    } finally {
        local.done()
    }
})

void test("the code that decides what is kept is in every key: a changed recipe, or a changed hash of @starci/hfs, finds no record", async () => {
    for (const path of ["cli/src/shared/release/step-reads.ts", "cli/src/shared/release/check-cache.ts", "cli/src/shared/release/harness-gate.ts", "packages/hfs/cache/hash.mts"]) {
        const repo = harnessLike()
        try {
            repo.commit({ [path]: "export const recipe = 1\n" })
            const first = await gateOnce(repo)
            repo.commit()
            assert.deepEqual((await gateOnce(repo)).ran, [], "warm")
            repo.commit({ [path]: "export const recipe = 2\n" })
            assert.deepEqual((await gateOnce(repo)).ran, first.ran, `${path}: everything runs again`)
        } finally {
            repo.done()
        }
    }
})

void test("reuse: the second gate over an unchanged tree reuses every cached step and installs and builds nothing", async () => {
    const repo = harnessLike()
    try {
        const first = await gateOnce(repo)
        assert.ok(first.ran.includes("test packages/gallery") && first.ran.includes("build packages/grammar"), "a cold cache runs every step")
        assert.ok(first.written.files.includes(recordFile("test", "packages/gallery")), "a green step writes its record")
        const line = readFileSync(join(repo.root, recordFile("test", "packages/gallery")), "utf8")
        assert.match(line, /^\{"data":\{"builds":\{.*\},"parts":\{.*\},"reads":\[.*\],"units":\{.*\},"verdict":"green"\},"findings":\[\],"hash":"[0-9a-f]{64}","path":"packages\/gallery","step":"test"\}\n$/u, "the record is hfs's canonical line, one per file")
        repo.commit()
        const second = await gateOnce(repo)
        assert.deepEqual(second.ran, [], "nothing runs: every cached step has a green record under its key")
        assert.ok(second.gate.steps.every((step) => step.ok === "reused"))
        assert.deepEqual(second.written.files, [], "a reused step rewrites nothing")
    } finally {
        repo.done()
    }
})

void test("invalidation: a change in a workspace dependency reruns the dependents it reaches, which rebuild it first; an unrelated package stays reused", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        repo.commit({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
        const plan = await fullPlan(repo)
        assert.deepEqual(closureOf("packages/gallery", plan.graph), ["packages/gallery", "packages/grammar"])
        const next = await gateOnce(repo)
        assert.ok(next.ran.includes("typecheck packages/grammar"), "the changed package reruns")
        assert.ok(next.ran.includes("build packages/grammar") && next.ran.indexOf("build packages/grammar") < next.ran.indexOf("test packages/gallery"), "the dependency is built before its dependent is judged and runs")
        assert.ok(!next.ran.some((step) => step.endsWith("packages/heroicons")), "heroicons reads neither: reused, not even installed")
    } finally {
        repo.done()
    }
})

void test("a build that ran again and wrote the same files leaves its dependants alone, and their records follow it", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        repo.commit({ "packages/grammar/src/tabs.ts": "// a word more\nexport const tabs = 1\n" })
        const same = await gateOnce(repo)
        assert.ok(same.ran.includes("build packages/grammar"), "its source moved, so it is built")
        assert.ok(!same.ran.some((step) => step.endsWith("packages/gallery")), same.ran.join(", "))
        repo.commit()
        assert.deepEqual((await gateOnce(repo)).ran, [])
    } finally {
        repo.done()
    }
})

/** Takes away what every build wrote, as a machine that has only the commit sees the tree. */
const unbuild = (repo: Repo): void => {
    for (const dir of ["packages/grammar", "packages/gallery", "packages/heroicons", "cli"]) rmSync(join(repo.root, dir, "dist"), { recursive: true, force: true })
}

void test("two packages whose compilers look for each other's sources do not rest on each other's builds: only what git ignores can be a build's", async () => {
    const reads = {
        "build packages/grammar": ["r packages/grammar/src/tabs.ts", "s packages/heroicons/src/gone.d.ts"],
        "build packages/heroicons": ["r packages/heroicons/src/index.ts", "r packages/grammar/dist/index.d.ts", "s packages/grammar/dist/gone.d.ts"],
    }
    const repo = harnessLike()
    try {
        await gateOnce(repo, { reads })
        repo.commit()
        unbuild(repo)
        const kept = (dir: string): string => readFileSync(join(repo.root, recordFile("build", dir)), "utf8")
        assert.match(kept("packages/grammar"), /"built":\{\}/u, "a source nobody has yet is the tree's to say")
        assert.match(kept("packages/heroicons"), /"built":\{"packages\/grammar":/u, "a file of dist is the build's, there or not")
        assert.deepEqual((await gateOnce(repo, { reads })).ran, [], "both builds stand, and nothing is built to see it")
        repo.commit({ "packages/heroicons/src/gone.d.ts": "export {}\n" })
        assert.ok((await gateOnce(repo, { reads })).ran.includes("build packages/grammar"), "the source has come")
    } finally {
        repo.done()
    }
})

void test("a build that asked for its output folder and made it names what it read; one that read a file an earlier build left counts as the whole source", async () => {
    const asked = async (path: string): Promise<string> => {
        const repo = harnessLike()
        try {
            fakeBuild(repo.root, "packages/grammar")
            await gateOnce(repo, { reads: { "build packages/grammar": ["r packages/grammar/src/tabs.ts", `s packages/grammar/${path}`] } })
            return readFileSync(join(repo.root, recordFile("build", "packages/grammar")), "utf8")
        } finally {
            repo.done()
        }
    }
    assert.doesNotMatch(await asked("dist"), /"\d+:w packages/u)
    assert.match(await asked("dist/index.js"), /"\d+:w packages/u)
})

void test("a step that looked into a package nobody had built stands where nobody has built it, and runs where somebody has", async () => {
    const step = "test packages/heroicons"
    const reads = { "packages/heroicons/src/names.spec.ts": ["r packages/heroicons/src/names.spec.ts", "l packages/gallery"] }
    const repo = harnessLike()
    try {
        await gateOnce(repo, { reads })
        unbuild(repo)
        const gallery = join(repo.root, recordFile("build", "packages/gallery"))
        const text = readFileSync(gallery, "utf8")
        // The machine of a job that takes this package alone: the record of the other's build is not there yet, so its own names none.
        rmSync(gallery)
        rmSync(join(repo.root, recordFile("test", "packages/heroicons")))
        const plan = await fullPlan(repo)
        const cache = await openGateCache(repo.root, plan, false, false, plan.head, scriptsIn(repo))
        const steps = harnessGateSteps(plan, scriptsIn(repo), []).filter(({ dir }) => dir === "packages/heroicons")
        await runGateSteps(repo.root, plan, steps, scriptsIn(repo), fakeRunner({ reads }).run, () => undefined, cache)
        await cache.record()
        writeFileSync(gallery, text)
        repo.commit()
        unbuild(repo)
        assert.deepEqual((await gateOnce(repo, { reads })).ran, [], "the other package is not built to judge it")
        fakeBuild(repo.root, "packages/gallery")
        const built = await gateOnce(repo, { reads })
        assert.ok(built.ran.includes(step), built.ran.join(", "))
        assert.deepEqual(built.specs, ["packages/heroicons/src/names.spec.ts"])
    } finally {
        repo.done()
    }
})

void test("a lint that asked for a built file of a package nobody had built keeps no record either: it judged what it could not resolve as nothing", async () => {
    const step = "lint packages/heroicons"
    const reads = { [step]: ["r packages/heroicons/src/index.ts", "s packages/gallery/dist/index.d.ts"] }
    const repo = harnessLike()
    try {
        repo.commit({ "packages/heroicons/package.json": manifest("@starci/heroicons", { build: "tsc", lint: "eslint .", test: 'node --test "src/**/*.spec.ts"' }) })
        await gateOnce(repo, { reads })
        const record = join(repo.root, recordFile("lint", "packages/heroicons"))
        assert.ok(existsSync(record), "with the other package built, the lint keeps its record")
        unbuild(repo)
        rmSync(join(repo.root, recordFile("build", "packages/gallery")))
        rmSync(record)
        const plan = await fullPlan(repo)
        const cache = await openGateCache(repo.root, plan, false, false, plan.head, scriptsIn(repo))
        const steps = harnessGateSteps(plan, scriptsIn(repo), []).filter(({ dir }) => dir === "packages/heroicons")
        const runner = fakeRunner({ reads })
        await runGateSteps(repo.root, plan, steps, scriptsIn(repo), runner.run, () => undefined, cache)
        await cache.record()
        assert.ok(runner.ran.includes(step), runner.ran.join(", "))
        assert.ok(!existsSync(record))
    } finally {
        repo.done()
    }
})

void test("a test that asked for a built file of a package nobody had built keeps no record: it may have skipped itself, and it runs again where that package is not built either", async () => {
    const skips = "packages/heroicons/src/names.spec.ts"
    const reads = { [skips]: [`r ${skips}`, "s packages/gallery/dist/index.js"] }
    const repo = harnessLike()
    try {
        await gateOnce(repo, { reads })
        unbuild(repo)
        const gallery = join(repo.root, recordFile("build", "packages/gallery"))
        const text = readFileSync(gallery, "utf8")
        rmSync(gallery)
        rmSync(join(repo.root, recordFile("test", "packages/heroicons")))
        const plan = await fullPlan(repo)
        const cache = await openGateCache(repo.root, plan, false, false, plan.head, scriptsIn(repo))
        const steps = harnessGateSteps(plan, scriptsIn(repo), []).filter(({ dir }) => dir === "packages/heroicons")
        await runGateSteps(repo.root, plan, steps, scriptsIn(repo), fakeRunner({ reads }).run, () => undefined, cache)
        await cache.record()
        const kept = readFileSync(join(repo.root, recordFile("test", "packages/heroicons")), "utf8")
        assert.ok(kept.includes("index.spec.ts") && !kept.includes("names.spec.ts"), "only the spec that asked for nothing keeps its verdict")
        writeFileSync(gallery, text)
        repo.commit()
        unbuild(repo)
        const after = await gateOnce(repo, { reads })
        assert.ok(after.ran.includes("test packages/heroicons"), after.ran.join(", "))
        assert.deepEqual(after.specs, [skips])
    } finally {
        repo.done()
    }
})

void test("a build another machine made again and that looked for one file more leaves what rests on the first where it was, while the first stands", async () => {
    const again = { "build packages/grammar": ["r packages/grammar/src/tabs.ts", "s packages/grammar/src/more.ts"] }
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const first = readTreeFiles(repo.root)
        await gateOnce(repo, { fresh: true, reads: again })
        const build = recordFile("build", "packages/grammar")
        const second = readFileSync(join(repo.root, build), "utf8")
        assert.notEqual(second, first.get(build))
        for (const [path, text] of first) writeFileSync(join(repo.root, path), path === build ? `${second}${text}` : text)
        repo.commit()
        unbuild(repo)
        assert.deepEqual((await gateOnce(repo)).ran, [])
        repo.commit({ "packages/grammar/src/tabs.ts": "export const taps = 1\n" })
        assert.ok((await gateOnce(repo)).ran.includes("typecheck packages/gallery"), "neither build stands")
    } finally {
        repo.done()
    }
})

void test("a red step writes no record and reruns next time; the green steps beside it keep theirs", async () => {
    const repo = harnessLike()
    try {
        const first = await gateOnce(repo, { red: ["test packages/heroicons"] })
        assert.ok(!first.written.files.includes(recordFile("test", "packages/heroicons")))
        assert.ok(first.written.files.includes(recordFile("build", "packages/heroicons")))
        const second = await gateOnce(repo)
        assert.deepEqual(second.ran, ["install packages/heroicons", "test packages/heroicons"], "only the red step reruns, after the preparation it needs: the build comes from the store")
    } finally {
        repo.done()
    }
})

void test("unsupported record shapes are absent, including in a union of current, incompatible and forged lines", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const p = await loadPrimitives()
        const file = recordFile("test", "packages/heroicons")
        const line = readFileSync(join(repo.root, file), "utf8")
        const book = (text: string, path = file) => bookOf(new Map([[path, text]]), p)
        const changed = line.replace('"parts":{', '"parts":{"another":"field",')
        const other = line.replace('"data":{', '"data":{"added":1,')
        const unit = line.replace('"built":{', '"additional":"input","built":{')
        for (const text of [changed, other, unit]) {
            assert.notEqual(text, line)
            assert.equal(book(text).forged.length, 0)
            assert.equal(book(text).records.size, 0)
        }
        assert.equal(book(changed, recordFile("lint", "packages/heroicons")).forged.length, 1)
        assert.equal(book(changed.replace('"verdict":"green"', '"verdict":"red"')).forged.length, 1)
        assert.equal(book(changed.replace('"findings":[]', '"findings":[{"code":"X","level":"error","path":"a","message":"red"}]')).forged.length, 1)
        assert.equal(book(line.replace(/"proof":"[^"]+",/u, "")).forged.length, 1)
        const corrupt = line.replace(/"hash":"[^"]+"/u, '"hash":"wrong"')
        const mixed = book(changed + corrupt + line + unit + "broken\n")
        assert.equal(mixed.forged.length, 2)
        assert.equal([...mixed.records.values()].flat().length, 1)
        writeFileSync(join(repo.root, file), changed)
        const next = await gateOnce(repo)
        assert.deepEqual(next.forged, [])
        assert.ok(next.ran.includes("test packages/heroicons"))
        assert.deepEqual((await gateOnce(repo)).ran, [])
        assert.doesNotMatch(line, /"format":/u)
    } finally {
        repo.done()
    }
})

void test("a large test record fits the scanner with every input and every spec bitmap intact", async () => {
    const p = await loadPrimitives()
    const reads = Array.from({ length: 21504 }, (_, i) => `f packages/example/runtime/scripts/path/${String(i).padStart(5, "0")}.mts`)
    const units = Object.fromEntries(Array.from({ length: 467 }, (_, i) => {
        const bits = Buffer.alloc(Math.ceil(reads.length / 8), i % 2 === 0 ? 0 : 255)
        bits[i] = 37
        return [`spec-${String(i)}`, { read: bits.toString("base64"), own: "same", built: {} }]
    }))
    const file = recordFile("test", "packages/example")
    const record = greenRecord("packages/example", "test", { judge: "now", tool: "node" }, { reads, units, builds: {} }, p.combineHashes)
    const text = p.serializeRecords([record])
    const faults = (line: string): number => bookOf(new Map([[file, line]]), p).forged.length
    assert.ok(Buffer.byteLength(text) < 1048576)
    assert.equal(faults(text), 0)
    assert.equal(faults(text.replace("00000.mts", "00000.txt")), 1)
    assert.equal(faults(text.replace("0:f packages", "9:f packages")), 1)
    assert.equal(faults(text.replace(/!A\d+\./u, "!A9999999999.")), 1)
    assert.equal(faults(text.replace(/!A\d+\./u, "!A.")), 1)
    assert.equal(faults(text.replace('"judge":"now"', '"judge":"different"')), 1)
    assert.equal(faults(text.replace('"tool":"node"', '"tool":"different"')), 1)
})

void test("forged: an edited record is HARNESS_CHECK_CACHE_FORGED and never reused; a green record a fresh run contradicts is FORGED and removed", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const file = join(repo.root, recordFile("test", "packages/heroicons"))
        const p = await loadPrimitives()
        const green = readFileSync(file, "utf8")
        writeFileSync(file, green.replace('"verdict":"green"', '"verdict":"red"'))
        assert.equal(bookOf(readTreeFiles(repo.root), p).forged[0]?.code, FORGED, "a verdict edited by hand")
        writeFileSync(file, green.replace(/"proof":"[0-9a-f]{8}/u, '"proof":"00000000'))
        const edited = await gateOnce(repo)
        assert.ok(edited.forged.some((finding) => finding.code === FORGED), "parts that no longer make the hash")
        assert.ok(edited.ran.includes("test packages/heroicons"), "a forged record is never reused")
        writeFileSync(file, green.replace(/"own":"[0-9a-f]{8}/u, '"own":"00000000'))
        assert.ok(bookOf(readTreeFiles(repo.root), p).forged.some((finding) => finding.message.includes("edited by hand")), "what it read, edited by hand")
        writeFileSync(file, green)
        writeFileSync(join(repo.root, recordFile("test", "packages/grammar")), "not a record\n")
        assert.ok(bookOf(readTreeFiles(repo.root), p).forged.some((finding) => finding.message.includes("are not records")), "a line that is no record")
        rmSync(join(repo.root, recordFile("test", "packages/grammar")))
        const lied = await gateOnce(repo, { fresh: true, red: ["test packages/gallery"] })
        assert.ok(lied.written.contradicted.some((finding) => finding.code === FORGED && finding.path === "packages/gallery"), "a committed green record whose step now runs red")
        assert.ok(!existsSync(join(repo.root, recordFile("test", "packages/gallery"))), "the contradicted record is removed")
    } finally {
        repo.done()
    }
})

void test("a package job runs each step no record proves on its own, looks through its declarations always, and npm lifecycle hooks require the whole test", () => {
    const scripts = { build: "tsc", test: "npm run typecheck && npm run lint && node --test", typecheck: "tsc --noEmit", lint: "eslint ." }
    assert.deepEqual(packageJob(scripts, ["test", "lint"], "npm test"), { test: "", steps: "declarations types" })
    assert.deepEqual(packageJob(scripts, ["declarations", "test", "types"], "npm test"), { test: "", steps: "declarations lint" })
    assert.deepEqual(packageJob(scripts, [], "npm test"), { test: "npm test", steps: "declarations types lint" })
    assert.deepEqual(packageJob(scripts, [], "node --test a.spec.ts"), { test: "node --test a.spec.ts", steps: "declarations types lint" })
    assert.deepEqual(packageJob({ typecheck: "tsc", test: "node --test" }, [], "npm test"), { test: "npm test", steps: "types" }, "a typecheck the test script does not run is judged too")
    assert.equal(packageJob({ ...scripts, pretest: "node prepare.js" }, ["test", "types", "lint"], "npm test").test, "npm test")
    assert.equal(packageJob({ ...scripts, posttest: "node report.js" }, ["test", "types", "lint"], "npm test").test, "npm test")
})

void test("CI gives the harness job no run only while the CLI's lint is proven too: that job lints the CLI", async () => {
    const repo = harnessLike()
    try {
        const manifest = JSON.parse(readFileSync(join(repo.root, "cli/package.json"), "utf8")) as { scripts: Record<string, string> }
        repo.commit({ "cli/package.json": JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, lint: "eslint ." } }) })
        await gateOnce(repo)
        const base = repo.commit()
        const harnessAt = async (at: string): Promise<boolean> => (await ciReuse(repo.root, at, (await fullPlan(repo)).graph, [], scriptsIn(repo))).harness
        assert.equal(await harnessAt(base), true, "build, types, lint and test are proven")
        rmSync(join(repo.root, recordFile("lint", "cli")))
        const partial = repo.commit()
        assert.equal(await harnessAt(partial), false, "a lint nobody proved runs the job")
        const answer = await ciReuse(repo.root, partial, (await fullPlan(repo)).graph, [], scriptsIn(repo))
        assert.deepEqual(answer.steps.cli, ["build", "types", "test"])
    } finally {
        repo.done()
    }
})

void test("CI reuses only the records of the trusted base, never the commit's own, and fails the plan on a forged one", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const base = repo.commit()
        repo.commit({ "packages/heroicons/src/index.ts": "export const icon = 3\n" })
        await gateOnce(repo)
        repo.commit()
        const plan = await fullPlan(repo)
        const reuse = await ciReuse(repo.root, base, plan.graph, ["packages/gallery", "packages/heroicons"], scriptsIn(repo))
        assert.deepEqual(reuse.reused, ["packages/gallery"], "heroicons' new record is the commit's own claim: CI runs it")
        assert.deepEqual(reuse.forged, [])
        const file = join(repo.root, recordFile("test", "packages/heroicons"))
        writeFileSync(file, readFileSync(file, "utf8").replace('"findings":[]', '"findings":[1]'))
        const forged = await ciReuse(repo.root, base, plan.graph, ["packages/heroicons"], scriptsIn(repo))
        assert.equal(forged.forged[0]?.code, FORGED)
    } finally {
        repo.done()
    }
})

void test("the full gate trusts the records while the newest finished verify run of main or of the sha is green, or none ran", () => {
    const run = (over: Partial<VerifyRun>): VerifyRun => ({ databaseId: 1, status: "completed", conclusion: "success", headSha: "a", headBranch: "main", url: "u", createdAt: "2026-11-26T00:00:00Z", ...over })
    assert.equal(verifyTrust([], "h").trusted, true)
    assert.equal(verifyTrust(undefined, "h").trusted, false, "an unreadable list proves nothing")
    assert.equal(verifyTrust([run({ conclusion: "failure" })], "h").trusted, false)
    assert.equal(verifyTrust([run({ conclusion: "failure" }), run({ createdAt: "2026-11-27T00:00:00Z", headBranch: "dev", headSha: "h" })], "h").trusted, true, "a newer green run for the gated sha clears a red main")
    assert.equal(verifyTrust([run({ conclusion: "cancelled", createdAt: "2026-11-27T00:00:00Z" }), run({ conclusion: "failure" })], "h").trusted, false, "a cancelled run is no verdict")
    assert.equal(verifyTrust([run({ headBranch: "lane/x", headSha: "z", conclusion: "failure" })], "h").trusted, true, "a run of another branch and sha does not speak for the release")
})

/** A red verify run of main on the sha `head`, and the full gate's reuse under it: the cached steps the gate reused and the ones it ran, by `<kind> <dir>`. */
const fullGateUnder = async (repo: Repo, verdict: (run: VerifyRun) => Promise<string | undefined>, runs?: VerifyRun[]) => {
    const plan = await fullPlan(repo)
    const red: VerifyRun = { databaseId: 7, status: "completed", conclusion: "failure", headSha: "nightly", headBranch: "main", url: "https://runs/7", createdAt: "2026-12-13T00:00:00Z" }
    const cache = await openGateCache(repo.root, plan, true, false, plan.head, scriptsIn(repo), () => Promise.resolve(runs ?? [red]), verdict)
    const runner = fakeRunner()
    const gate = await runHarnessGate(repo.root, plan, scriptsIn(repo), [], runner.run, () => undefined, cache)
    const cached = gate.steps.filter((step) => isCachedKind(step.kind))
    const label = (step: { readonly kind: string; readonly dir: string }): string => `${step.kind} ${step.dir}`
    return { line: cache.line, reused: cached.filter((step) => step.ok === "reused").map(label).toSorted((left, right) => left.localeCompare(right)), ranFor: (kind: string, dir: string) => cached.some((step) => step.kind === kind && step.dir === dir && step.ok === true) }
}

/** The verdict file of a nightly whose run is for sha `nightly`. */
const verdictFile = (over: Partial<Verdict> = {}): string => JSON.stringify({ schema: VERDICT_SCHEMA, head: "nightly", forged: 0, unverified: [], ...over })

/** A repository whose every cached step has a green record at the current tree, as a gate on a lane leaves it. */
const warmRepo = async (): Promise<Repo> => {
    const repo = harnessLike()
    await gateOnce(repo)
    return repo
}

void test("trust per step: a red verify caused by one failed test trusts every other record, and the failed step runs", async () => {
    const repo = await warmRepo()
    try {
        const all = (await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [] })), [])).reused
        assert.ok(all.includes("test packages/heroicons") && all.includes("typecheck cli"), `a green or absent verify reuses everything (${all.join(", ")})`)
        const under = await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [{ dir: "packages/heroicons", step: "test" }] })))
        for (const step of all) {
            // The build of the folder a running step needs is preparation and runs, though its own record holds.
            if (step === "build packages/heroicons") continue
            assert.equal(under.reused.includes(step), step !== "test packages/heroicons", `${step}: ${step === "test packages/heroicons" ? "runs" : "is reused"}`)
        }
        assert.ok(under.ranFor("test", "packages/heroicons"), "the failed step ran")
        assert.match(under.line, /red/)
        assert.match(under.line, /packages\/heroicons test/)
    } finally {
        repo.done()
    }
})

void test("trust per step: a failed build names the steps skipped behind it, so the steps that depend on it run and the others are reused", async () => {
    const repo = await warmRepo()
    try {
        // The verdict a real fresh gate writes when grammar's build is red: gallery installs grammar, so its steps are skipped behind it.
        repo.commit({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
        const fresh = await gateOnce(repo, { fresh: true, red: ["build packages/grammar"] })
        const verdict = verdictOf(fresh.gate.steps, fresh.forged.length, "nightly")
        const named = verdict.unverified.map((ref) => `${ref.step} ${ref.dir}`)
        assert.ok(named.includes("build packages/grammar") && named.includes("test packages/gallery"), `the failed build and the steps skipped behind it are named: ${named.join(", ")}`)
        assert.ok(!named.some((step) => step.endsWith("packages/heroicons")), "a package that does not need grammar is verified")
        const under = await fullGateUnder(repo, () => Promise.resolve(JSON.stringify(verdict)))
        for (const step of named) assert.ok(!under.reused.includes(step.replace("types", "typecheck")), `${step} is not reused`)
        // every build runs in a full gate: `check esm-dist` loads each package from its built dist whatever the cache proves (shared/release/harness-gate.ts)
        assert.ok(under.reused.includes("test packages/heroicons") && under.reused.includes("declarations packages/heroicons"), "the packages the red build does not touch are reused")
    } finally {
        repo.done()
    }
})

void test("trust per step: a red verify that found a forged record, or whose verdict is missing, unreadable, foreign or explains nothing, trusts nothing", async () => {
    const repo = await warmRepo()
    try {
        const named = { unverified: [{ dir: "packages/heroicons", step: "test" }] }
        const cases: readonly (readonly [string, (run: VerifyRun) => Promise<string | undefined>])[] = [
            ["a forged record", () => Promise.resolve(verdictFile({ ...named, forged: 1 }))],
            ["no verdict uploaded", () => Promise.resolve(undefined)],
            ["a verdict that cannot be fetched", () => Promise.reject(new Error("gh"))],
            ["a verdict that is not JSON", () => Promise.resolve("not json")],
            ["another schema", () => Promise.resolve(JSON.stringify({ schema: "other", head: "nightly", forged: 0, ...named }))],
            ["another sha", () => Promise.resolve(verdictFile({ ...named, head: "other" }))],
            ["a malformed step", () => Promise.resolve(verdictFile({ unverified: [{ dir: 1, step: "test" }] as never }))],
            ["a red run no step explains, from a verdict that does not count what it reused", () => Promise.resolve(verdictFile())],
            ["a red run no step explains that reused steps instead of running them", () => Promise.resolve(verdictFile({ reused: 3 }))],
        ]
        for (const [name, verdict] of cases) assert.deepEqual((await fullGateUnder(repo, verdict)).reused, [], `${name}: nothing is reused`)
        const unreadable = await trustOf(undefined, "h", () => Promise.resolve(verdictFile(named)))
        assert.equal(unreadable.trusted, false, "an unreadable run list trusts nothing, with or without a verdict")
        assert.equal(unreadable.distrusted("packages/heroicons", "build"), true)
    } finally {
        repo.done()
    }
})

void test("trust per step: a red verify whose every cached step ran green (red for a light gate, nothing forged) trusts every record", async () => {
    const repo = await warmRepo()
    try {
        // The verdict a real fresh gate writes when every cached step is green: no step to blame and none reused.
        const fresh = await gateOnce(repo, { fresh: true })
        const verdict = verdictOf(fresh.gate.steps, fresh.forged.length, "nightly")
        assert.deepEqual(verdict.unverified, [])
        assert.equal(verdict.reused, 0, "a fresh gate reuses nothing")
        const all = (await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [] })), [])).reused
        const under = await fullGateUnder(repo, () => Promise.resolve(JSON.stringify(verdict)))
        assert.deepEqual(under.reused, all, "every record a green verify would reuse is reused")
        assert.match(under.line, /every cached step ran green/)
        assert.equal(parseVerdict(JSON.stringify(verdict), "nightly")?.reused, 0, "the count is read back")
        assert.equal(parseVerdict(verdictFile({ reused: -1 }), "nightly")?.reused, undefined, "a count that is no count is absent")
    } finally {
        repo.done()
    }
})

void test("trust per step: a green verify reuses every record, and a verdict is only read for a red run", async () => {
    const repo = await warmRepo()
    try {
        let read = 0
        const green: VerifyRun = { databaseId: 8, status: "completed", conclusion: "success", headSha: "nightly", headBranch: "main", url: "u", createdAt: "2026-12-13T00:00:00Z" }
        const under = await fullGateUnder(repo, () => {
            read += 1
            return Promise.resolve(undefined)
        }, [green])
        assert.equal(read, 0, "no verdict is read for a green run")
        assert.ok(under.reused.length > 0 && under.reused.includes("test packages/heroicons"))
    } finally {
        repo.done()
    }
})

void test("the verdict a fresh gate writes names the cached steps that ran red or were skipped behind a red build, counts the forged records, and reads back", () => {
    const steps = [
        { kind: "install", dir: "packages/a", ok: false as const },
        { kind: "build", dir: "packages/a", ok: false as const },
        { kind: "typecheck", dir: "packages/a", ok: "skipped" as const },
        { kind: "test", dir: "packages/b", ok: false as const },
        { kind: "test", dir: "packages/c", ok: true as const },
        { kind: "check", dir: "cli", ok: false as const },
        { kind: "test", dir: "packages/d", ok: "reused" as const },
    ]
    const verdict = verdictOf(steps, 2, "sha")
    assert.deepEqual(verdict, { schema: VERDICT_SCHEMA, head: "sha", forged: 2, unverified: [{ dir: "packages/a", step: "build" }, { dir: "packages/a", step: "types" }, { dir: "packages/b", step: "test" }], reused: 1 })
    assert.deepEqual(parseVerdict(JSON.stringify(verdict), "sha"), verdict)
    assert.equal(parseVerdict(JSON.stringify(verdict), "other"), undefined)
})

void test("writing records prunes the files of a node that is gone, of a step no longer cached, and of another format; it keeps the current ones", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-check-prune-"))
    try {
        const p = await loadPrimitives()
        const proof = { reads: [], units: {}, builds: {} }
        const put = (step: string, dir: string, judge = "now"): void => {
            const file = join(root, recordFile(step, dir))
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, p.serializeRecords([greenRecord(dir, step, { judge, tool: "node24 npm11" }, proof, p.combineHashes)]))
        }
        put("test", "packages/a")
        put("test", "packages/deleted")
        put("lint", "packages/a", "of other judging code")
        put("types", "packages/a")
        const types = join(root, recordFile("types", "packages/a"))
        const current = readFileSync(types, "utf8")
        const other = current.replace('"parts":{', '"parts":{"other":"shape",')
        writeFileSync(types, other)
        const mixed = join(root, recordFile("test", "packages/a"))
        const line = readFileSync(mixed, "utf8")
        writeFileSync(mixed, line + line.replace('"parts":{', '"parts":{"other":"shape",'))
        const wrong = join(root, recordFile("declarations", "packages/a"))
        mkdirSync(dirname(wrong), { recursive: true })
        writeFileSync(wrong, other)
        put("retired", "packages/a")
        const unparsable = join(root, recordFile("build", "packages/a"))
        mkdirSync(dirname(unparsable), { recursive: true })
        writeFileSync(unparsable, "not a record\n")
        const touched = await writeRecords(root, [], [], [{ dir: "packages/a" }])
        const byName = (a: string, b: string) => a.localeCompare(b)
        assert.deepEqual(touched.toSorted(byName), [recordFile("retired", "packages/a"), recordFile("test", "packages/deleted"), recordFile("types", "packages/a")].toSorted(byName))
        assert.equal(existsSync(join(root, recordFile("test", "packages/a"))), true, "the current record of a live node stays")
        assert.equal(existsSync(unparsable), true, "a file that does not parse is left for the forged-record check")
        assert.equal(existsSync(wrong), true, "the wrong step is a fault even with unfamiliar fields")
        assert.equal(bookOf(readTreeFiles(root), p).forged.length, 2)
        assert.deepEqual(await writeRecords(root, [], [], [{ dir: "packages/a" }]), [], "a second write prunes nothing more")
        assert.deepEqual(await writeRecords(root, [], []), [], "without a graph nothing is pruned")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a tree whose install is another tree's reads no record and writes none; a link inside the repository is its own", async () => {
    const repo = harnessLike()
    const other = mkdtempSync(join(tmpdir(), "starci-other-install-"))
    try {
        const { ran } = await gateOnce(repo)
        repo.commit()
        mkdirSync(join(repo.root, "packages/gallery/node_modules/@starci"), { recursive: true })
        symlinkSync(join(repo.root, "packages/grammar"), join(repo.root, "packages/gallery/node_modules/@starci/grammar"), "junction")
        assert.deepEqual((await gateOnce(repo)).ran, [], "the sibling of this tree")
        symlinkSync(other, join(repo.root, "packages/heroicons/node_modules"), "junction")
        const linked = await gateOnce(repo)
        assert.deepEqual(linked.ran, ran, "every step runs")
        assert.match(linked.line, /packages\/heroicons\/node_modules leads to /u)
        assert.deepEqual(linked.written.files, [])
    } finally {
        repo.done()
        rmSync(other, { recursive: true, force: true })
    }
})

void test("a file edited while the gate ran leaves no record of the steps that read it", async () => {
    const repo = harnessLike()
    try {
        const first = await gateOnce(repo, { during: (step) => { if (step === "test packages/hfs") repo.write({ "packages/grammar/src/tabs.ts": "export const tabs = 3\n" }) } })
        assert.ok(!first.written.files.includes(recordFile("types", "packages/grammar")), "its types read the file")
        assert.ok(first.written.files.includes(recordFile("types", "packages/gallery")), "gallery's read what the build wrote")
    } finally {
        repo.done()
    }
})

void test("CI gives a runner to what moved: the changed package, and the dependants whose loaded files moved; the CLI's job stands on its own records", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const base = repo.commit()
        const jobsAfter = async (files: Readonly<Record<string, string>>, prepare?: (dir: string) => Promise<boolean>): Promise<readonly string[]> => {
            const plan = await affectedBy(repo.root, base, repo.commit(files))
            const dirs = plan.packages.map((pkg) => pkg.dir)
            const { reused } = await ciReuse(repo.root, base, plan.graph, dirs, scriptsIn(repo), prepare)
            return dirs.filter((dir) => !reused.includes(dir))
        }
        const built: string[] = []
        const build = (dir: string): Promise<boolean> => {
            built.push(dir)
            fakeBuild(repo.root, dir)
            return Promise.resolve(true)
        }
        assert.deepEqual(await jobsAfter({ "packages/grammar/package.json": manifestIn("2.0.0"), "packages/grammar/README.md": "prose\n" }, build), [], "a version and prose")
        assert.deepEqual(await jobsAfter({ "packages/heroicons/src/index.ts": "export const icon = 2\n" }, build), ["packages/heroicons"])
        assert.deepEqual(built, [], "nothing is built to say so")
        const inside = { "packages/grammar/src/tabs.ts": "// a word\nexport const tabs = 1\n" }
        assert.deepEqual(await jobsAfter(inside, build), ["packages/grammar", "packages/heroicons"], "its build writes the same files")
        assert.deepEqual(built, ["packages/grammar"], "built once for all of its dependants")
        assert.deepEqual(await jobsAfter(inside, () => Promise.resolve(false)), ["packages/gallery", "packages/grammar", "packages/heroicons"], "a red build proves nothing")
        assert.deepEqual(await jobsAfter(inside), ["packages/gallery", "packages/grammar", "packages/heroicons"], "nor does none")
        assert.deepEqual(await jobsAfter({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" }, build), ["packages/gallery", "packages/grammar", "packages/heroicons"], "a dependant loads what moved")
    } finally {
        repo.done()
    }
})
