// `app check --gate lint --files` beside the records of the lint gate: a dependant the gate judged as it stands is answered from its record, one that reads something else is linted,
// and nothing a file check finds is recorded (contexts/lane/cache/what-is-reused.yaml).
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { appRepo, FILES, write } from "../test/helpers/check-cache-structure-support.mts"
import { nativeOrchestrate } from "../test/fixtures/orchestrate.mts"
import { main } from "../src/main.mjs"
import { git } from "./git.mjs"
import type { LinterRunner } from "../lint/run.mjs"

const A = "be/src/a.ts", READER = "be/src/reader.ts", FAR = "be/src/far.ts"
const APP = {
    ...FILES,
    "be/tsconfig.json": JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", strict: true, noEmit: true }, include: ["src/**/*.ts"] }),
    [A]: "export const a = (): number => 1\n",
    [READER]: "import { a } from './a'\nexport const reader = a()\n",
    [FAR]: "import { reader } from './reader'\nexport const far = reader\n",
}

function installed(root: string, name: string, files: Record<string, string>) {
    write(root, `node_modules/${name}/package.json`, JSON.stringify({ name, version: "1.0.0", starciSource: "1", type: "module", main: "index.mjs", exports: { ".": "./index.mjs", "./package.json": "./package.json", "./runtime/*": "./runtime/*" } }))
    for (const [file, text] of Object.entries(files)) write(root, `node_modules/${name}/${file}`, text)
}

test("a dependant is answered from the record the gate would reuse, linted when it reads something else, and no record is written", async t => {
    const cwd = appRepo(t, APP)
    installed(cwd, "@starci/eslint-canon-be", {
        "index.mjs": "import { rules } from './rules.mjs'\nconst plugin = { rules }\nexport default plugin\nexport const loadHfs = () => ({})\nexport const starciBeConfig = () => [{ files: ['src/**/*.ts'], plugins: { x: plugin }, rules: { 'x/typed': 'error' } }]\nexport const crossFileInputs = []\n",
        "rules.mjs": "const typed = { create: () => ({}) }\nexport const rules = { typed }\n"
    })
    // What runs is a checkout, whose records no other tree could trust: the app holds a package to keep them under.
    installed(cwd, "@starci/hfs", {
        "index.mjs": "export default {}\n",
        "lint/run.mjs": "export const cachedLinters = (files) => files\n",
        "lint/eslint-list.cjs": "exports.lint = () => 1\n",
        "lint/bound-sys.cjs": "exports.bound = () => 1\n",
        "runtime/scripts/hfs/view.mjs": "const hfsView = (opened) => opened\nexport const openHfsView = () => hfsView({})\n",
        "runtime/scripts/hfs/slots.mjs": "export const createSlotResolver = () => ({})\nexport const ruleParams = () => ({})\nexport const openHfs = () => ({ manifest: {}, repo: {} })\n"
    })
    git(cwd, ["checkout", "-q", "-b", "lane"])
    const linted: string[] = []
    // A rule that reads types: it speaks up about a reader whenever `a` answers a text.
    const runLinter: LinterRunner = async ({ cwd: side, list }) => {
        const texts = fs.readFileSync(path.join(cwd, A), "utf8").includes("string")
        const files = list ?? fs.readdirSync(path.join(side, "src")).map(file => `src/${file}`)
        linted.push(...files.map(file => `be/${file}`))
        return { results: files.map(file => ({ filePath: path.join(side, file), messages: texts && file !== "src/a.ts" ? [{ ruleId: "x/typed", severity: 2, message: "reads a text", line: 1, column: 1 }] : [] })) }
    }
    const check = async (...args: string[]) => {
        let output = "", error = ""
        linted.length = 0
        const code = await main(["check", "--gate=lint", "--json", ...args], { cwd, env: { STARCI_BASE_REF: "main" }, orchestrate: nativeOrchestrate, runLinter, hfsDir: path.join(cwd, "node_modules/@starci/hfs"), stdout: text => { output += text }, stderr: text => { error += text } })
        return { code, error, linted: [...linted].sort(), answer: JSON.parse(output || "{}") as { findings: { path: string }[], reasons: string[], expanded: string[] } }
    }
    const cache = path.join(cwd, ".starcistacks/cache")
    const records = () => (fs.readdirSync(cache, { recursive: true }) as string[]).filter(file => fs.statSync(path.join(cache, file)).isFile()).sort().map(file => [file, fs.readFileSync(path.join(cache, file), "utf8")])
    const named = (result: Awaited<ReturnType<typeof check>>) => [...new Set(result.answer.findings.map(item => item.path))].sort()

    // The gate judged the tree before the change: its records say nothing of the readers of a type that moved since.
    const gate = await check()
    assert.equal(fs.existsSync(cache), true, gate.error)
    write(cwd, A, "export const a = (): string => 'x'\n")
    const before = records()
    const first = await check("--files", A)
    assert.deepEqual(first.linted, [A, FAR, READER], first.error)
    assert.deepEqual(named(first), [FAR, READER], "a new finding of a dependant is caught")
    assert.deepEqual(records(), before, "a file check records nothing")

    // The gate judged the changed tree: its verdict on the dependants stands, and only the named file is linted.
    await check()
    const kept = records()
    const second = await check("--files", A)
    assert.deepEqual(second.linted, [A], second.error)
    assert.deepEqual(named(second), [FAR, READER], "a recorded finding is still given")
    assert.deepEqual(second.answer.expanded.sort(), [FAR, READER])
    assert.deepEqual(records(), kept)

    // One dependant edited since: it alone is linted again, with what reads it.
    write(cwd, FAR, "import { reader } from './reader'\nexport const far = reader // edited\n")
    assert.deepEqual((await check("--files", A)).linted, [A, FAR])
})
