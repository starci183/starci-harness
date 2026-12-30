import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { git } from "../cache/git.mjs"
import { toolCacheDir } from "../cache/run-log.mjs"
import { appRepo, write } from "./helpers/check-cache-structure-support.mts"
import { nativeOrchestrate } from "./fixtures/orchestrate.mts"
import { main } from "../src/main.mjs"

async function run(cwd: string, ...args: string[]) {
    let out = "", err = ""
    const env = { STARCI_CACHE_HOME: path.join(cwd, "node_modules", ".cache") }
    const code = await main(["check", ...args, "--json"], { cwd, env, orchestrate: nativeOrchestrate,
        stdout: text => { out += text }, stderr: text => { err += text } })
    const file = path.join(toolCacheDir(cwd, env), "input-baseline.json")
    const data = out.startsWith("{") ? JSON.parse(out) as { files: string[], status: string, source: { deleted: string[], added: string[] }, packages: unknown[], fullGateRequired: boolean } : undefined
    return { code, out, err, file, data }
}

test("the saved input set survives commits and repeated diffs, and can drive --files independently", async t => {
    const root = appRepo(t)
    const first = await run(root, "--compute-diff")
    assert.equal(first.code, 2)
    assert.match(first.out + first.err, /--save-baseline/u)
    const saved = await run(root, "--save-baseline")
    assert.equal(saved.code, 0, saved.err)
    const before = fs.readFileSync(saved.file)
    const files = ["be/src/notes.ts", "be/src/other.ts"]
    for (const file of files) write(root, file, "export const revised = 2;\n")
    write(root, "untracked.ts", "ignored")
    assert.ok(git(root, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "changed"]).ok)
    for (let i = 0; i < 2; i++) {
        const diff = await run(root, "--compute-diff")
        assert.equal(diff.code, 0, diff.err)
        assert.deepEqual(diff.data?.files, files)
        assert.deepEqual(diff.data?.packages, [])
        assert.equal(diff.data?.fullGateRequired, false)
    }
    const direct = await run(root, "--gate", "hfs", "--files", files.join(","))
    const combined = await run(root, "--gate", "hfs", "--compute-diff")
    assert.equal(combined.data?.status, "PARTIAL", combined.err)
    assert.deepEqual(combined.data?.files, direct.data?.files)
    assert.deepEqual(fs.readFileSync(saved.file), before)
    assert.equal((await run(root, "--save-baseline")).code, 0)
    assert.deepEqual((await run(root, "--compute-diff")).data?.files, [])
    fs.writeFileSync(saved.file, '{"schema":0}')
    assert.equal((await run(root, "--compute-diff")).code, 2)
})

test("tracked additions and missing paths are distinct and a deletion cannot silently pass a file gate", async t => {
    const root = appRepo(t)
    await run(root, "--save-baseline")
    write(root, "addition.ts", "export {}")
    git(root, ["add", "addition.ts"])
    fs.unlinkSync(path.join(root, "be/src/other.ts"))
    const diff = await run(root, "--compute-diff")
    assert.deepEqual(diff.data?.files, ["addition.ts"])
    assert.deepEqual(diff.data?.source.deleted, ["be/src/other.ts"])
    assert.equal((await run(root, "--gate", "lint", "--compute-diff")).code, 2)
})

test("a packed library change names just the changed table entry, a legacy install is compared by content", async t => {
    const root = appRepo(t)
    const lib = "node_modules/@starci/lib"
    const old = "node_modules/@starci/old"
    const sha = (value: string) => createHash("sha256").update(value).digest("hex")
    function install(body: string) {
        const table = JSON.stringify({ "a.js": sha(body), "b.js": sha("same") })
        write(root, lib + "/starci-files.json", table)
        write(root, lib + "/package.json", JSON.stringify({ name: "@starci/lib", starciFiles: sha(table) }))
        write(root, lib + "/a.js", body)
        write(root, lib + "/b.js", "same")
    }
    write(root, "package-lock.json", JSON.stringify({ packages: { [lib]: {}, [old]: {} } }))
    write(root, old + "/package.json", JSON.stringify({ name: "@starci/old" }))
    write(root, old + "/index.js", "old")
    install("one")
    assert.equal((await run(root, "--save-baseline")).code, 0)
    install("two")
    write(root, old + "/index.js", "new")
    const diff = await run(root, "--compute-diff")
    assert.deepEqual(diff.data?.files, [])
    assert.deepEqual(diff.data?.packages, [
        { install: lib, added: [], deleted: [], modified: ["a.js"] },
        { install: old, added: [], deleted: [], modified: ["index.js"] }
    ])
    assert.equal(diff.data?.fullGateRequired, true)
    write(root, lib + "/starci-files.json", "{}")
    assert.equal((await run(root, "--compute-diff")).code, 2)
})

test("HFS and lint ignore an unrelated StarCi upgrade, including its pins, without hiding a source edit or a new dependency", async t => {
    const root = appRepo(t)
    const name = "@starci/grammar"
    const install = "node_modules/" + name
    function upgrade(pin: string, extra = {}) {
        const dependencies = { [name]: pin, ...extra }
        write(root, "package.json", JSON.stringify({ dependencies }))
        write(root, "package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: {
            "": { dependencies }, [install]: { version: pin, integrity: "hash-" + pin }
        } }))
        fs.copyFileSync(path.join(root, "package-lock.json"), path.join(root, "node_modules/.package-lock.json"))
        write(root, install + "/package.json", JSON.stringify({ name, version: pin }))
        write(root, install + "/index.js", pin)
    }
    upgrade("1.0.0")
    git(root, ["add", "package.json", "package-lock.json"])
    assert.equal((await run(root, "--save-baseline")).code, 0)
    upgrade("1.1.0")
    for (const gate of ["hfs", "lint", "hfs,lint"]) {
        const result = await run(root, "--compute-diff", "--gate", gate)
        assert.equal(result.code, 0, result.out)
        assert.equal(result.data?.fullGateRequired, false)
        assert.deepEqual(result.data?.packages, [])
        assert.deepEqual(result.data?.files, [])
    }
    for (const gate of ["types", "test", "lint,types"]) {
        assert.equal((await run(root, "--compute-diff", "--gate", gate)).data?.fullGateRequired, true)
    }
    const file = "be/src/notes.ts"
    write(root, file, "export const notes = 2;\n")
    const partial = await run(root, "--compute-diff", "--gate", "hfs")
    assert.deepEqual(partial.data?.files, [file], partial.out + partial.err)
    assert.equal(partial.data?.status, "PARTIAL", partial.out + partial.err)
    upgrade("1.1.0", { "@starci/jobs": "1.0.0" })
    assert.equal((await run(root, "--compute-diff", "--gate", "hfs")).data?.fullGateRequired, true)
})

test("the gate reads its own tools, including nested installs, and skips unrelated tables", async t => {
    const root = appRepo(t)
    const lint = "fe/node_modules/@starci/eslint-grammar"
    const hfs = "node_modules/@starci/hfs"
    const other = "node_modules/@starci/jobs"
    const installs = [lint, hfs, other]
    write(root, "package-lock.json", JSON.stringify({ packages: Object.fromEntries(installs.map(key => [key, {}])) }))
    for (const key of installs) {
        write(root, key + "/package.json", JSON.stringify({ name: key.slice(key.indexOf("@")) }))
        write(root, key + "/index.js", "before")
    }
    assert.equal((await run(root, "--save-baseline")).code, 0)
    write(root, lint + "/index.js", "after")
    write(root, other + "/starci-files.json", "{}")
    assert.equal((await run(root, "--gate", "hfs", "--compute-diff")).code, 0)
    const changed = await run(root, "--gate", "lint", "--compute-diff")
    assert.equal(changed.code, 2)
    assert.deepEqual(changed.data?.packages, [{ install: lint, modified: ["index.js"], added: [], deleted: [] }])
    write(root, hfs + "/index.js", "after")
    assert.equal((await run(root, "--gate", "hfs", "--compute-diff")).data?.fullGateRequired, true)
    assert.equal((await run(root, "--compute-diff")).code, 2)
})

test("npm can hoist a StarCi library and change unrelated peer metadata without invalidating HFS or lint", async t => {
    const root = appRepo(t)
    const grammar = "node_modules/@starci/grammar"
    const nested = "fe/apps/web/" + grammar
    const canon = "node_modules/@starci/eslint-canon-fe"
    for (const key of [grammar, nested, canon]) {
        write(root, key + "/package.json", JSON.stringify({ name: key.slice(key.indexOf("@")) }))
        write(root, key + "/index.js", "before")
    }
    const lock = (hoisted: boolean, rule: string) => write(root, "package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: {
        "": { devDependencies: { "@starci/eslint-canon-fe": rule } },
        "fe/apps/web": { dependencies: { "@starci/grammar": hoisted ? "0.64.138" : "0.64.137" } },
        [grammar]: { dev: !hoisted, version: "0.64.138" },
        ...hoisted ? {} : { [nested]: { version: "0.64.137" } },
        [canon]: { version: rule, peerDependencies: { "@starci/hfs": "^" + rule } }
    } }))
    lock(false, "9.22.29")
    git(root, ["add", "package-lock.json"])
    assert.equal((await run(root, "--save-baseline")).code, 0)
    lock(true, "9.22.29")
    for (const gate of ["hfs", "lint"]) assert.equal((await run(root, "--gate", gate, "--compute-diff")).data?.fullGateRequired, false)
    lock(true, "9.22.30")
    write(root, canon + "/index.js", "after")
    assert.equal((await run(root, "--gate", "hfs", "--compute-diff")).data?.fullGateRequired, false)
    assert.equal((await run(root, "--gate", "lint", "--compute-diff")).data?.fullGateRequired, true)
})

test("status reports both schema checks, even on a cold cache, without warming either", async t => {
    const root = appRepo(t)
    const cold = await run(root, "--cache-status")
    assert.equal(cold.code, 0, cold.err)
    assert.ok(!fs.existsSync(cold.file))
    assert.match(cold.out, /"usable": false/u)
    await run(root, "--save-baseline")
    const status = await run(root, "--cache-status")
    const data = JSON.parse(status.out) as { baseline: { usable: boolean }, formats: { compatible: boolean }[] }
    assert.deepEqual(data.baseline, { usable: true, reason: "compatible" })
    assert.equal(data.formats[0]?.compatible, false)
})

test("conflicting local selectors never overwrite a baseline or become a whole check", async t => {
    const root = appRepo(t)
    for (const argv of [["--save-baseline", "--compute-diff"], ["--save-baseline", "--gate=hfs"], ["--compute-diff", "--files=a.ts"], ["--compute-diff", "--fresh"], ["--compute-diff", "--env=prod"]]) {
        const result = await run(root, ...argv)
        assert.notEqual(result.code, 0)
        assert.ok(!fs.existsSync(result.file))
    }
})

const HFS = "node_modules/@starci/hfs"
const CANON = "node_modules/@starci/eslint-canon-be"

/** An app with a small installed @starci/hfs, a canon that imports two things of it and reads one data file, and a second, unimported half. */
function lintApp(t: Parameters<typeof appRepo>[0], canon = "", hfs: Record<string, string> = {}) {
    const root = appRepo(t)
    const files: Record<string, string> = {
        "package.json": JSON.stringify({ name: "@starci/hfs", version: "1.0.0", exports: { "./runtime/*": "./runtime/*" } }),
        "lint/run.mjs": "import { step } from './step.mjs'\nexport function cachedLinters() { return step() }\n",
        "lint/step.mjs": "export function step() { return 1 }\n",
        "lint/eslint-list.cjs": "process.exitCode = 0\n",
        "lint/bound-sys.cjs": "globalThis.bound = true\n",
        "src/command.mjs": "export const command = 1\n",
        "runtime/scripts/judge.mjs": "export function judged() { return 1 }\nexport function unjudged() { return 1 }\nexport { deep } from './deep.mjs'\n",
        "runtime/scripts/deep.mjs": "export function deep() { return 1 }\n",
        "runtime/knowledge/named.yaml": "a: 1\n",
        "runtime/knowledge/pins.yaml": "a: 1\n",
        ...hfs
    }
    for (const [file, body] of Object.entries(files)) write(root, HFS + "/" + file, body)
    write(root, CANON + "/package.json", JSON.stringify({ name: "@starci/eslint-canon-be", version: "1.0.0" }))
    write(root, CANON + "/index.js", "import { judged, deep } from '@starci/hfs/runtime/scripts/judge.mjs'\nexport const data = 'knowledge/named.yaml'\nexport default [judged, deep]\n" + canon)
    write(root, "package.json", JSON.stringify({ devDependencies: { "@starci/hfs": "1.0.0" } }))
    write(root, "package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: { "": { devDependencies: { "@starci/hfs": "1.0.0" } }, [HFS]: { version: "1.0.0" }, [CANON]: {} } }))
    git(root, ["add", "package.json", "package-lock.json"])
    return root
}
/** The diff of one gate after `edit`, which is undone by the next baseline. */
async function after(root: string, edit: () => void) {
    assert.equal((await run(root, "--save-baseline")).code, 0)
    edit()
    const hfs = (await run(root, "--gate", "hfs", "--compute-diff")).data
    const lint = (await run(root, "--gate", "lint", "--compute-diff")).data
    return [hfs?.fullGateRequired, lint?.fullGateRequired]
}
const edit = (root: string, file: string, from: string, to: string) => () => {
    const target = path.join(root, HFS, file)
    fs.writeFileSync(target, fs.readFileSync(target, "utf8").replace(from, to))
}

test("a raise of HFS outside what lint reaches asks the hfs gate alone, inside it both", async t => {
    const root = lintApp(t)
    const raise = () => {
        edit(root, "package.json", "1.0.0", "1.0.1")()
        for (const file of ["package.json", "package-lock.json"]) write(root, file, fs.readFileSync(path.join(root, file), "utf8").replaceAll("1.0.0", "1.0.1"))
    }
    assert.deepEqual(await after(root, () => { raise(); edit(root, "src/command.mjs", "1", "2")(); edit(root, "runtime/scripts/judge.mjs", "unjudged() { return 1", "unjudged() { return 2")(); edit(root, "runtime/knowledge/pins.yaml", "1", "2")() }), [true, false])
    assert.deepEqual(await after(root, () => { edit(root, "runtime/scripts/judge.mjs", "judged() { return 1", "judged() { return 2")() }), [true, true])
    assert.deepEqual(await after(root, edit(root, "runtime/scripts/deep.mjs", "return 1", "return 2")), [true, true])
    assert.deepEqual(await after(root, edit(root, "runtime/knowledge/named.yaml", "1", "2")), [true, true])
    assert.deepEqual(await after(root, edit(root, "lint/step.mjs", "return 1", "return 2")), [true, true])
    assert.deepEqual(await after(root, edit(root, "lint/eslint-list.cjs", "= 0", "= 1")), [true, true])
})

test("a lint digest that cannot be made leaves every change of HFS in lint's reach", async t => {
    const computed = "export const load = name => import('@starci/hfs/runtime/scripts/' + name)\n"
    for (const [canon, hfs] of [[computed, {}], ["import { gone } from '@starci/hfs/runtime/scripts/judge.mjs'\n", {}], ["", { "lint/run.mjs": "export const nothing = 1\n" }]] as const) {
        const root = lintApp(t, canon, hfs)
        assert.deepEqual(await after(root, edit(root, "src/command.mjs", "1", "2")), [true, true], canon)
    }
})

test("a baseline of another shape is no baseline", async t => {
    const root = appRepo(t)
    const saved = await run(root, "--save-baseline")
    const good = JSON.parse(fs.readFileSync(saved.file, "utf8")) as Record<string, unknown>
    const { judge, ...older } = good
    for (const other of [older, { ...good, schema: 2 }, { ...good, judge: [] }]) {
        fs.writeFileSync(saved.file, JSON.stringify(other))
        const result = await run(root, "--compute-diff")
        assert.equal(result.data?.status, "NO_BASELINE", result.out)
    }
    assert.ok(judge)
})
