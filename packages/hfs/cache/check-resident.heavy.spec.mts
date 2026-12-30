import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { appRepo, FILES, write, recordFs } from "../test/helpers/check-cache-structure-support.mts"
import { toolCacheDir } from "./run-log.mjs"
import { main, residentCheck } from "../src/main.mjs"
import { nativeOrchestrate } from "../test/fixtures/orchestrate.mts"
import { checkProgramFiles } from "../test/helpers/check-files-programs.mjs"
import { nativeTestNode } from "../test/fixtures/heavy-node.mts"
import { createArchitectureWatcher, selectedArchitecture } from "./architecture-index.mjs"
import { residentLint } from "../test/helpers/check-resident.mjs"
import ts from "typescript"
import { fileStamp, lookupsHold, noLookups, watchLookups } from "./source-program.mjs"

test("a file missed as a directory and a directory missed as a file keep the program until the requested kind appears", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resolution-kind-"))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    for (const folder of [true, false]) {
        const name = path.join(dir, folder ? "entry.json" : "source")
        if (folder) fs.writeFileSync(name, "{}")
        else fs.mkdirSync(name)
        const host = ts.createCompilerHost({})
        const lookups = noLookups()
        watchLookups(host, () => lookups)
        assert.equal(folder ? host.directoryExists?.(name) : host.fileExists(name), false)
        assert.equal(lookupsHold(lookups, fileStamp), true)
        const moved = (file: string) => file === dir ? "folder moved" : fileStamp(file)
        assert.equal(lookupsHold(lookups, moved), true)
        fs.rmSync(name, { recursive: true })
        if (folder) fs.mkdirSync(name)
        else fs.writeFileSync(name, "")
        assert.equal(lookupsHold(lookups, fileStamp), false)
    }
})

test("a resident HFS resolver is shared only while the app declaration is identical", async t => {
    const cwd = appRepo(t, FILES)
    const { residentResolver } = await import("../test/helpers/check-resident.mjs")
    const previous = residentResolver(cwd)
    assert.equal(residentResolver(cwd), previous)
    write(cwd, "hfs.json", "{")
    assert.throws(() => residentResolver(cwd))
    write(cwd, "hfs.json", String(FILES["hfs.json"]).replace("demo", "edited"))
    assert.notEqual(residentResolver(cwd), previous)
})

test("resident HFS updates only edited sources and recovers if its watcher loses events", t => {
    const a = "be/src/modules/domain/alpha/index.ts", b = "be/src/modules/domain/beta/index.ts"
    const files = { ...FILES, "package.json": '{"workspaces":["be/packages/*"]}', "be/packages/tools/package.json": '{"name":"@demo/tools"}', [a]: "export { b } from '../beta/index.js'\nexport const a = 1\n", [b]: "export const b = 2\n" }
    const repoRoot = appRepo(t, files)
    const events = t.mock.method(fs, "watch")
    const watcher = createArchitectureWatcher()
    t.after(() => { watcher.close() })
    const env = { STARCI_CACHE_HOME: path.join(repoRoot, ".scratch") }
    let reason = "", walks = 0, graphReads = 0, ownerWalk = false
    const check = (selected = [a]) => {
        const { value, accessed } = recordFs(repoRoot, () => selectedArchitecture({
            repoRoot, files: selected, tracked: Object.keys(files), env, explain: text => { reason = text }, watcher
        }))
        graphReads = [...accessed].filter(item => item.startsWith("readFileSync ") && item.endsWith("/architecture/be.json")).length
        ownerWalk = accessed.has("realpathSync be/src/modules/domain/beta")
        walks = [...accessed].filter(item => item.startsWith("readdirSync be/")).length
        const read = [...accessed].filter(name => name.startsWith("readFileSync be/") && name.endsWith(".ts")).map(name => name.slice(13))
        return { read: read.sort(), cycles: value.findings.filter(item => item.code === "ARCH_OWNER_CYCLE").length }
    }
    assert.equal(check().cycles, 0)
    // Node on Linux watches a tree by a watch of each folder through the same function; the one asked for is the recursive one.
    const handle = events.mock.calls.find(call => (call.arguments[1] as fs.WatchOptions | undefined)?.recursive)?.result as fs.FSWatcher
    assert.ok(handle)
    assert.deepEqual(check(), { read: [], cycles: 0 })
    assert.match(reason, /cycles reused/u)
    assert.equal(walks, 0)
    assert.equal(graphReads, 0)
    assert.equal(ownerWalk, false)
    const pair = [a, "be/src/notes.ts"]
    assert.deepEqual(check(pair).read, ["be/src/notes.ts"])
    assert.deepEqual(check().read, [])
    assert.deepEqual(check().read, [])
    assert.deepEqual(check(pair).read, [])
    const saved = () => fs.readFileSync(path.join(toolCacheDir(repoRoot, env), "architecture", "be.json"), "utf8")
    const snapshot = saved()
    write(repoRoot, a, files[a] + "// local\n")
    handle.emit("change", "change", a.slice(3))
    assert.deepEqual(check(), { read: [a], cycles: 0 })
    assert.match(reason, /cycles reused/u)
    assert.equal(saved(), snapshot)
    handle.emit("change", "change", a.slice(3))
    assert.deepEqual(check(), { read: [a], cycles: 0 })
    assert.match(reason, /0 scanned/u)
    // Synchronous edit before an event arrives, on the other end of the cycle.
    write(repoRoot, b, files[b] + "export { a } from '../alpha/index.js'\n")
    assert.deepEqual(check(), { read: [b], cycles: 1 })
    assert.match(reason, /cycles rebuilt/u)
    assert.equal(walks, 0)
    assert.notEqual(saved(), snapshot)
    assert.equal(check().cycles, 1)
    assert.match(reason, /cycles reused/u)
    write(repoRoot, a, "\n" + files[a])
    assert.deepEqual(check(), { read: [a], cycles: 1 })
    assert.match(reason, /cycles rebuilt/u)
    handle.emit("change", "change", "src/notes.ts")
    assert.deepEqual(check(), { read: ["be/src/notes.ts"], cycles: 1 })
    fs.writeFileSync(path.join(toolCacheDir(repoRoot, env), "architecture", "be.json"), "{}")
    assert.equal(check().cycles, 1)
    assert.match(reason, /reconcile/u)
    assert.equal(graphReads, 1)
    handle.emit("error", new Error("overflow"))
    write(repoRoot, b, files[b])
    const recovered = check()
    assert.equal(recovered.cycles, 0)
    assert.ok(recovered.read.includes("be/src/other.ts"))
    assert.deepEqual(check(), { read: [], cycles: 0 })
})

test("a selection follows re-exports and checks the affected imports without judging sibling edges", t => {
    const a = "be/src/modules/domain/alpha/index.ts"
    const privateA = "be/src/modules/domain/alpha/inside.ts"
    const b = "be/src/modules/domain/beta/index.ts"
    const c = "be/src/modules/domain/gamma/private.ts"
    const reader = "be/src/modules/domain/delta/index.ts"
    const files = {
        ...FILES, "package.json": "{}",
        [a]: "export const a = 1\n",
        [privateA]: "export const x = 1\n",
        [b]: "export { a } from '../alpha/index.js'\nexport { z } from '../gamma/private.js'\n",
        "be/src/modules/domain/beta/helper.ts": "import { a } from './index.js'\n",
        [c]: "export const z = 1\n",
        [reader]: "import { a } from '../beta/index.js'\n",
        "be/src/modules/domain/gamma/index.ts": "export const gamma = 1\n"
    }
    const repoRoot = appRepo(t, files)
    const watcher = createArchitectureWatcher()
    t.after(() => { watcher.close() })
    const env = { STARCI_CACHE_HOME: path.join(repoRoot, ".scope") }
    const check = (file: string, fresh = false) => {
        const { value, accessed } = recordFs(repoRoot, () => selectedArchitecture({
            repoRoot, files: [file], tracked: Object.keys(files), explain: () => undefined,
            env: fresh ? { STARCI_CACHE_HOME: path.join(repoRoot, ".fresh", String(++sequence)) } : env,
            watcher: fresh ? undefined : watcher
        }))
        return { value, accessed }
    }
    let sequence = 0
    check("be/src/other.ts")
    write(repoRoot, a, files[a] + "// body only\n")
    const first = check(a)
    assert.deepEqual([...first.value.expanded].sort(), ["be/src/modules/domain/beta/helper.ts", b, reader])
    assert.equal(first.accessed.has("readFileSync " + c), false)
    assert.equal(first.value.findings.some(item => item.code === "ARCH_OWNER_EXPORT_BYPASS"), false)
    assert.deepEqual(first.value, check(a, true).value)
    assert.ok(check(b).value.findings.some(item => item.code === "ARCH_OWNER_EXPORT_BYPASS" && item.line === 2))
    write(repoRoot, b, files[b].replace("alpha/index", "alpha/inside"))
    const changed = check(privateA)
    assert.ok(changed.value.findings.some(item => item.path === b && item.line === 1 && item.code === "ARCH_OWNER_EXPORT_BYPASS"))
    assert.equal(changed.value.findings.some(item => item.path === b && item.line === 2), false)
    assert.deepEqual(changed.value, check(privateA, true).value)
    assert.equal(check(a).value.expanded.has(b), false)
})

test("each of the 64 directed graphs on three owners reports exactly the cycles involving the chosen owner", t => {
    const owners = ["alpha", "beta", "gamma"]
    const file = (name: string) => "be/src/modules/domain/" + name + "/index.ts"
    const plain = "export type T = number\n"
    const files = { ...FILES, "package.json": "{}", ...Object.fromEntries(owners.map(name => [file(name), plain])) }
    const repoRoot = appRepo(t, files)
    const watcher = createArchitectureWatcher()
    t.after(() => { watcher.close() })
    const pairs = owners.flatMap(from => owners.filter(to => from !== to).map(to => ({ from, to })))
    const tracked = Object.keys(files)
    const env = { STARCI_CACHE_HOME: path.join(repoRoot, ".graphs") }
    // Gray code toggles one import per edit, covering every addition or removal state.
    for (let step = 0; step < 64; step++) {
        const mask = step ^ (step >> 1)
        const active = pairs.filter((_, i) => (mask & (1 << i)) !== 0)
        const edge = (a: string, b: string) => active.some(link => link.from === a && link.to === b)
        for (const name of owners) {
            const text = plain + active.filter(link => link.from === name).map(link =>
                "import type { T as " + link.to + " } from '../" + link.to + "/index.js'\n").join("")
            const target = file(name)
            if (fs.readFileSync(path.join(repoRoot, target), "utf8") !== text) write(repoRoot, target, text)
        }
        for (const name of owners) {
            const expected = owners.some(next => edge(name, next) && (edge(next, name) ||
                owners.some(last => edge(next, last) && edge(last, name))))
            const input = { repoRoot, tracked, env, files: [file(name)], explain: () => undefined }
            const result = selectedArchitecture({ ...input, watcher })
            assert.equal(result.findings.filter(item => item.code === "ARCH_OWNER_CYCLE").length, Number(expected), name + " mask " + mask)
            if (step % 8 === 0) {
                const cold = selectedArchitecture({ ...input, env: { STARCI_CACHE_HOME: path.join(repoRoot, ".cold", String(step), name) } })
                assert.deepEqual(result, cold)
            }
        }
    }
})

test("resident lint separates BE and FE and never widens literal file names", async t => {
    const be = "be/src/notes.ts", fe = "fe/apps/web/src/[id]/page.tsx"
    const sibling = "fe/apps/web/src/i/page.tsx"
    const files = { ...FILES, [fe]: "ok", [sibling]: "bad", "package.json": "{}" }
    const root = appRepo(t, files)
    const moduleFile = (name: string, content: string) => {
        write(root, "node_modules/" + name + "/package.json", JSON.stringify({ name, version: "1.0.0", main: "index.js" }))
        write(root, "node_modules/" + name + "/index.js", content)
    }
    for (const side of ["be", "fe"]) {
        const factory = side === "be" ? "starciBeConfig" : "starciFeConfig"
        moduleFile("@starci/eslint-canon-" + side, "exports.loadHfs = () => ({ grammar: 'core' }); exports." + factory +
            " = () => [{ files: ['src/**/*.ts', 'apps/*/src/**/*.tsx'] }]")
    }
    moduleFile("@starci/eslint-grammar", "exports.grammarConfig = () => []")
    moduleFile("eslint", `const fs = require('node:fs'), path = require('node:path')
        exports.ESLint = class {
            constructor(options) { this.options = options }
            lintFiles(names) {
                if (this.options.globInputPaths !== false) throw Error('file names must be literal')
                return names.map(name => {
                    const filePath = path.resolve(this.options.cwd, name)
                    const bad = fs.readFileSync(filePath, 'utf8') === 'bad'
                    return { filePath, messages: bad ? [{ ruleId: 'demo', severity: 2, message: 'bad' }] : [] }
                })
            }
        }`)
    const check = (...paths: string[]) => residentCheck(root, "lint", paths, Object.keys(files))
    assert.equal((await check(be)).checked, 1)
    assert.equal((await check(fe)).checked, 1)
    const mixed = await check(be, fe, be)
    assert.equal(mixed.checked, 2)
    assert.deepEqual(mixed.findings, [])
    write(root, be, "bad")
    assert.deepEqual((await check(fe, be)).findings.map(item => item.path), [be])
    assert.deepEqual((await check(fe)).findings, [])
    assert.deepEqual((await check(sibling)).findings.map(item => item.path), [sibling])
})

test("a resident compiler sees edits to selected sources and their imports without a saved verdict", async t => {
    const source = "be/src/other.ts"
    const cwd = appRepo(t, { ...FILES, "package.json": "{}", [source]: "import { notes } from './notes'\nexport const n: number = notes\n" })
    const check = async () => (await residentCheck(cwd, "types", [source], Object.keys(FILES))).findings.map(item => item.code)
    assert.deepEqual(await check(), [])
    write(cwd, "be/src/notes.ts", "export const notes = 'changed'\n")
    assert.deepEqual(await check(), ["TS_DIAGNOSTIC"])
    write(cwd, source, "import { notes } from './notes'\nexport const n: string = notes\n")
    assert.deepEqual(await check(), [])
    await assert.rejects(residentCheck(cwd, "types", ["../outside.ts"], ["../outside.ts"]))
    await assert.rejects(residentCheck(cwd, "audit", [source], [source]))
})

test("the resident and the cold compiler judge the same dependants of a changed signature", async t => {
    const a = "be/src/notes.ts", b = "be/src/other.ts"
    const files = { ...FILES, "package.json": "{}", [b]: "import { notes } from './notes'\nexport const n: number = notes\n" }
    const cwd = appRepo(t, files)
    write(cwd, a, "export const notes = 'changed'\n")
    const warm = await residentCheck(cwd, "types", [a], Object.keys(files))
    const again = await residentCheck(cwd, "types", [a], Object.keys(files))
    const cold = await checkProgramFiles({ gate: "types", repoRoot: cwd, files: [a], tracked: Object.keys(files), env: process.env,
        execute: nativeTestNode, run: () => { throw new Error("no build") }, explain: () => undefined })
    assert.deepEqual(cold.findings.map(item => item.path), [b])
    for (const answer of [warm, again]) {
        assert.deepEqual(answer.findings, cold.findings)
        assert.deepEqual(answer.expanded, cold.expanded)
    }
})

test("the resident lint judges the dependants the cold one judges", async t => {
    const a = "be/src/notes.ts", b = "be/src/other.ts"
    const files = { ...FILES, "package.json": "{}", [b]: "import { notes } from './notes'\nexport const n = notes\n" }
    const cwd = appRepo(t, files)
    const moduleFile = (name: string, content: string) => {
        write(cwd, "node_modules/" + name + "/package.json", JSON.stringify({ name, version: "1.0.0", main: "index.js" }))
        write(cwd, "node_modules/" + name + "/index.js", content)
    }
    moduleFile("@starci/eslint-canon-be", "exports.loadHfs = () => ({}); exports.starciBeConfig = () => [{ files: ['src/**/*.ts'] }]")
    moduleFile("eslint", `const path = require('node:path')
        exports.ESLint = class {
            constructor(options) { this.options = options }
            async lintFiles(names) { return names.map(name => ({ filePath: path.resolve(this.options.cwd, name), messages: [{ ruleId: 'demo', severity: 2, message: 'seen' }] })) }
        }`)
    write(cwd, a, "export const notes = 'changed'\n")
    const answer = await residentCheck(cwd, "lint", [a], Object.keys(files))
    assert.deepEqual(answer.findings.map(item => item.path).sort(), [a, b])
    assert.deepEqual(answer.expanded, [b])
    assert.equal(answer.checked, 2)
})

test("a resident check of a program that reads a built package judges that whole program", async t => {
    const source = "be/packages/tools/src/index.ts", wrong = "be/src/wrong.ts"
    const files = {
        ...FILES,
        "package.json": JSON.stringify({ workspaces: ["be", "be/packages/tools"] }),
        "be/package.json": JSON.stringify({ name: "@demo/be", dependencies: { "@demo/tools": "*" } }),
        "be/packages/tools/package.json": JSON.stringify({ name: "@demo/tools", main: "dist/index.js", types: "dist/index.d.ts", scripts: { build: "tsc" } }),
        "be/packages/tools/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true }, include: ["src/**/*.ts"] }),
        [source]: "export const tool = 1\n",
        [wrong]: "export const wrong: string = 1\n"
    }
    const cwd = appRepo(t, files)
    const answer = await residentCheck(cwd, "types", [source], Object.keys(files))
    assert.deepEqual(answer.findings.map(item => item.path), [wrong])
})

/** The app's Jest reduced to what the two paths call. A spec "loads" what it imports, fails when its text says so, and each path records that it ran. */
function fakeJest(cwd: string) {
    const trace = (name: string) => path.join(cwd, ".trace-" + name)
    const note = (name: string) => `require('node:fs').appendFileSync(${JSON.stringify(trace(name))}, 'x')`
    const module = (name: string, content: string) => {
        write(cwd, "node_modules/" + name + "/package.json", JSON.stringify({ name, version: "1.0.0", main: "index.js" }))
        write(cwd, "node_modules/" + name + "/index.js", content)
    }
    const specs = "require('node:fs').readdirSync(require('node:path').join(ROOT, 'src')).filter(name => name.endsWith('.spec.ts')).map(name => require('node:path').join(ROOT, 'src', name))"
    const failed = "require('node:fs').readFileSync(file, 'utf8').includes('broken')"
    module("jest", `exports.runCLI = async args => {
        ${note("resident")}
        const path = require('node:path'), ROOT = process.cwd()
        const testResults = args._.map(name => path.resolve(ROOT, name)).map(file => ({ testFilePath: file, numFailingTests: ${failed} ? 1 : 0, numPassingTests: ${failed} ? 0 : 1 }))
        return { results: { success: testResults.every(item => !item.numFailingTests), testResults } }
    }`)
    write(cwd, "node_modules/jest/bin/jest.js", `${note("cold")}
        const fs = require('node:fs'), path = require('node:path')
        let bad = 0
        for (const [at, name] of process.argv.slice(process.argv.indexOf('--runTestsByPath') + 1).entries()) {
            const file = path.resolve(name)
            const passed = !${failed}
            if (!passed) bad = 1
            fs.writeFileSync(path.join(process.env.STARCI_SPEC_COVERAGE_DIR, at + '.json'), JSON.stringify({ spec: name, passed, sources: {}, loaded: [] }))
        }
        process.exitCode = bad`)
    module("@jest/core", `exports.SearchSource = class { constructor(context) { this.root = context.root }
        findMatchingTests() { const ROOT = this.root; return { tests: ${specs}.map(path => ({ path })) } } }`)
    module("jest-config", "exports.readConfigs = async (argv, [rootDir]) => ({ configs: [{ displayName: { name: 'unit' }, rootDir }], globalConfig: {} })")
    module("jest-runtime", "exports.default = { createContext: async config => ({ root: config.rootDir, resolver: null, hasteFS: { exists: () => true, matchFiles: () => [] } }) }")
    module("jest-resolve-dependencies", `exports.DependencyResolver = class { resolve(file) {
        ${note("resolve")}
        const fs = require('node:fs'), path = require('node:path')
        return [...fs.readFileSync(file, 'utf8').matchAll(/from '(.+?)'/g)].map(found => path.resolve(path.dirname(file), found[1] + '.ts'))
    } }`)
    return (name: string) => fs.existsSync(trace(name)) ? fs.readFileSync(trace(name), "utf8").length : 0
}

test("a selection over the resident limit runs outside the worker with the same findings, one under it inside", async t => {
    const { RESIDENT_SPEC_LIMIT } = await import("../test/helpers/check-resident.mjs")
    const many = "be/src/many.ts", few = "be/src/few.ts"
    const spec = (name: string, source: string, text = "") => [`be/src/${name}.spec.ts`, `import '${source}'\nimport { x } from '${source}'\n${text}`] as const
    const files: Record<string, string> = { ...FILES, "package.json": "{}", [many]: "export const x = 1\n", [few]: "export const x = 2\n",
        ...Object.fromEntries(Array.from({ length: RESIDENT_SPEC_LIMIT + 1 }, (_, at) => spec("many" + at, "./many", at ? "" : "// broken\n"))),
        ...Object.fromEntries([spec("few", "./few", "// broken\n")]) }
    const cwd = appRepo(t, files)
    const ran = fakeJest(cwd)
    const run = async (file: string) => {
        let output = ""
        const resident = Object.assign((gate: string, paths: string[], tracked: string[]) => residentCheck(cwd, gate, paths, tracked), { install: async () => null })
        await main(["check", "--gate=test", "--files", file, "--json"], { cwd, env: {}, orchestrate: nativeOrchestrate, resident, stdout: text => { output += text }, stderr: () => {} })
        return JSON.parse(output) as { findings: { path: string }[], reasons: string[], reports: { checked: number }[] }
    }
    const small = await run(few)
    assert.deepEqual([ran("resident"), ran("cold")], [1, 0])
    assert.deepEqual(small.findings.map(item => item.path), ["be/src/few.spec.ts"])
    const resolved = ran("resolve")
    await residentCheck(cwd, "test", [many], Object.keys(files))
    const once = ran("resolve") - resolved
    const before = ran("resolve")
    const large = await run(many)
    assert.deepEqual([ran("resident"), ran("cold")], [1, 1])
    assert.equal(ran("resolve") - before, once, "the cold path takes the worker's selection")
    assert.deepEqual(large.findings.map(item => item.path), ["be/src/many0.spec.ts"])
    assert.equal(large.reports[0]?.checked, RESIDENT_SPEC_LIMIT + 1)
    assert.match(large.reasons.join(" "), /outside the resident worker/u)
})

// On Windows a recursive watch of a deleted folder reports its own absolute path without end; a warm worker would burn a core on it.
test("a watcher whose folder is deleted lets it go", { timeout: 30_000 }, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-hfs-watch-"))
    const watcher = createArchitectureWatcher()
    t.after(() => { watcher.close(); fs.rmSync(root, { recursive: true, force: true }) })
    write(root, "a.ts", "export const a = 1\n")
    const state = watcher.open(root, "key", new Set(["a.ts"]))
    assert.ok(state)
    let events = 0, closed = false
    state.handle.on("change", () => { events += 1 })
    state.handle.on("close", () => { closed = true })
    fs.rmSync(root, { recursive: true, force: true })
    for (let waited = 0; waited < 100 && !closed; waited++) await new Promise(resolve => setTimeout(resolve, 50))
    await new Promise(resolve => setTimeout(resolve, 200))
    assert.ok(closed, `the watcher is still open after ${String(events)} events`)
    assert.ok(events < 20, `${String(events)} events`)
})

// typescript-eslint's project service watches nothing on disk, so the worker has to tell it what changed before it lints.
test("the resident lint reads an imported file as it is now, whether or not that file was ever linted", async t => {
    const require = createRequire(import.meta.url)
    const cwd = appRepo(t, { ...FILES,
        "be/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true }, include: ["src/**/*.ts"] }),
        "be/src/notes.ts": "export const notes = 1\n",
        "be/src/other.ts": "import { notes } from './notes'\nexport const seen = notes\n",
        "be/eslint.config.mjs": `import parser from ${JSON.stringify(pathToFileURL(require.resolve("@typescript-eslint/parser")).href)}
const type = { create: context => ({ VariableDeclarator: node => {
    const services = context.sourceCode.parserServices
    context.report({ node, message: services.program.getTypeChecker().typeToString(services.getTypeAtLocation(node.id)) })
} }) }
export default [{ files: ["src/**/*.ts"], languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { seen: { rules: { type } } }, rules: { "seen/type": "error" } }]
`,
    })
    write(cwd, "node_modules/eslint/package.json", JSON.stringify({ name: "eslint", version: "10.0.0", main: "index.js" }))
    write(cwd, "node_modules/eslint/index.js", `module.exports = require(${JSON.stringify(require.resolve("eslint"))})`)
    const lint = async (...list: string[]) => {
        const answer = await residentLint({ cwd: path.join(cwd, "be"), cacheMode: "no-cache", pkg: "eslint", bin: "eslint", args: [], list })
        return (answer.results ?? []).map(result => (result as { messages: { message: string }[] }).messages.map(item => item.message))
    }
    assert.deepEqual(await lint("src/other.ts"), [["1"]])
    write(cwd, "be/src/notes.ts", "export const notes = 'never linted'\n")
    assert.deepEqual(await lint("src/other.ts"), [['"never linted"']])
    assert.deepEqual(await lint("src/notes.ts"), [['"never linted"']])
    write(cwd, "be/src/notes.ts", "export const notes = true\n")
    assert.deepEqual(await lint("src/other.ts"), [["true"]], "a file the worker linted is read again too")
    fs.rmSync(path.join(cwd, "be/src/notes.ts"))
    assert.doesNotMatch(String(await lint("src/other.ts")), /true/u, "a deleted file is gone")
})

test("a selection says of the named file what the whole check says of it alone: its place in the feature and its imports", t => {
    const named = "be/src/features/jobs/send/steps/send.processor.ts"
    const files = { ...FILES, "package.json": "{}", [named]: "import { gone } from './gone'\nexport const send = gone\n" }
    const repoRoot = appRepo(t, files)
    const result = selectedArchitecture({ repoRoot, env: {}, files: [named], tracked: Object.keys(files), explain: () => undefined })
    const codes = result.findings.filter(item => item.path === named).map(item => item.code)
    assert.ok(codes.includes("ARCH_INTERNAL_IMPORT_UNRESOLVED"), codes.join(" "))
    assert.ok(codes.includes("BE_FEATURE_SHAPE"), codes.join(" "))
})

test("the resident lint sees a file made after its last lint, under an import that did not resolve or resolved farther", async t => {
    const require = createRequire(import.meta.url)
    const cwd = appRepo(t, { ...FILES,
        "be/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true }, include: ["src/**/*.ts"] }),
        "be/src/near/index.ts": "export const near = 'folder'\n",
        "be/src/other.ts": "import { made } from './generated/made'\nimport { near } from './near'\nexport const first = made\nexport const second = near\n",
        "be/eslint.config.mjs": `import parser from ${JSON.stringify(pathToFileURL(require.resolve("@typescript-eslint/parser")).href)}
const type = { create: context => ({ VariableDeclarator: node => {
    const services = context.sourceCode.parserServices
    context.report({ node, message: services.program.getTypeChecker().typeToString(services.getTypeAtLocation(node.id)) })
} }) }
export default [{ files: ["src/**/*.ts"], languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { seen: { rules: { type } } }, rules: { "seen/type": "error" } }]
`,
    })
    write(cwd, "node_modules/eslint/package.json", JSON.stringify({ name: "eslint", version: "10.0.0", main: "index.js" }))
    write(cwd, "node_modules/eslint/index.js", `module.exports = require(${JSON.stringify(require.resolve("eslint"))})`)
    const lint = async (...list: string[]) => {
        const answer = await residentLint({ cwd: path.join(cwd, "be"), cacheMode: "no-cache", pkg: "eslint", bin: "eslint", args: [], list })
        return (answer.results ?? []).map(result => (result as { messages: { message: string }[] }).messages.map(item => item.message))
    }
    assert.deepEqual(await lint("src/other.ts"), [["any", '"folder"']])
    write(cwd, "be/src/generated/made.ts", "export const made = 7\n")
    assert.deepEqual(await lint("src/other.ts"), [["7", '"folder"']], "a missed name that is there now")
    write(cwd, "be/src/near.ts", "export const near = 'file'\n")
    assert.deepEqual(await lint("src/other.ts"), [["7", '"file"']], "a name that now resolves nearer")
})
