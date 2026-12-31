// After a harness lane lands on dev, its changed packages and every package that pins one of them go to the local registry as X.Y.Z-dev.N; the publish copies pin each other exactly, the committed
// files stay plain, and devSync.local names exactly those versions (command/npm/publish-dev.ts).
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { hostname, tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { parse, stringify } from "yaml"
import { loadDevSettings, writeDevSyncLocal } from "../../shared/config/machines.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { causeLine, changedNodes, consumedPackages, devClosure, devManifest, devPublishLock, devVersion, executeDevPlan, nextDevNumber, nextRelease, planDevPublish, readCounter, readDevRecord, withDevPublishLock } from "../../shared/release/dev-publish.js"
import type { DevNode, DevQuestions } from "../../shared/release/dev-publish.js"

const node = (name: string, dir: string, version: string, requires: readonly string[] = []): DevNode => ({ name: `@starci/${name}`, dir, version, requires: new Set(requires.map((one) => `@starci/${one}`)), builtFrom: [] })

/** The shape of the harness's real graph: requirements in dependencies or peerDependencies (devDependencies and file: specs never count). */
const NODES: DevNode[] = [
    node("common", "packages/common", "1.0.1"),
    node("seed", "packages/seed", "0.3.0", ["common"]),
    node("hfs", "packages/hfs", "6.17.8", ["seed"]),
    node("tsconfig", "packages/tsconfig", "2.1.1"),
    node("eslint-canon-fe", "packages/eslint-canon-fe", "9.22.0", ["hfs"]),
    node("eslint-grammar", "packages/eslint-grammar", "0.55.0", ["eslint-canon-fe", "hfs"]),
    node("stylelint-canon", "packages/stylelint-canon", "0.55.0", ["eslint-grammar"]),
    node("grammar", "packages/grammar", "0.55.0"),
    node("gallery", "packages/gallery", "0.1.20", ["grammar"]),
    node("jest-preset", "packages/jest-preset", "2.12.0"),
    { name: "starci-harness", dir: "cli", version: "1.1.0-alpha.194", requires: new Set(["@starci/hfs", "@starci/seed"]), builtFrom: ["contexts", "flows", "hooks"] },
]
const ORDER = NODES.map((one) => one.dir)

void test("the closure of a change is the changed packages and every package that pins one of them, transitively", () => {
    assert.deepEqual([...devClosure(NODES, new Set(["@starci/grammar"]))].toSorted((left, right) => left.localeCompare(right)), ["@starci/gallery", "@starci/grammar"])
    assert.deepEqual(
        [...devClosure(NODES, new Set(["@starci/hfs"]))].toSorted((left, right) => left.localeCompare(right)),
        ["@starci/eslint-canon-fe", "@starci/eslint-grammar", "@starci/hfs", "@starci/stylelint-canon", "starci-harness"],
    )
    assert.deepEqual([...devClosure(NODES, new Set(["@starci/jest-preset"]))], ["@starci/jest-preset"], "a package nobody pins is published alone")
    assert.equal(devClosure(NODES, new Set(["@starci/tsconfig"])).size, 1, "devDependencies (file: tsconfig) never pull a dependent in")
})

void test("a changed file names its package, and a tree the CLI's tarball carries names the CLI", () => {
    assert.deepEqual([...changedNodes(NODES, ["packages/grammar/src/a.ts", "packages/hfs/README.md"])].toSorted((left, right) => left.localeCompare(right)), ["@starci/grammar", "@starci/hfs"])
    for (const read of ["contexts/work/release.md", "flows/be.yaml", "hooks/worktree.yaml"]) assert.deepEqual([...changedNodes(NODES, [read])], ["starci-harness"], read)
    assert.equal(changedNodes(NODES, [".github/workflows/ci.yml"]).size, 0)
    const built = NODES.map((one) => (one.dir === "packages/hfs" ? { ...one, builtFrom: ["packages/hfs/catalog"] } : one))
    assert.deepEqual([...changedNodes(built, ["packages/hfs/catalog/slot/app/a.yaml"])].toSorted((left, right) => left.localeCompare(right)), ["@starci/hfs", "starci-harness"])
    assert.deepEqual(consumedPackages(built, ["packages/hfs/catalog/slot/app/a.yaml", "packages/hfs/src/a.mts", "contexts/hfsx/a.yaml"]), ["@starci/hfs"], "a truth hfs is built from reaches the apps, one beside it does not")
})

void test("a dev build is the next release with a monotonic dev number", () => {
    assert.equal(nextRelease("0.55.0", true), "0.55.1", "npm serves the committed version: the next patch")
    assert.equal(nextRelease("0.56.0", false), "0.56.0", "a committed bump npm does not serve yet is the next release")
    assert.equal(nextRelease("1.1.0-alpha.194", true), "1.1.0-alpha.195")
    assert.equal(devVersion("0.55.1", 3), "0.55.1-dev.3")
    assert.equal(devVersion("1.1.0-alpha.195", 1), "1.1.0-alpha.195.dev.1")
    assert.equal(nextDevNumber("0.55.1", ["0.55.0", "0.55.1-dev.1", "0.55.1-dev.4", "0.55.2-dev.9"]), 5, "the registry's dev builds of that release")
    assert.equal(nextDevNumber("0.55.1", ["0.55.1-dev.1"], 7), 8, "the machine's counter wins when it counted further")
    assert.equal(nextDevNumber("0.55.1", []), 1)
})

void test("the publish copy carries the dev version and pins the dev line exactly; devDependencies and file: specs stay", () => {
    const committed = `${JSON.stringify({ name: "@starci/eslint-grammar", version: "0.55.0", peerDependencies: { "@starci/eslint-canon-fe": "~9.22.0", "@starci/hfs": "~6.17.0", eslint: "^10" }, devDependencies: { "@starci/hfs": "file:../hfs" } }, null, 4)}\n`
    const pins = new Map([["@starci/hfs", "6.17.9-dev.2"], ["@starci/eslint-canon-fe", "9.22.1-dev.1"]])
    const copy = JSON.parse(devManifest(committed, "0.55.1-dev.1", pins)) as Record<string, Record<string, string> | string>
    assert.equal(copy.version, "0.55.1-dev.1")
    assert.deepEqual(copy.peerDependencies, { "@starci/eslint-canon-fe": "9.22.1-dev.1", "@starci/hfs": "6.17.9-dev.2", eslint: "^10" })
    assert.deepEqual(copy.devDependencies, { "@starci/hfs": "file:../hfs" })
    assert.match(devManifest(committed, "0.55.1-dev.1", pins), /^\{\n {4}"name"/, "the file's own indent")
    const crlf = devManifest(committed.replaceAll("\n", "\r\n"), "0.55.1-dev.1", pins)
    assert.ok(crlf.endsWith("}\r\n") && !/[^\r]\n/.test(crlf), "the file's own line ending")
})

const asked = (served: ReadonlySet<string>, listed: Readonly<Record<string, readonly string[]>> = {}): DevQuestions => ({
    onNpm: (name, version) => Promise.resolve(served.has(`${name}@${version}`)),
    listed: (name) => Promise.resolve(listed[name] ?? []),
    counted: () => 0,
})

void test("a plan publishes the closure in dependency order, keeps the overlay's other dev builds pinned and drops those a release caught up with", async () => {
    const plan = await planDevPublish({
        nodes: NODES,
        changed: new Set(["@starci/grammar"]),
        order: ORDER,
        overlay: ["@starci/hfs@6.17.9-dev.1", "@starci/seed@0.3.1-dev.2", "@starci/grammar@0.55.1-dev.1", "@starci/heroicons"],
        asked: asked(new Set(["@starci/grammar@0.55.0", "@starci/gallery@0.1.20", "@starci/seed@0.3.1"]), { "@starci/grammar": ["0.55.0", "0.55.1-dev.1"] }),
    })
    assert.deepEqual(plan.rows.map((row) => [row.package, row.version, row.why]), [
        ["@starci/grammar", "0.55.1-dev.2", "changed"],
        ["@starci/gallery", "0.1.21-dev.1", "pins a dev build"],
    ])
    assert.equal(plan.pins.get("@starci/grammar"), "0.55.1-dev.2", "gallery's copy pins the grammar published with it")
    assert.equal(plan.pins.get("@starci/hfs"), "6.17.9-dev.1", "a dev build the overlay still names stays pinned")
    assert.equal(plan.pins.has("@starci/seed"), false, "npm serves seed 0.3.1: its dev build is dropped")
    assert.deepEqual(plan.dropped, ["@starci/seed@0.3.1-dev.2"])
    assert.deepEqual(plan.local, ["@starci/gallery@0.1.21-dev.1", "@starci/grammar@0.55.1-dev.2", "@starci/heroicons", "@starci/hfs@6.17.9-dev.1"])
})

const workspacePackage = (dir: string, root: string, one: DevNode): WorkspacePackage => ({
    dir: join(root, dir), relativeDir: dir, name: one.name, version: one.version, private: false, scripts: { build: "tsc" }, requires: {}, peers: {}, fileDependencies: [], builtFrom: [], dependsOn: [], entries: [], hasTsconfig: true, hasEslintConfig: false, workspaceRoot: false,
})

void test("an executed plan builds the prerequisites, publishes edited copies (never the committed files), counts each build and writes devSync.local exactly", async () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-publish-dev-"))
    try {
        const settings = join(folder, ".config", "settings.yaml")
        mkdirSync(join(folder, ".config"), { recursive: true })
        writeFileSync(settings, stringify({ schema: "starci/machines", host: { diskFloorMb: 17000 }, machines: { "box-1": { roles: ["monitor"] } }, ciWatch: { minutes: 30 }, devSync: { afterLand: true, checkout: "D:/apps/nivo", local: ["@starci/hfs@6.17.9-dev.1"] } }))
        const committed = `${JSON.stringify({ name: "@starci/gallery", version: "0.1.20", dependencies: { "@starci/grammar": "0.55.0" } }, null, 2)}\n`
        const files = { record: join(folder, "dev-publish.json"), counter: join(folder, "dev-counter.json"), settings }
        const plan = await planDevPublish({ nodes: NODES, changed: new Set(["@starci/grammar"]), order: ORDER, overlay: loadDevSettings(settings).devSync.local, asked: asked(new Set(["@starci/grammar@0.55.0", "@starci/gallery@0.1.20"])) })
        const byDir = new Map(NODES.map((one) => [one.dir, one]))
        const packages = ORDER.map((dir) => workspacePackage(dir, folder, byDir.get(dir) ?? NODES[0] ?? node("x", dir, "0.0.0")))
        const built: string[] = []
        const copies = new Map<string, string>()
        const { published } = await executeDevPlan({
            plan, packages, order: ORDER, head: "f".repeat(40),
            needs: (dir) => (dir === "packages/gallery" ? ["packages/grammar", "packages/gallery"] : [dir]),
            io: {
                build: (pkg) => {
                    built.push(pkg.relativeDir)
                    return Promise.resolve()
                },
                publish: (pkg, row, edit) => {
                    copies.set(row.package, edit(pkg.name === "@starci/gallery" ? committed : `${JSON.stringify({ name: pkg.name, version: pkg.version })}\n`))
                    return Promise.resolve()
                },
                files,
                say: () => undefined,
            },
        })
        assert.deepEqual(built, ["packages/grammar", "packages/gallery"])
        assert.deepEqual(published, ["@starci/grammar@0.55.1-dev.1", "@starci/gallery@0.1.21-dev.1"])
        const gallery = JSON.parse(copies.get("@starci/gallery") ?? "{}") as { version: string; dependencies: Record<string, string> }
        assert.equal(gallery.version, "0.1.21-dev.1")
        assert.deepEqual(gallery.dependencies, { "@starci/grammar": "0.55.1-dev.1" })
        assert.match(committed, /"@starci\/grammar": "0.55.0"/, "the committed manifest is never rewritten")
        assert.deepEqual(readCounter(files.counter), { "@starci/grammar@0.55.1": 1, "@starci/gallery@0.1.21": 1 })
        assert.equal(readDevRecord(files.record)?.sha, "f".repeat(40))
        const written = parse(readFileSync(settings, "utf8")) as { schema: string; host: { diskFloorMb: number }; machines: Record<string, { roles: string[] }>; ciWatch: { minutes: number }; devSync: { local: string[]; afterLand: boolean; checkout: string } }
        assert.equal(written.schema, "starci/machines")
        assert.deepEqual(written.devSync.local, ["@starci/gallery@0.1.21-dev.1", "@starci/grammar@0.55.1-dev.1", "@starci/hfs@6.17.9-dev.1"])
        assert.equal(written.devSync.afterLand, true, "every other setting is kept")
        assert.equal(written.devSync.checkout, "D:/apps/nivo")
        assert.deepEqual(written.host, { diskFloorMb: 17000 })
        assert.deepEqual(written.machines["box-1"]?.roles, ["monitor"])
        assert.equal(written.ciWatch.minutes, 30)
        const again = await planDevPublish({ nodes: NODES, changed: new Set(["@starci/grammar"]), order: ORDER, overlay: loadDevSettings(settings).devSync.local, asked: { ...asked(new Set(["@starci/grammar@0.55.0", "@starci/gallery@0.1.20"])), counted: (name, next) => readCounter(files.counter)[`${name}@${next}`] ?? 0 } })
        assert.deepEqual(again.rows.map((row) => row.version), ["0.55.1-dev.2", "0.1.21-dev.2"], "a rerun never reuses a number, even while the registry is down")
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("devSync.local is written into an absent settings file, and a damaged one is refused, never overwritten", () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-settings-"))
    try {
        const file = join(folder, ".config", "settings.yaml")
        writeDevSyncLocal(file, ["@starci/grammar@0.55.1-dev.1"])
        assert.deepEqual(loadDevSettings(file).devSync.local, ["@starci/grammar@0.55.1-dev.1"])
        writeFileSync(file, "schema: [not yaml")
        assert.throws(() => {
            writeDevSyncLocal(file, [])
        }, /MACHINES_INVALID|not readable YAML/)
        assert.equal(readFileSync(file, "utf8"), "schema: [not yaml")
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("writing devSync.local round-trips settings.yaml: laneBatch, comments, other keys and keys this build does not know stay byte-identical", () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-settings-"))
    try {
        const file = join(folder, ".config", "settings.yaml")
        mkdirSync(join(folder, ".config"), { recursive: true })
        const laneBatch = "  laneBatch:\n    enabled: true # owner turned it on\n    maxLanes: 6\n"
        const tail = "ciWatch:\n  notifySession: 0f2c-session\n"
        writeFileSync(file, `# my own header\nschema: starci/machines\nmachines: {}\ndevSync:\n  afterLand: true\n  local:\n    - "@starci/hfs@6.17.9-dev.9"\n${laneBatch}  futureKey: kept\n${tail}`)
        writeDevSyncLocal(file, ["@starci/grammar@0.55.1-dev.1"])
        const after = readFileSync(file, "utf8")
        assert.ok(after.includes(laneBatch), "laneBatch is byte-identical")
        assert.ok(after.includes("  futureKey: kept\n"), "a devSync key this build's schema does not know is kept")
        assert.ok(after.startsWith("# my own header\nschema: starci/machines\nmachines: {}\ndevSync:\n  afterLand: true\n"), "the header and the keys before stay as they were")
        assert.ok(after.endsWith(tail))
        assert.doesNotMatch(after, /debounceSeconds|landInto|stallMinutes/u, "no default is written into the file")
        assert.deepEqual(loadDevSettings(file).devSync.local, ["@starci/grammar@0.55.1-dev.1"])
        assert.deepEqual(loadDevSettings(file).devSync.laneBatch, { enabled: true, maxLanes: 6 })
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("a failed package is reported and the rest of the line is published: only the packages that pin it are left out, the record stays and devSync.local keeps their old builds", async () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-publish-dev-"))
    try {
        const settings = join(folder, ".config", "settings.yaml")
        mkdirSync(join(folder, ".config"), { recursive: true })
        const overlay = ["@starci/eslint-canon-fe@9.22.1-dev.37", "@starci/eslint-grammar@0.55.1-dev.3", "@starci/hfs@6.17.9-dev.9"]
        writeFileSync(settings, stringify({ schema: "starci/machines", devSync: { local: overlay } }))
        const files = { record: join(folder, "dev-publish.json"), counter: join(folder, "dev-counter.json"), settings }
        writeFileSync(files.record, `${JSON.stringify({ schema: "starci/dev-publish", sha: "e".repeat(40), at: "2026-11-24T00:00:00.000Z", versions: overlay })}\n`)
        const plan = await planDevPublish({ nodes: NODES, changed: new Set(["@starci/hfs"]), order: ORDER, overlay, asked: asked(new Set(NODES.map((one) => `${one.name}@${one.version}`))) })
        assert.deepEqual(plan.rows.map((row) => row.package), ["@starci/hfs", "@starci/eslint-canon-fe", "@starci/eslint-grammar", "@starci/stylelint-canon", "starci-harness"])
        const byDir = new Map(NODES.map((one) => [one.dir, one]))
        const packages = ORDER.map((dir) => workspacePackage(dir, folder, byDir.get(dir) ?? NODES[0] ?? node("x", dir, "0.0.0")))
        const said: string[] = []
        const done = await executeDevPlan({
            plan, packages, order: ORDER, head: "f".repeat(40), overlay,
            needs: (dir) => [dir],
            requires: (name) => NODES.find((one) => one.name === name)?.requires ?? new Set<string>(),
            io: {
                build: () => Promise.resolve(),
                publish: (_pkg, row) => (row.package === "@starci/eslint-canon-fe" ? Promise.reject(new Error("npm pack of @starci/eslint-canon-fe failed:\nError [ERR_MODULE_NOT_FOUND]: Cannot find module 'project-ext.mjs'\nnpm error code 1")) : Promise.resolve()),
                files,
                say: (line) => said.push(line),
            },
        })
        assert.deepEqual(done.published, ["@starci/hfs@6.17.9-dev.1", "starci-harness@1.1.0-alpha.195.dev.1"], "hfs and the CLI are published although a sibling failed")
        assert.deepEqual(done.failed.map((failure) => failure.package), ["@starci/eslint-canon-fe", "@starci/eslint-grammar", "@starci/stylelint-canon"])
        assert.match(done.failed[0]?.reason ?? "", /ERR_MODULE_NOT_FOUND/u, "the cause is named, not only npm's closing line")
        assert.match(done.failed[1]?.reason ?? "", /pins @starci\/eslint-canon-fe/u)
        assert.equal(readDevRecord(files.record)?.sha, "e".repeat(40), "the record stays at the last complete publish, so the next run makes the failed builds again")
        assert.deepEqual(loadDevSettings(settings).devSync.local, ["@starci/eslint-canon-fe@9.22.1-dev.37", "@starci/eslint-grammar@0.55.1-dev.3", "@starci/hfs@6.17.9-dev.1", "starci-harness@1.1.0-alpha.195.dev.1"])
        assert.ok(said.some((line) => line.startsWith("PUBLISH FAILED @starci/eslint-canon-fe")))
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("every folder a row needs is installed and built, in order, before any row is packed, so a pack that reads a later sibling finds it installed and built; a failed install leaves out that row and what needs it", async () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-publish-dev-"))
    try {
        const files = { record: join(folder, "dev-publish.json"), counter: join(folder, "dev-counter.json"), settings: join(folder, ".config", "settings.yaml") }
        const plan = await planDevPublish({ nodes: NODES, changed: new Set(["@starci/eslint-canon-fe"]), order: ORDER, overlay: [], asked: asked(new Set(NODES.map((one) => `${one.name}@${one.version}`))) })
        const byDir = new Map(NODES.map((one) => [one.dir, one]))
        const packages = ORDER.map((dir) => workspacePackage(dir, folder, byDir.get(dir) ?? NODES[0] ?? node("x", dir, "0.0.0")))
        const events: string[] = []
        // eslint-canon-fe's pack reads packages/jest-preset (a sibling after it in the order), as its specs read eslint-canon-be's fixtures.
        const needs = (dir: string): readonly string[] => (dir === "packages/eslint-canon-fe" ? ["packages/eslint-canon-fe", "packages/jest-preset"] : [dir])
        const run = (failing: string | undefined): ReturnType<typeof executeDevPlan> =>
            executeDevPlan({
                plan, packages, order: ORDER, head: "f".repeat(40), needs,
                requires: (name) => NODES.find((one) => one.name === name)?.requires ?? new Set<string>(),
                io: {
                    install: (pkg) => {
                        events.push(`install ${pkg.relativeDir}`)
                        return pkg.relativeDir === failing ? Promise.reject(new Error("npm ci failed:\nnpm error code ENOSPC")) : Promise.resolve()
                    },
                    build: (pkg) => {
                        events.push(`build ${pkg.relativeDir}`)
                        return Promise.resolve()
                    },
                    publish: (_pkg, row) => {
                        assert.ok(events.includes("build packages/jest-preset"), `${row.package} is packed after every folder it needs is installed and built`)
                        events.push(`publish ${row.package}`)
                        return Promise.resolve()
                    },
                    files,
                    say: () => undefined,
                },
            })
        const green = await run(undefined)
        const firstPublish = events.findIndex((event) => event.startsWith("publish "))
        assert.ok(events.slice(firstPublish).every((event) => event.startsWith("publish ")), "every install and build comes before the first pack")
        assert.ok(events.indexOf("install packages/jest-preset") < events.indexOf("build packages/jest-preset"), "a folder is installed right before its build")
        assert.deepEqual(green.failed, [])
        events.length = 0
        const red = await run("packages/eslint-canon-fe")
        assert.ok(!events.includes("build packages/eslint-canon-fe"), "a folder whose install failed is not built")
        assert.deepEqual(red.failed.map((failure) => failure.package), ["@starci/eslint-canon-fe", "@starci/eslint-grammar", "@starci/stylelint-canon"])
        assert.match(red.failed[0]?.reason ?? "", /install failed: .*ENOSPC/u)
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("two dev publishes never run at once: the second waits for the lock, a dead holder's lock is taken over", async () => {
    const folder = mkdtempSync(join(tmpdir(), "starci-publish-dev-lock-"))
    try {
        const order: string[] = []
        let release: () => void = () => undefined
        const first = withDevPublishLock(folder, () => undefined, async () => {
            order.push("first in")
            await new Promise<void>((done) => {
                release = done
            })
            order.push("first out")
        }, 5)
        const said: string[] = []
        const second = withDevPublishLock(folder, (line) => said.push(line), () => {
            order.push("second")
            return Promise.resolve()
        }, 5)
        await new Promise((done) => setTimeout(done, 40))
        assert.deepEqual(order, ["first in"])
        assert.ok(said.some((line) => line.startsWith("waiting for")))
        release()
        await Promise.all([first, second])
        assert.deepEqual(order, ["first in", "first out", "second"])
        assert.equal(existsSync(devPublishLock(folder)), false, "released")
        writeFileSync(devPublishLock(folder), "publish-dev 2026-11-24T00:00:00.000Z pid=999999 host=" + hostname())
        assert.equal(await withDevPublishLock(folder, () => undefined, () => Promise.resolve("ran"), 5), "ran")
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("a failure's one-line cause names what failed, not npm's closing lines", () => {
    assert.equal(causeLine("npm publish of @starci/grammar@0.58.0-dev.1 to http://127.0.0.1:4873/ failed:\nnpm error code E409\nnpm error 409 Conflict"), "npm publish of @starci/grammar@0.58.0-dev.1 to http://127.0.0.1:4873/ failed: npm error code E409")
})
