import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { captureGitSync } from "../git.js"
import { buildCachePath } from "../state/ledger.js"
import { buildKey, keep, KEPT_EACH, lookBefore, outputsOf, restore } from "./build-store.js"
import { fakeRunner, fullPlan, gateOnce, harnessLike, scriptsIn } from "./check-cache-fixture.js"
import type { Repo } from "./check-cache-fixture.js"
import { judgingFiles } from "./judging-code.js"
import { openGateCache, runHarnessGate } from "./harness-gate.js"

const BUILD = "build packages/heroicons"
const OUTPUT = "packages/heroicons/dist/index.js"
/** A spec file the build does not read: its edit runs the test, which needs the build. */
const specAt = (text: string): Readonly<Record<string, string>> => ({ "packages/heroicons/src/names.spec.ts": `export const at = "${text}"\n` })

/** A repository whose first gate has run, so every step has its record and every build its entry. */
const warmed = async (t: TestContext): Promise<Repo> => {
    const repo = harnessLike()
    t.after(repo.done)
    const first = await gateOnce(repo)
    assert.ok(first.ran.includes(BUILD))
    repo.commit()
    return repo
}

/** The entry folders of the heroicons build in the store. */
const entries = (): string[] => (existsSync(buildCachePath(".")) ? readdirSync(buildCachePath(".")) : []).filter((name) => name.startsWith("packages-heroicons."))

void test("an equal build in a second worktree is restored and no build runs", async (t) => {
    const repo = await warmed(t)
    const other = mkdtempSync(join(tmpdir(), "starci-build-worktree-"))
    t.after(() => {
        rmSync(other, { recursive: true, force: true })
    })
    assert.equal(captureGitSync(["worktree", "add", "--detach", other], repo.root).exitCode, 0)
    writeFileSync(join(other, "packages/heroicons/src/names.spec.ts"), "export const at = 'other'\n")
    assert.ok(!existsSync(join(other, OUTPUT)))
    const second = await gateOnce({ ...repo, root: other })
    assert.ok(second.ran.includes("test packages/heroicons"))
    assert.ok(!second.ran.includes(BUILD), second.ran.join(", "))
    assert.equal(readFileSync(join(other, OUTPUT), "utf8"), readFileSync(join(repo.root, OUTPUT), "utf8"))
})

void test("the same tree twice runs no build and writes nothing", async (t) => {
    const repo = await warmed(t)
    const long = new Date(2000, 0, 1)
    utimesSync(join(repo.root, OUTPUT), long, long)
    repo.commit(specAt("twice"))
    const second = await gateOnce(repo)
    assert.ok(!second.ran.includes(BUILD), second.ran.join(", "))
    assert.equal(statSync(join(repo.root, OUTPUT)).mtimeMs, long.getTime())
})

void test("an output the entry does not name makes it build, and stays", async (t) => {
    const repo = await warmed(t)
    repo.write({ "packages/heroicons/dist/stale.js": "export {}\n" })
    repo.commit(specAt("extra"))
    assert.ok((await gateOnce(repo)).ran.includes(BUILD))
    assert.ok(existsSync(join(repo.root, "packages/heroicons/dist/stale.js")))
})

void test("a stored file that is not what its manifest says makes it build, and nothing of the entry is written", async (t) => {
    const repo = await warmed(t)
    const [name = ""] = entries()
    writeFileSync(join(buildCachePath(name), "files", OUTPUT), "tampered\n")
    rmSync(join(repo.root, "packages/heroicons/dist"), { recursive: true })
    assert.equal(await restore(repo.root, "packages/heroicons", name), false)
    assert.ok(!existsSync(join(repo.root, "packages/heroicons/dist")))
    repo.commit(specAt("tampered"))
    assert.ok((await gateOnce(repo)).ran.includes(BUILD))
    assert.notEqual(readFileSync(join(repo.root, OUTPUT), "utf8"), "tampered\n")
})

void test("a changed source has another key and builds; each source has its entry", async (t) => {
    const repo = await warmed(t)
    const source = "packages/heroicons/src/index.ts"
    repo.commit({ [source]: "export const icon = 2\n" })
    assert.ok((await gateOnce(repo)).ran.includes(BUILD))
    assert.equal(entries().length, 2)
})

void test("--fresh and --release build for real and store nothing", async (t) => {
    const repo = await warmed(t)
    repo.commit(specAt("fresh"))
    // An empty store shows whether such a run stores.
    for (const name of entries()) rmSync(buildCachePath(name), { recursive: true })
    assert.ok((await gateOnce(repo, { fresh: true })).ran.includes(BUILD))
    repo.commit(specAt("release"))
    const plan = await fullPlan(repo)
    const cache = await openGateCache(repo.root, plan, true, false, plan.head, scriptsIn(repo), () => Promise.resolve([]))
    const runner = fakeRunner()
    await runHarnessGate(repo.root, plan, scriptsIn(repo), [], runner.run, () => undefined, cache)
    assert.ok(runner.ran.includes(BUILD), runner.ran.join(", "))
    assert.deepEqual(entries(), [])
})

void test("a build whose source was edited while it ran is not stored", async (t) => {
    const repo = harnessLike()
    t.after(repo.done)
    await gateOnce(repo, {
        during: (step) => {
            if (step === BUILD) repo.write({ "packages/heroicons/src/index.ts": "export const icon = 3\n" })
        },
    })
    assert.deepEqual(entries(), [])
})

void test("a folder that holds a file the build did not write is not stored; one the build wrote again is", async (t) => {
    const repo = harnessLike()
    t.after(repo.done)
    const dir = "packages/heroicons"
    const [stale, own] = ["packages/heroicons/dist/stale.js", OUTPUT]
    repo.write({ [stale]: "old\n", [own]: "old\n" })
    await new Promise((done) => setTimeout(done, 50))
    const before = await lookBefore(repo.root, dir)
    repo.write({ [own]: "new\n" })
    assert.match((await keep(repo.root, dir, buildKey(dir, "left"), before)) ?? "", /did not write packages\/heroicons\/dist\/stale\.js/u)
    assert.deepEqual(entries(), [])
    repo.write({ [stale]: "new\n" })
    assert.equal(await keep(repo.root, dir, buildKey(dir, "left"), before), undefined)
    assert.equal(entries().length, 1)
})

void test("the store keeps the entries of a package used last, and a key names the folder, the read, the Node and the machine", async (t) => {
    const repo = harnessLike()
    t.after(repo.done)
    repo.write({ "packages/heroicons/dist/index.js": "1\n", "packages/heroicons/node_modules/x/dist/a.js": "a\n", "packages/heroicons/.cache/b": "b\n" })
    assert.deepEqual(await outputsOf(repo.root, "packages/heroicons"), ["packages/heroicons/dist/index.js"])
    const keys = Array.from({ length: KEPT_EACH + 2 }, (_, index) => buildKey("packages/heroicons", String(index)))
    for (const [index, key] of keys.entries()) {
        assert.equal(await keep(repo.root, "packages/heroicons", key, { at: 0, paths: new Set() }), undefined)
        const used = new Date(2000, 0, 1, 0, index)
        if (index < keys.length - 1) utimesSync(buildCachePath(key), used, used)
    }
    const sorted = (names: readonly string[]): string[] => names.toSorted((left, right) => left.localeCompare(right))
    assert.deepEqual(sorted(entries()), sorted(keys.slice(-KEPT_EACH)))
    const names = [buildKey("cli", "r", "24.0.0", "linux", "x64"), buildKey("cli", "r", "24.0.1", "linux", "x64"), buildKey("cli", "r", "24.0.0", "win32", "x64"), buildKey("cli", "r", "24.0.0", "linux", "arm64"), buildKey("cli", "s", "24.0.0", "linux", "x64")]
    assert.equal(new Set(names).size, names.length)
})

void test("the store is judging code: a change of it voids the records", () => {
    const paths = ["harness-gate", "build-store"].map((name) => `cli/src/shared/release/${name}.ts`)
    const root = join(import.meta.dirname, "..", "..", "..", "..")
    assert.ok(judgingFiles(root, { ids: new Map(paths.map((path) => [path, "here"])) }).includes("cli/src/shared/release/build-store.ts"))
})
