// The recorder of a gate step (read-trace.ts) and the reader of its notes (step-reads.ts), over real Node processes in a throwaway repository: what each way of reading a
// file becomes in the record. A way of reading that is not seen here would let a record stand after what it read has changed.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { ownerReads } from "./step-reads.js"
import type { OwnerReads } from "./step-reads.js"
import { READS_FOLDER, READS_OWNER, READS_ROOT } from "./read-names.js"
import { viewTree } from "./tree-view.js"

const PRELOAD = new URL("./read-trace.js", import.meta.url).href
const LOCK = JSON.stringify({ packages: { "node_modules/left": { version: "1.0.0", integrity: "a" }, "node_modules/@starci/b": { version: "1.0.0", resolved: "file:../b" } } })

/** Two packages, `a` with a copy of `b` and a package of npm installed. `files` are tracked beside them, `loose` are not. */
const FILES: Readonly<Record<string, string>> = {
    "packages/a/package.json": JSON.stringify({ name: "@starci/a", version: "1.0.0", type: "module", scripts: { build: "x" } }),
    "packages/a/package-lock.json": LOCK,
    "packages/a/data/one.txt": "1",
    "packages/a/data/two.txt": "2",
    "packages/a/lib.js": "export const lib = 1\n",
    "packages/b/package.json": JSON.stringify({ name: "@starci/b", version: "1.0.0", type: "module", scripts: { build: "x" }, exports: "./dist/index.js" }),
    "infra/roles.yaml": "roles\n",
}
const LOOSE: Readonly<Record<string, string>> = {
    "packages/b/dist/index.js": "export const b = 1\n",
    "packages/a/node_modules/@starci/b/package.json": FILES["packages/b/package.json"] ?? "",
    "packages/a/node_modules/@starci/b/dist/index.js": "export const b = 1\n",
    "packages/a/node_modules/left/package.json": JSON.stringify({ name: "left", version: "1.0.0", main: "index.js" }),
    "packages/a/node_modules/left/index.js": "module.exports = 1\n",
}

/** Runs `code` as a module of package `a` (a spec file when `spec`), watched, and answers what the record would name. */
const readsOf = (code: string, options: { readonly spec?: boolean; readonly loose?: Readonly<Record<string, string>>; readonly tracked?: Readonly<Record<string, string>> } = {}): Map<string, OwnerReads> => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "starci-reads-of-")))
    const notes = mkdtempSync(join(tmpdir(), "starci-reads-notes-"))
    try {
        const script = options.spec === true ? "packages/a/some.spec.js" : "packages/a/run.js"
        const tracked: Readonly<Record<string, string>> = { ...FILES, ...options.tracked, [script]: code }
        for (const [path, text] of Object.entries({ ...tracked, ...LOOSE, ...options.loose })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
        }
        const inherited = Object.entries(process.env).filter(([name]) => name !== READS_OWNER && name !== "NODE_TEST_CONTEXT")
        const env = { ...Object.fromEntries(inherited), [READS_FOLDER]: notes, [READS_ROOT]: root, NODE_OPTIONS: `--import=${PRELOAD}` }
        const run = spawnSync(process.execPath, options.spec === true ? ["--test", "some.spec.js"] : ["run.js"], { cwd: join(root, "packages/a"), env, encoding: "utf8" })
        assert.equal(run.status, 0, `${run.stdout}${run.stderr}`)
        writeFileSync(join(root, ".gitignore"), "dist/\n*.mjs\n")
        spawnSync("git", ["init", "-q"], { cwd: root })
        const tree = viewTree(root, new Map(Object.keys(tracked).map((path) => [path, "1"])), () => "whole")
        return ownerReads(notes, { root, tree, dir: "packages/a" })
    } finally {
        rmSync(root, { recursive: true, force: true })
        rmSync(notes, { recursive: true, force: true })
    }
}

const inputsOf = (code: string, options: Parameters<typeof readsOf>[1] = {}): ReadonlySet<string> => readsOf(code, options).get("")?.inputs ?? new Set()

const ONE = "f packages/a/data/one.txt"
const WHOLE = "w packages/a"

void test("the recorder starts before a child's own preload and sees what it reads", () => {
    const preload = 'import fs from "node:fs"; fs.readFileSync("data/one.txt")'
    const child = (extra: string): string => `import { spawnSync } from "node:child_process"
        import assert from "node:assert/strict"
        const child = spawnSync(process.execPath, ["-e", "1"], { encoding: "utf8", env: { NODE_OPTIONS: "--import=data:text/javascript,${encodeURIComponent(preload)}${extra}" } })
        assert.equal(child.status, 0, child.stderr)`
    assert.ok(inputsOf(child("")).has(ONE))
    assert.ok(inputsOf(child(` --import=${PRELOAD}`)).has(ONE))
})

void test("every way of reading a file names it by its content", () => {
    const ways: Readonly<Record<string, string>> = {
        readFileSync: 'import { readFileSync } from "node:fs"; readFileSync("data/one.txt")',
        "the default export": 'import fs from "node:fs"; fs.readFileSync("data/one.txt")',
        "a promise": 'import { readFile } from "node:fs/promises"; await readFile("data/one.txt")',
        "a file handle": 'import { open } from "node:fs/promises"; const file = await open("data/one.txt"); await file.readFile(); await file.close()',
        "a stream": 'import { createReadStream } from "node:fs"; for await (const each of createReadStream("data/one.txt")) void each',
        "a URL": 'import { readFileSync } from "node:fs"; readFileSync(new URL("data/one.txt", import.meta.url))',
        "a copy": 'import { copyFileSync } from "node:fs"; copyFileSync("data/one.txt", "copy.txt")',
        "its size": 'import { statSync } from "node:fs"; statSync("data/one.txt").size',
        "another node": 'import { spawnSync } from "node:child_process"; spawnSync(process.execPath, ["-e", "require(\'fs\').readFileSync(\'data/one.txt\')"], { env: {} })',
        "a worker": 'import { Worker } from "node:worker_threads"; import { once } from "node:events"; import { writeFileSync } from "node:fs"; writeFileSync("thread.js", "import { readFileSync } from \'node:fs\'; readFileSync(\'data/one.txt\')"); await once(new Worker("./thread.js", { env: {} }), "exit")',
    }
    for (const [way, code] of Object.entries(ways)) assert.ok(inputsOf(code).has(ONE), way)
})

void test("a module, a missing file, a folder's names and a folder with all in it are named as what they are", () => {
    const loaded = inputsOf('import "./lib.js"')
    assert.ok(loaded.has("f packages/a/lib.js") && loaded.has("j packages/a/package.json"), "the module, and the manifest that says how it loads")
    assert.ok(inputsOf('import { existsSync } from "node:fs"; existsSync("data/three.txt")').has("e packages/a/data/three.txt"))
    assert.ok(inputsOf('import { readdirSync } from "node:fs"; readdirSync("data")').has("l packages/a/data"))
    assert.ok(inputsOf('import { readdirSync } from "node:fs"; readdirSync("data", { recursive: true })').has("g packages/a/data"))
    assert.ok(inputsOf('import { cpSync } from "node:fs"; cpSync("data", "copy", { recursive: true })').has("t packages/a/data"))
    assert.ok(inputsOf('await import("./gone.js").catch(() => undefined)').has("e packages/a/gone.js"))
})

void test("a file URL probed as a literal filename keeps a conservative input without exposing the checkout", () => {
    const reads = inputsOf('import { existsSync, readFileSync } from "node:fs"; existsSync(import.meta.url); readFileSync(new URL("data/one.txt", import.meta.url))')
    assert.ok(reads.has(ONE))
    assert.ok(reads.has(WHOLE))
    assert.ok(![...reads].some((input) => input.includes("file:") || input.includes("starci-reads-of-")))
})

void test("synthetic module names containing a Windows or POSIX file path never become package names", () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "starci-probes-")))
    try {
        const tree = viewTree(root, new Map(Object.keys(FILES).map((path) => [path, "1"])), () => "whole")
        const home = root.replaceAll("\\", "/") + "/packages/a"
        const missing = (name: string): string => JSON.stringify({ name, from: home + "/run.js" })
        for (const file of ["C:\\fixture\\dist\\worker.js", "C:/fixture/dist/worker.js", "/work/fixture/dist/worker.js"]) {
            const notes = ["{}", `r\t1\t${home}/data/one.txt`, `m\t2\t${missing("left")}`, `m\t3\t${missing("runner-" + file)}`]
            writeFileSync(join(root, "worker.reads"), notes.join("\n"))
            const reads = ownerReads(root, { root, tree, dir: "packages/a" }).get("")?.inputs
            assert.ok(reads !== undefined && reads.has(ONE) && reads.has("x packages/a left"))
            assert.ok(reads.has(WHOLE))
            assert.ok(![...reads].some((input) => input.includes("runner-") || input.includes("fixture")))
        }
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
    const regular = inputsOf('await import("@scope/name/part").catch(() => undefined)')
    assert.ok(regular.has("x packages/a @scope/name") && !regular.has(WHOLE))
})

void test("an installed package is what the lockfile says of it, a copy of a sibling the sibling's built file", () => {
    assert.ok(inputsOf('import "left"').has("x packages/a left"))
    assert.ok(inputsOf('await import("right").catch(() => undefined)').has("x packages/a right"), "one that is not there may come")
    const sibling = inputsOf('import "@starci/b"')
    assert.ok(sibling.has("Of packages/b/dist/index.js") && sibling.has("j packages/b/package.json"), [...sibling].join(", "))
    assert.ok(!sibling.has(WHOLE))
    const stale = inputsOf('import "@starci/b"', { loose: { "packages/a/node_modules/@starci/b/dist/index.js": "export const b = 0\n" } })
    assert.ok(stale.has(WHOLE), "a copy that is not what the sibling holds")
})

void test("what is not there in another package is a build's to bring only where git ignores it", () => {
    const looked = (path: string): readonly string[] => [...inputsOf(`import { existsSync } from "node:fs"; existsSync("${path}")`)].filter((input) => input.includes("gone"))
    assert.deepEqual(looked("../b/src/gone.d.ts"), ["e packages/b/src/gone.d.ts"], "a source: the tree says it")
    assert.deepEqual(looked("../b/src/gone.mjs"), ["e packages/b/src/gone.mjs", "Of packages/b/src/gone.mjs"], "built beside its source")
    assert.deepEqual(looked("../b/gone/dist"), ["e packages/b/gone/dist", "Of packages/b/gone/dist"], "a folder")
    assert.deepEqual(looked("../b/dist/gone.js"), ["Of packages/b/dist/gone.js"])
})

void test("what git ignores decides that no build brings a file, so a pattern more is a change", () => {
    const code = 'import { existsSync } from "node:fs"; existsSync("../b/src/gone.d.ts")'
    const read = (tracked: Readonly<Record<string, string>>): readonly string[] => [...inputsOf(code, { tracked })].filter((input) => input.endsWith(".gitignore")).toSorted((left, right) => (left < right ? -1 : 1))
    assert.deepEqual(read({ "packages/b/src/here.ts": "" }), ["e .gitignore", "e packages/.gitignore", "e packages/b/.gitignore", "e packages/b/src/.gitignore"], "none is there: one that appears is a change")
    assert.deepEqual(read({ ".gitignore": "dist/\n", "packages/b/.gitignore": "*.log\n" }), ["e packages/.gitignore", "f .gitignore", "f packages/b/.gitignore"])
    assert.deepEqual([...inputsOf('import { existsSync } from "node:fs"; existsSync("../b/dist/gone.js")')].filter((input) => input.endsWith(".gitignore")), [], "an ignored one is the build's already")
})

void test("what a step wrote before it read it is its own work, what it cannot be followed into is the whole source", () => {
    assert.ok(![...inputsOf('import { readFileSync, writeFileSync } from "node:fs"; writeFileSync("own.txt", "x"); readFileSync("own.txt")')].some((input) => input.includes("own.txt")))
    const changed = 'import { readFileSync, writeFileSync } from "node:fs"; writeFileSync("dist/x.js", readFileSync("dist/x.js", "utf8") + "2")'
    assert.ok(inputsOf(changed, { loose: { "packages/a/dist/x.js": "1\n" } }).has("Of packages/a/dist/x.js"), "a file it read and then wrote, in the same millisecond too")
    assert.ok(inputsOf('import { spawnSync } from "node:child_process"; spawnSync("git", ["status"])').has(WHOLE), "git in the repository")
    assert.ok(!inputsOf('import { spawnSync } from "node:child_process"; import { tmpdir } from "node:os"; spawnSync("git", ["status"], { cwd: tmpdir() })').has(WHOLE), "git somewhere else")
    assert.ok(inputsOf('import { Worker } from "node:worker_threads"; import { once } from "node:events"; await once(new Worker("1", { eval: true }), "exit")').has(WHOLE), "a worker that runs a text")
    assert.ok(inputsOf('import { execSync } from "node:child_process"; execSync("echo x")').has(WHOLE), "a shell")
})

void test("a POSIX read before removal reaches the root and remains an input, a later read under the removal does not", () => {
    const notes = mkdtempSync(join(tmpdir(), "starci-posix-"))
    try {
        const dist = "/repo/packages/a/dist"
        writeFileSync(join(notes, "build.reads"), ["{}", `r\t1\t${dist}/old.js`, `d\t2\t${dist}`, `s\t3\t${dist}/new.js`].join("\n"))
        // A synchronous loop at the root would also block the test runner's timer.
        const code = `
            import { ownerReads } from ${JSON.stringify(new URL("./step-reads.js", import.meta.url).href)}
            import { viewTree } from ${JSON.stringify(new URL("./tree-view.js", import.meta.url).href)}
            const tree = viewTree("/repo", new Map(), () => "whole")
            const reads = ownerReads(process.argv[1], { root: "/repo", dir: "packages/a", tree })
            console.log(JSON.stringify([...reads.get("").inputs]))
        `
        const run = spawnSync(process.execPath, ["--input-type=module", "-e", code, notes], { timeout: 10000, encoding: "utf8" })
        assert.ifError(run.error)
        assert.equal(run.status, 0, run.stderr)
        assert.deepEqual(JSON.parse(run.stdout), ["Of packages/a/dist/old.js"])
    } finally {
        rmSync(notes, { recursive: true, force: true })
    }
})

void test("what lies in a folder the step emptied itself is its own work: a build that begins by removing its output reads nothing of an earlier one", () => {
    const loose = { "packages/a/dist/old.js": "1\n" }
    const inDist = (code: string): string[] => [...inputsOf(`import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; ${code}`, { loose })].filter((input) => /packages\/a\/(?:dist|data)/u.test(input))
    const empty = 'rmSync("dist", { recursive: true, force: true })'
    assert.deepEqual(inDist(`${empty}; existsSync("dist"); existsSync("dist/old.js"); mkdirSync("dist"); writeFileSync("dist/new.js", "1"); readdirSync("dist", { recursive: true }); readFileSync("dist/new.js")`), [])
    assert.deepEqual(inDist(`readFileSync("dist/old.js"); ${empty}; existsSync("dist")`), ["Of packages/a/dist/old.js"], "what it read before that is not")
    const failing = 'try { rmSync("dist/old.js/x", { recursive: true, force: false }) } catch {}'
    assert.deepEqual(inDist(`${failing}; existsSync("dist/old.js/x/y")`), ["Of packages/a/dist/old.js/x", "Of packages/a/dist/old.js/x/y"], "nor is a folder it failed to remove")
    assert.deepEqual(inDist('rmSync("data", { recursive: true }); existsSync("data/one.txt")'), ["e packages/a/data", "e packages/a/data/one.txt"], "nor is what the commit holds")
})

void test("what is moved or linked into place is read where it comes from", () => {
    const moved = 'import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"; rmSync("dist", { recursive: true, force: true }); mkdirSync("dist"); renameSync("data/one.txt", "dist/one.txt"); readFileSync("dist/one.txt")'
    assert.ok(inputsOf(moved).has(ONE), "a file renamed")
    assert.ok(inputsOf('import { renameSync } from "node:fs"; renameSync("data", "moved")').has("t packages/a/data"), "a folder renamed")
    const linked = (make: string): string => `import { linkSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs"; import { tmpdir } from "node:os"; import { join, resolve } from "node:path"; const out = mkdtempSync(join(tmpdir(), "starci-reads-link-")); ${make}`
    assert.ok(inputsOf(linked('symlinkSync(resolve("data"), join(out, "data"), "junction"); readFileSync(join(out, "data/one.txt"))')).has("t packages/a/data"), "a folder linked to from elsewhere")
    assert.ok(inputsOf(linked('linkSync("data/one.txt", "one.txt"); readFileSync("one.txt")')).has(ONE), "a second name of a file")
    assert.ok(inputsOf(linked('symlinkSync("one.txt", "data/three", "junction")')).has(ONE), "a target counts from the folder of its link")
})

void test("the folder of an install is what the lockfile says, and the recorder's own files are no input: the judging code of every key holds them", () => {
    const installed = [...inputsOf('import { existsSync, readdirSync } from "node:fs"; existsSync("node_modules"); readdirSync("node_modules")')]
    assert.ok(installed.includes("x packages/a *"))
    assert.deepEqual(installed.filter((input) => input.startsWith("O")), [])
    const cli = { "cli/package.json": "{}", "cli/dist/shared/release/read-trace.js": "1\n", "cli/dist/shared/release/read-trace.js.map": "{}", "cli/dist/main.js": "1\n" }
    const read = (file: string): string[] => [...inputsOf(`import { readFileSync } from "node:fs"; readFileSync("../../cli/dist/${file}")`, { loose: cli })].filter((input) => input.includes("cli"))
    assert.deepEqual([...read("shared/release/read-trace.js"), ...read("shared/release/read-trace.js.map")], [])
    assert.deepEqual(read("main.js"), ["Of cli/dist/main.js"])
})

void test("a watched process sees the environment it would have, and one that notes for somebody else keeps its own folder", () => {
    const own = 'import assert from "node:assert"; import { spawnSync } from "node:child_process"; for (const name of ["NODE_OPTIONS", "STARCI_READS", "STARCI_READS_ROOT", "STARCI_READS_OWNER"]) assert.equal(process.env[name], undefined); const child = spawnSync(process.execPath, ["-p", "String(process.env.NODE_OPTIONS)"], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "--no-warnings" } }); assert.equal(child.stdout.trim(), "--no-warnings")'
    assert.ok(!inputsOf(own).has(WHOLE))
    assert.ok(readsOf(own, { spec: true }).get("packages/a/some.spec.js")?.inputs.has(WHOLE) === false, "a spec file sees nothing either")
    assert.ok(inputsOf('import { spawnSync } from "node:child_process"; spawnSync(process.execPath, ["-e", "1"], { env: { STARCI_READS: "elsewhere" } })').has(WHOLE), "what it reads is not known here")
})

void test("each spec file of a test run has its own reads, a process it starts among them", () => {
    const reads = readsOf('import { spawnSync } from "node:child_process"; import test from "node:test"; test("x", () => { spawnSync(process.execPath, ["-e", "require(\'fs\').readFileSync(\'data/one.txt\')"]) })', { spec: true })
    assert.ok(reads.get("packages/a/some.spec.js")?.inputs.has(ONE), JSON.stringify([...reads.keys()]))
    assert.ok(reads.get("")?.inputs.has(ONE) !== true)
})

/** A script of npm's own folder, which asks the lockfile what is installed as npm does. */
const NPM_READS = { "packages/a/node_modules/npm/lib/lock.cjs": 'require("node:fs").promises.readFile("package-lock.json", "utf8")\n' }

void test("the lockfile npm looks at counts as what is installed, the one anybody else reads as its content", () => {
    const byNpm = inputsOf('import "./node_modules/npm/lib/lock.cjs"', { loose: NPM_READS })
    assert.ok(byNpm.has("x packages/a *") && byNpm.has("j packages/a/package.json"), [...byNpm].join("\n"))
    assert.ok(!byNpm.has("f packages/a/package-lock.json"), "a new version of the package itself moves nothing npm asked for")
    assert.ok(inputsOf('import { readFileSync } from "node:fs"; readFileSync("package-lock.json")').has("f packages/a/package-lock.json"))
})

void test("the runner's list of spec files is no input of each, a folder anybody else goes through is", () => {
    const runner = 'import { existsSync, globSync, realpathSync } from "node:fs"; for (const file of globSync("*.spec.js")) realpathSync(file); existsSync("data/one.txt")\n'
    const listed = inputsOf('import { spawnSync } from "node:child_process"; const run = spawnSync(process.execPath, ["scripts/node-test.mjs"]); if (run.status !== 0) throw new Error(String(run.stderr))', { loose: { "packages/a/scripts/node-test.mjs": runner, "packages/a/x.spec.js": "" } })
    assert.deepEqual([...listed].filter((input) => /^O?g |\.spec\.js$/u.test(input)), [])
    assert.ok(listed.has("e packages/a/data/one.txt") || listed.has(ONE), "what else the runner asks for still counts")
    assert.ok(inputsOf('import { globSync } from "node:fs"; globSync("*.spec.js")').has("g packages/a"))
})

void test("a manifest asked for its place counts without its version, one that is loaded or read counts by its content", () => {
    const own = "f packages/a/package.json"
    for (const place of ['import { createRequire } from "node:module"; createRequire(import.meta.url).resolve("./package.json")', 'import.meta.resolve("./package.json")']) {
        const asked = inputsOf(place)
        assert.ok(asked.has("j packages/a/package.json") && !asked.has(own), [place, ...asked].join("\n"))
    }
    const ways: Readonly<Record<string, string>> = {
        "a require": 'import { createRequire } from "node:module"; createRequire(import.meta.url)("./package.json")',
        "an import": 'import manifest from "./package.json" with { type: "json" }; void manifest',
        "an import at run time": 'await import("./package.json", { with: { type: "json" } })',
        "a read of the place it was found at": 'import { readFileSync } from "node:fs"; import { createRequire } from "node:module"; readFileSync(createRequire(import.meta.url).resolve("./package.json"))',
        "a require in a CommonJS file": 'import "./manifest.cjs"',
    }
    for (const [way, code] of Object.entries(ways)) assert.ok(inputsOf(code, { loose: { "packages/a/manifest.cjs": 'require("./package.json")\n' } }).has(own), way)
})

void test("a node_modules folder git holds is a fixture: its files count by content, a missing one as missing", () => {
    const fixture = "packages/a/fixtures/node_modules/kit/index.js"
    const code = `import { existsSync, readFileSync } from "node:fs"; readFileSync("fixtures/node_modules/kit/index.js"); existsSync("fixtures/node_modules/gone/package.json")`
    const reads = readsOf(code, { tracked: { [fixture]: "1" } }).get("")?.inputs ?? new Set<string>()
    assert.ok(reads.has(`f ${fixture}`) && reads.has("e packages/a/fixtures/node_modules/gone/package.json"), [...reads].join("\n"))
    assert.ok(!reads.has(WHOLE))
    assert.ok(inputsOf(code, { loose: { [fixture]: "1" } }).has(WHOLE), "the same folder outside git is an install nothing names")
})
