import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import type { TreeReport } from "../runtime/scripts/hfs/tree/build-tree.mjs"
import { main } from "../src/main.mjs"
import { nativeOrchestrate } from "./fixtures/orchestrate.mts"
import { appRepo, write } from "./helpers/check-cache-structure-support.mts"

async function run(cwd: string, ...args: string[]) {
    let out = "", err = ""
    const env = { STARCI_CACHE_HOME: path.join(cwd, "node_modules", ".cache") }
    const code = await main(["check", "--build-tree", ...args], { cwd, env, orchestrate: nativeOrchestrate, stdout: text => { out += text }, stderr: text => { err += text } })
    return { code, out, err }
}

test("--build-tree says what it read and judges nothing, not even a file that breaks a rule", async t => {
    const root = appRepo(t)
    write(root, "package.json", JSON.stringify({ name: "demo", private: true }))
    write(root, "be/src/notes.ts", "import { other } from './other';\nimport { gone } from './gone';\nexport const notes = [other, gone];\n")
    write(root, "be/src/other.ts", "export const other = 1;\n")
    const { code, out, err } = await run(root, "--json")
    assert.equal(code, 0, err)
    const report = JSON.parse(out) as TreeReport
    assert.deepEqual(report.sides.map(item => item.side), ["be", "fe"])
    assert.equal(report.sides[0]?.links, 1)
    assert.equal(report.files, report.sides.reduce((sum, item) => sum + item.files + item.beside, 0))
    assert.ok(report.peakMb > 0)
    const said = await run(root)
    assert.match(said.out, /be: \d+ source files, .* 1 imports between files, .*\n.*\n\d+ files read .* MB at most; nothing was judged\n$/u)
    assert.ok(!fs.existsSync(path.join(root, ".starcistacks", "cache")) && !fs.existsSync(path.join(root, "node_modules", ".cache")))
})

test("--build-tree takes no selector of a check", async t => {
    const root = appRepo(t)
    for (const flag of ["--gate=hfs", "--fresh", "--files=be/src/a.ts", "--side=be"]) {
        const { code, err } = await run(root, flag)
        assert.equal(code, 2, flag)
        assert.match(err, /--build-tree/u)
    }
})
