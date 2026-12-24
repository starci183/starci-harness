// `starci npm ci` and `starci npm install` on real folders with npm played by the spec: another checkout's packages never change, and a failure puts everything back.
import assert from "node:assert/strict"
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { Refusal } from "../../shared/errors.js"
import type { RunRequest, RunResult } from "../../shared/heavy/index.js"
import { cleanInstall } from "./ci.js"
import { installRoot, setAside } from "./detach.js"
import { installPackages } from "./install.js"
import type { NpmPorts } from "./install.js"

const refusal = (code: string) => (error: unknown): boolean => error instanceof Refusal && error.code === code
const link = (target: string, path: string): void => { symlinkSync(target, path, process.platform === "win32" ? "junction" : "dir") }
const read = (...path: string[]): string => readFileSync(join(...path), "utf8")

const MANIFEST = JSON.stringify({ name: "app", version: "1.0.0", dependencies: { old: "1.0.0" } })
const LOCK = JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "app" }, "node_modules/old": { version: "1.0.0" } } })

/** A checkout and, beside it, the shared install its packages may come from. */
const world = (t: TestContext): { readonly app: string; readonly shared: string } => {
    const root = mkdtempSync(join(tmpdir(), "starci-npm-install-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    const app = join(root, "app")
    const shared = join(root, "shared")
    mkdirSync(app)
    mkdirSync(join(shared, "old"), { recursive: true })
    writeFileSync(join(shared, "old", "index.js"), "old")
    writeFileSync(join(app, "package.json"), MANIFEST)
    writeFileSync(join(app, "package-lock.json"), LOCK)
    return { app, shared }
}

/** An npm that empties node_modules through whatever it is, as the real one does, then writes what it was asked for. */
const npm = (options: { readonly exitCode?: number; readonly spec?: string } = {}): { readonly ports: NpmPorts; readonly asked: RunRequest[]; readonly locks: string[] } => {
    const asked: RunRequest[] = []
    const locks: string[] = []
    const ports: NpmPorts = {
        say: () => undefined,
        lock: async (root, work) => {
            locks.push(root)
            return work()
        },
        run: (request) => {
            asked.push(request)
            const modules = join(request.cwd, "node_modules")
            for (const name of ["old", ".starci-hardlinked"]) rmSync(join(modules, name), { recursive: true, force: true })
            mkdirSync(join(modules, "fresh"), { recursive: true })
            writeFileSync(join(modules, "fresh", "index.js"), "fresh")
            const manifest = JSON.parse(read(request.cwd, "package.json")) as { dependencies: Record<string, string> }
            manifest.dependencies.fresh = options.spec ?? "2.0.1"
            if (request.argv[1] === "install") writeFileSync(join(request.cwd, "package.json"), JSON.stringify(manifest))
            const exitCode = options.exitCode ?? 0
            const at = "2026-12-24T00:00:00.000Z"
            return Promise.resolve<RunResult>({ id: "r1", state: exitCode === 0 ? "passed" : "failed", exitCode, stdout: "npm out", stderr: "npm err", peakMb: 10, queuedAt: at, startedAt: at, endedAt: at, ...(exitCode === 0 ? {} : { reason: `exit ${String(exitCode)}` }) })
        },
    }
    return { ports, asked, locks }
}

void test("install writes exact versions, asks npm without a shell, and holds the lock of the folder", async (t) => {
    const { app } = world(t)
    const { ports, asked, locks } = npm()
    const done = await installPackages({ dir: app, packages: ["fresh@^2.0.0"], dev: false }, ports)
    assert.deepEqual(done.saved, ["fresh@2.0.1"])
    assert.deepEqual(asked[0]?.argv, ["npm", "install", "--save-exact", "--no-audit", "--no-fund", "--", "fresh@^2.0.0"])
    assert.equal(asked[0].kind, "install")
    assert.equal(asked[0].label, "npm install", "the label never holds the arguments")
    assert.deepEqual(locks, [app])
})

void test("install refuses a range npm left in the manifest and puts the manifest back", async (t) => {
    const { app } = world(t)
    await assert.rejects(installPackages({ dir: app, packages: ["fresh"], dev: false }, npm({ spec: "^2.0.1" }).ports), refusal("NPM_NOT_EXACT"))
    assert.equal(read(app, "package.json"), MANIFEST)
})

void test("install takes registry packages by name, never an option, a path, a URL or an alias", async (t) => {
    const { app } = world(t)
    const { ports, asked } = npm()
    for (const spec of ["--ignore-scripts=false", "-g", "../../other", "./x", "file:../x", "git+https://example.invalid/x", "https://example.invalid/x.tgz", "a/b", "x@npm:evil@1", "x@file:../y", ""]) {
        await assert.rejects(installPackages({ dir: app, packages: [spec], dev: false }, ports), refusal("CLI_USAGE"), spec)
    }
    assert.equal(asked.length, 0)
})

void test("a node_modules that is a link to another checkout's is detached: that checkout keeps every byte", async (t) => {
    const { app, shared } = world(t)
    link(shared, join(app, "node_modules"))
    const done = await installPackages({ dir: app, packages: ["fresh"], dev: false }, npm().ports)
    assert.match(done.detached ?? "", /links to/)
    assert.equal(read(shared, "old", "index.js"), "old")
    assert.equal(existsSync(join(shared, "fresh")), false)
    assert.equal(lstatSync(join(app, "node_modules")).isSymbolicLink(), false)
    assert.equal(read(app, "node_modules", "fresh", "index.js"), "fresh")
    assert.equal(existsSync(join(app, "node_modules.starci-aside")), false)
    assert.equal(existsSync(join(app, "node_modules.starci-trash")), false)
})

void test("a node_modules of links or hard links into a cache is detached: the cache keeps every byte", async (t) => {
    const linked = world(t)
    mkdirSync(join(linked.app, "node_modules"))
    link(join(linked.shared, "old"), join(linked.app, "node_modules", "old"))
    assert.match((await installPackages({ dir: linked.app, packages: ["fresh"], dev: false }, npm().ports)).detached ?? "", /old links to/)
    assert.equal(read(linked.shared, "old", "index.js"), "old")

    const hard = world(t)
    mkdirSync(join(hard.app, "node_modules", "old"), { recursive: true })
    linkSync(join(hard.shared, "old", "index.js"), join(hard.app, "node_modules", "old", "index.js"))
    writeFileSync(join(hard.app, "node_modules", ".starci-hardlinked"), "key entry\n")
    assert.match((await installPackages({ dir: hard.app, packages: ["fresh"], dev: false }, npm().ports)).detached ?? "", /install cache/)
    assert.equal(read(hard.shared, "old", "index.js"), "old")
})

void test("a failed install puts the link, the manifest and the lockfile back, and reports npm's own exit code", async (t) => {
    const { app, shared } = world(t)
    link(shared, join(app, "node_modules"))
    const done = await installPackages({ dir: app, packages: ["fresh"], dev: false }, npm({ exitCode: 7 }).ports)
    assert.equal(done.result.exitCode, 7)
    assert.deepEqual(done.saved, [])
    assert.equal(lstatSync(join(app, "node_modules")).isSymbolicLink(), true)
    assert.equal(read(app, "node_modules", "old", "index.js"), "old")
    assert.equal(read(app, "package.json"), MANIFEST)
    assert.equal(read(app, "package-lock.json"), LOCK)
})

void test("an install killed part way is put back by the next one", async (t) => {
    const { app } = world(t)
    mkdirSync(join(app, "node_modules", "old"), { recursive: true })
    writeFileSync(join(app, "node_modules", "old", "index.js"), "old")
    setAside(app, ["node_modules"])
    mkdirSync(join(app, "node_modules"))
    writeFileSync(join(app, "node_modules", "half"), "")
    const said: string[] = []
    const { ports } = npm({ exitCode: 1 })
    await installPackages({ dir: app, packages: ["fresh"], dev: false }, { ...ports, say: (line) => said.push(line) })
    assert.match(said.join("\n"), /put back/)
    assert.equal(existsSync(join(app, "node_modules", "half")), false)
    assert.equal(existsSync(join(app, "node_modules.starci-aside")), false)
})

void test("ci takes the whole old install away before anything fills it, and gives it back when npm fails", async (t) => {
    const { app, shared } = world(t)
    link(shared, join(app, "node_modules"))
    const good = npm()
    const done = await cleanInstall({ root: app }, good.ports, async (run) => {
        assert.equal(existsSync(join(app, "node_modules")), false, "nothing of the old install is there for npm to delete")
        assert.equal((await run(["ci"], "x")).exitCode, 0)
        return "npm ci"
    })
    assert.equal(done.source, "npm ci")
    assert.equal(good.asked[0]?.label, "npm ci")
    assert.equal(read(shared, "old", "index.js"), "old")

    rmSync(join(app, "node_modules"), { recursive: true })
    link(shared, join(app, "node_modules"))
    const failed = await cleanInstall({ root: app }, npm({ exitCode: 9 }).ports, async (run) => {
        await run(["ci"], "x")
        throw new Refusal("LANE_GATE_INSTALL", "npm ci exited 9")
    })
    assert.equal(failed.source, null)
    assert.equal(failed.result?.exitCode, 9)
    assert.equal(failed.result.stderr, "npm err")
    assert.equal(lstatSync(join(app, "node_modules")).isSymbolicLink(), true)
    await assert.rejects(cleanInstall({ root: app }, npm().ports, () => Promise.reject(new Refusal("WORKTREE_REMOVING", "x"))), refusal("WORKTREE_REMOVING"), "a refusal of the harness stays one")
    assert.equal(read(app, "node_modules", "old", "index.js"), "old")
})

void test("the install root is the lockfile's folder for a workspace member, and is refused for a stranger below it", (t) => {
    const { app } = world(t)
    writeFileSync(join(app, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "packages/a": {} } }))
    for (const folder of ["packages/a", "packages/b"]) {
        mkdirSync(join(app, folder), { recursive: true })
        writeFileSync(join(app, folder, "package.json"), "{}")
    }
    assert.equal(installRoot(join(app, "packages", "a")), app)
    assert.throws(() => installRoot(join(app, "packages", "b")), refusal("NPM_NO_LOCKFILE"))
    renameSync(join(app, "package-lock.json"), join(app, "gone.json"))
    assert.throws(() => installRoot(app), refusal("NPM_NO_LOCKFILE"))
})
