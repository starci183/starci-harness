import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { appRepo, FILES, write } from "../test/helpers/check-cache-structure-support.mts"
import { git } from "../cache/git.mjs"
import { dependantsOf, grownNames } from "../cache/exported-types.mjs"
import { comparable } from "../cache/source-program.mjs"
import { nativeTestNode } from "../test/fixtures/heavy-node.mts"
import { checkProgramFiles } from "./check-files-programs.mjs"
import type { JestEnvironment } from "../cache/test-family.mjs"

function input(repoRoot: string, files: string[]) {
    const reasons: string[] = []
    return { repoRoot, files, tracked: Object.keys(FILES), env: process.env, execute: nativeTestNode,
        run: () => { throw new Error("a file check must not launch a build") },
        explain: (reason: string) => { reasons.push(reason) }, reasons }
}

test("types checks only named files in the owning program without publishing build info", async t => {
    const cwd = appRepo(t, { ...FILES, "be/src/other.ts": "import { notes } from './notes'\nexport const n: string = notes\n" })
    const request = input(cwd, ["be/src/notes.ts"])
    request.execute = async child => {
        const result = await nativeTestNode(child)
        assert.equal(child.args.includes("--incremental"), false)
        assert.ok(child.args.includes("--tsBuildInfoFile"), "an incremental tsconfig still targets an isolated path")
        const table = child.args[2]
        assert.ok(table)
        assert.ok(Array.isArray(JSON.parse(fs.readFileSync(table, "utf8"))), "partial diagnostics must not generate a cache resolution map")
        return result
    }
    const result = await checkProgramFiles({ ...request, gate: "types" })
    assert.equal(result.checked, 1)
    assert.deepEqual(result.expanded, ["be/tsconfig.json"])
    assert.deepEqual(result.findings, [])
    const both = await checkProgramFiles({ ...request, files: [...request.files, "be/src/other.ts"], gate: "types" })
    assert.equal(both.checked, 2)
    assert.ok(both.findings.some(item => item.path === "be/src/other.ts" && item.code === "TS_DIAGNOSTIC"))
    assert.equal(fs.existsSync(path.join(cwd, "be/tsconfig.tsbuildinfo")), false)
    assert.ok(request.reasons.length > 0)
    const empty = await checkProgramFiles({ ...input(cwd, ["README.md"]), gate: "types" })
    assert.equal(empty.checked, 0)
})

test("root packages are separate programs and an excluded source receives no verdict", async t => {
    const source = "packages/a/src/a.ts", excluded = "packages/a/outside.ts"
    const files = {
        "packages/a/tsconfig.json": JSON.stringify({ include: ["src/**/*.ts"] }),
        "packages/b/tsconfig.json": JSON.stringify({ include: ["src/**/*.ts"] }),
        [source]: "export const a = 1\n", [excluded]: "export const invalid: string = 1\n",
        "packages/b/src/b.ts": "export const unrelated: string = 1\n"
    }
    const cwd = appRepo(t, files)
    const request = { ...input(cwd, [source]), tracked: Object.keys(files), gate: "types" as const }
    const result = await checkProgramFiles(request)
    assert.equal(result.checked, 1)
    assert.deepEqual(result.findings, [])
    assert.deepEqual(result.expanded, ["packages/a/tsconfig.json"])
    assert.equal((await checkProgramFiles({ ...request, files: [excluded] })).checked, 0)
})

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

const TYPES_APP = {
    "be/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["src/**/*.ts"] }),
    // Broken on purpose and imported by nobody: a check that judges it has widened past the dependants.
    "be/src/unrelated.ts": "export const unrelated: string = 1\n",
}

/** An app on a branch `lane` cut from `main`, so what the lane edits or commits differs from the merge base. */
function lane(t: TestContext, files: Record<string, string>) {
    const all: Record<string, string> = { "hfs.json": String(FILES["hfs.json"]), ".gitignore": "node_modules/\n", ...TYPES_APP, ...files }
    const cwd = appRepo(t, all)
    git(cwd, ["checkout", "-q", "-b", "lane"])
    const check = async (...named: string[]) => {
        const request = input(cwd, named)
        const result = await checkProgramFiles({ ...request, tracked: Object.keys(all), gate: "types" })
        return { ...result, reasons: request.reasons.join(" "), broken: [...new Set(result.findings.map(item => item.path))].sort() }
    }
    return { cwd, check }
}

const commit = (cwd: string) => {
    git(cwd, ["add", "-A", "be"])
    git(cwd, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "edit"])
}

const A = "be/src/a.ts", B = "be/src/b.ts", D = "be/src/d.ts", INDEX = "be/src/index.ts"
const NUMBER = "export const a = (): number => 1\n"
const TEXT = "export const a = (): string => 'x'\n"
const USES = "import { a } from './a'\nexport const b: number = a()\n"

test("a changed signature judges the importers and leaves an unrelated file out", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: USES, [D]: "import { b } from './b'\nexport const d: number = b\n" })
    write(cwd, A, TEXT)
    const result = await check(A)
    assert.deepEqual(result.broken, [B])
    assert.deepEqual(result.expanded.filter(file => file.startsWith("be/src/")), [B], "an explicit type stops the walk")
    assert.equal(result.checked, 2)
    assert.match(result.reasons, /exported types/iu)
})

test("a body-only change judges the named file alone", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: "import { a } from './a'\nexport const b: string = a()\n" })
    assert.deepEqual((await check(A)).broken, [], "a file that equals its base expands to nothing")
    write(cwd, A, "export const a = (): number => 2\n")
    const result = await check(A)
    assert.equal(result.checked, 1)
    assert.deepEqual(result.broken, [])
})

test("an inferred export carries the change onward", async t => {
    const { cwd, check } = lane(t, { [A]: "export const a = () => 1\n",
        [B]: "import { a } from './a'\nexport const b = a()\n",
        [D]: "import { b } from './b'\nexport const d: number = b\n" })
    write(cwd, A, "export const a = () => 'x'\n")
    assert.deepEqual((await check(A)).broken, [D])
})

test("an export typed by a name from a changed file carries the change onward", async t => {
    const { cwd, check } = lane(t, { [A]: "export interface Foo { x: number }\nexport declare function make(): Foo\n",
        [B]: "import { make } from './a'\nexport const y = make()\n",
        [D]: "import { y } from './b'\nexport const d: number = y.x\n" })
    write(cwd, A, "export interface Foo { x: string }\nexport declare function make(): Foo\n")
    assert.deepEqual((await check(A)).broken, [D])
})

test("a committed signature change still judges the importers", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: USES })
    write(cwd, A, TEXT)
    commit(cwd)
    assert.deepEqual((await check(A)).broken, [B])
})

test("a changed global declaration judges the whole program", async t => {
    const global = "be/src/global.ts"
    const { cwd, check } = lane(t, { [global]: "export {}\ndeclare global { const flag: number }\n", [B]: "export const b: number = flag\n" })
    write(cwd, global, "export {}\ndeclare global { const flag: string }\n")
    assert.deepEqual((await check(global)).broken, [B, "be/src/unrelated.ts"])
})

test("a barrel re-export passes the change to its readers", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [INDEX]: "export * from './a'\n", [B]: "import { a } from './index'\nexport const b: number = a()\n" })
    write(cwd, A, TEXT)
    assert.deepEqual((await check(A)).broken, [B])
})

// What a file that only gains a name reaches. Every reader below holds a type error of its own, so a reader that is judged shows.
const BROKEN = "export const broken: string = 1\n"
const GROWN = `${NUMBER}export const extra = (): number => 2\n`

test("a file that only gains an export judges none of those who take its other names", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: "import { a } from './a'\nexport const b = a()\n" + BROKEN, [D]: "import { b } from './b'\nexport const d = b\n" + BROKEN })
    write(cwd, A, GROWN)
    const result = await check(A)
    assert.deepEqual(result.broken, [])
    assert.equal(result.checked, 1)
})

test("a gained export judges who takes it, the module whole, or either through a barrel", async t => {
    for (const taking of ["import { extra } from './a'\nexport const e = extra\n", "import * as all from './a'\nexport const e = Object.keys(all)\n",
        "export const e = () => import('./a')\n", "import { extra } from './index'\nexport const e = extra\n", "import * as all from './index'\nexport type E = keyof typeof all\n", "export type E = import('./a').a\n"]) {
        const { cwd, check } = lane(t, { [A]: NUMBER, [INDEX]: "export * from './a'\n", [B]: taking + BROKEN, [D]: "import { a } from './index'\nexport const d = a()\n" + BROKEN })
        write(cwd, A, GROWN)
        assert.deepEqual((await check(A)).broken, [B], taking)
    }
})

test("a gained name that a barrel already had from elsewhere judges its readers", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, "be/src/h.ts": "export const extra = (): string => 'x'\n", [INDEX]: "export * from './a'\nexport * from './h'\n",
        [B]: "import { extra } from './index'\nexport const b: string = extra()\n" })
    assert.deepEqual((await check(A)).broken, [])
    write(cwd, A, GROWN)
    assert.deepEqual((await check(A)).broken, [B, INDEX], "two stars with one name hand out neither")
})

test("a new name that gives an old declaration another meaning counts as a moved type", async t => {
    const { cwd, check } = lane(t, { [A]: "export declare const when: Date\n", [B]: "import { when } from './a'\nexport const b: number = when.getTime()\n" })
    write(cwd, A, "export declare const when: Date\nexport interface Date { day: string }\n")
    assert.deepEqual((await check(A)).broken, [B])
})

test("a gained export beside a changed one, a changed comment or a new global module counts as a moved type", async t => {
    const augments = "export {}\ndeclare global { interface Array<T> { gone: T } }\n"
    for (const text of [`${TEXT}export const extra = 1\n`, `/** @deprecated */\n${GROWN}`, `import './new'\n${GROWN}`, `import { n } from './new'\n${NUMBER}export const extra: typeof n = n\n`]) {
        const { cwd, check } = lane(t, { [A]: NUMBER, [B]: `import { a } from './a'\nexport const b = a()\n${BROKEN}` })
        write(cwd, "be/src/new.ts", `${augments}export const n = 1\n`)
        write(cwd, A, text)
        assert.deepEqual((await check(A)).broken, [B], text)
    }
})

test("the names a declaration text gained, and what else is no gain", async () => {
    const ts = await import("typescript")
    const gained = (before: string, now: string) => { const names = grownNames(ts, before, now); return names && [...names].sort() }
    const base = "import { T } from './t';\nexport declare const a: T;\nexport { one } from './o';\n"
    assert.deepEqual(gained(base, base), [])
    assert.deepEqual(gained(base, "import { T, U } from './t';\nexport declare const a: T;\nexport interface More {\n    u: U;\n}\nexport declare function f(): void;\nexport { one, two as three } from './o';\nexport {};\n"), ["More", "f", "three"])
    for (const now of [
        base.replace("a: T", "a: T | 1"), base.replace("{ T } from './t'", "{ T } from './u'"), base.replace("export { one }", "export { two }"), base.replace("{ one }", "{ /** @deprecated */ one }"),
        `${base}export * from './more';\n`, `${base}export default T;\n`, `${base}declare global { interface X { y: 1 } }\n`, `${base}export declare function a(): void;\n`,
        `${base}interface T { n: 1 }\n`, `/// <reference types="node" />\n${base}`, `${base}export declare namespace N { const n: 1; }\n`, "import { T } from './t';\nexport { one } from './o';\n",
    ]) assert.equal(gained(base, now), null, now)
})

test("a deleted file judges those that imported it at the base", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: USES })
    fs.unlinkSync(path.join(cwd, A))
    assert.deepEqual((await check(A)).broken, [B])
})

test("without a trunk an edited file judges its importers transitively and says why", async t => {
    const { cwd, check } = lane(t, { [A]: NUMBER, [B]: USES, [D]: "import { b } from './b'\nexport const d: string = b\n" })
    git(cwd, ["branch", "-q", "-D", "main"])
    write(cwd, A, "export const a = (): number => 2\n")
    const result = await check(A)
    assert.deepEqual(result.broken, [D])
    assert.match(result.reasons, /no trunk/iu)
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

test("a body-only change is told from the file's own declarations, and no base program is built", async t => {
    const { cwd } = lane(t, { [A]: NUMBER, [B]: USES })
    const before = "export const a = (): number => 1\n"
    write(cwd, A, "export const a = (): number => 2\n")
    const ts = await import("typescript")
    const config = path.join(cwd, "be/tsconfig.json")
    const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })
    assert.ok(parsed)
    const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options })
    let built = 0
    const counted = { ...ts, createProgram: (...args: Parameters<typeof ts.createProgram>) => { built += 1; return ts.createProgram(...args) } } as unknown as Parameters<typeof dependantsOf>[0]["ts"]
    const ask = (base: string) => dependantsOf({ ts: counted, program, parsed, config, key: comparable },
        { files: [path.join(cwd, A)], changed: [path.join(cwd, A)], base: { [path.join(cwd, A)]: base } })
    assert.deepEqual(ask(before), [])
    assert.equal(built, 0)
    assert.deepEqual(ask("export const a = (): string => ''\n").map(file => path.basename(file)), ["b.ts"])
    assert.equal(built, 1)
})

test("a file proven unmoved still moves through what it imports", async t => {
    const C = "be/src/c.ts"
    const { cwd, check } = lane(t, { [A]: NUMBER, [C]: "import { a } from './a'\nexport const c: typeof a = a\n",
        [B]: "import { c } from './c'\nexport const b: number = c()\n" })
    write(cwd, A, TEXT)
    write(cwd, C, "import { a } from './a'\nexport const c: typeof a = a // edited\n")
    assert.deepEqual((await check(A, C)).broken, [B])
})

test("a package installed twice does not break the base program", async t => {
    const copy = (folder: string) => ({
        [`${folder}/package.json`]: JSON.stringify({ name: "twice", version: "1.0.0", types: "index.d.ts" }),
        [`${folder}/index.d.ts`]: "export declare const twice: number\n",
    })
    const { cwd, check } = lane(t, {
        ...copy("be/node_modules/twice"), ...copy("be/node_modules/other/node_modules/twice"),
        "be/node_modules/other/package.json": JSON.stringify({ name: "other", version: "1.0.0", types: "index.d.ts" }),
        "be/node_modules/other/index.d.ts": "export { twice as again } from 'twice'\n",
        [A]: "import { twice } from 'twice'\nimport { again } from 'other'\nexport const a = (): number => twice + again\n",
        [B]: USES,
        // A file git does not know counts as added, and then the two programs no longer share their files.
        ".gitignore": "node_modules/\n__generated__/\n",
    })
    write(cwd, A, "import { twice } from 'twice'\nimport { again } from 'other'\nexport const a = (): string => String(twice + again)\n")
    assert.deepEqual((await check(A)).broken, [B])
})
