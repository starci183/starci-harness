import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { runLinter } from "../lint/run.mjs"
import { nativeTestNode } from "../test/fixtures/heavy-node.mts"
import { toolCacheDir } from "./run-log.mjs"
import { CACHE_DIR } from "./types.mjs"
import { MANAGED_CI } from "../runtime/scripts/lib/bypass-markers.mjs"
import { checkSelectedStructure } from "../runtime/scripts/hfs/check.mjs"
import { activeProfile, selectedModes } from "../runtime/scripts/hfs/branch-profile.mjs"
import { appRepo, FAKE_KEY, FILES, filesOf, recordFs, write } from "../test/helpers/check-cache-structure-support.mts"
import { nativeCommand, nativeOrchestrate, orchestrateWith } from "../test/fixtures/orchestrate.mts"
import { git } from "./git.mjs"
import type { PlanStep } from "../runtime/scripts/api/node/plan.mjs"
import { main, USAGE } from "../src/main.mjs"

async function check(cwd: string, argv: string[], env: NodeJS.ProcessEnv = {}) {
    let output = "", error = ""
    const code = await main(["check", ...argv], {
        cwd, env, orchestrate: nativeOrchestrate,
        stdout: text => { output += text },
        stderr: text => { error += text }
    })
    return { code, output, error }
}

test("HFS follows owner cycles across unselected files and refreshes its graph after edits", async t => {
    const a = "be/src/modules/domain/alpha/index.ts", b = "be/src/modules/domain/beta/index.ts"
    const incoming = "export { a } from '../alpha/index.js'\nexport const b = 2\n"
    const cwd = appRepo(t, { ...FILES, "package.json": "{}", [a]: "export { b } from '../beta/index.js'\nexport const a = 1\n", [b]: incoming })
    const env = { STARCI_CACHE_HOME: path.join(cwd, ".scratch") }
    async function inspect(count: number) {
        const answer = await check(cwd, ["--gate", "hfs", "--files", b, "--json"], env)
        const data = JSON.parse(answer.output) as { findings: { code: string }[], reasons: string[] }
        assert.equal(data.findings.filter(item => item.code === "ARCH_OWNER_CYCLE").length, count)
        return data.reasons.join(" ")
    }
    await inspect(1)
    assert.match(await inspect(1), /0 scanned/u)
    const index = path.join(toolCacheDir(cwd, env), "architecture", "be.json")
    fs.writeFileSync(index, '{"schema":"old","rows":{}}')
    assert.match(await inspect(1), /0 reused/u)
    write(cwd, b, "export const b = 2\n")
    await inspect(0)
    write(cwd, b, incoming)
    await inspect(1)
    write(cwd, a, "export const a = 1\n")
    await inspect(0)
})

test("local HFS forces unchanged tracked files, expands the source owner and keeps the check cache intact", async t => {
    const source = "be/src/modules/domain/order/a.ts"
    const cleanPath = ".starcistacks/tech-debt/.gitkeep"
    const cwd = appRepo(t, { ...FILES, "package.json": "{}", [source]: "export {}\n", "unrelated.bad": "", "selected.bad": "", [cleanPath]: "" })
    const sentinel = path.join(CACHE_DIR, "sentinel")
    write(cwd, sentinel, "unchanged")
    const result = await check(cwd, ["--gate=hfs", "--files", `${source},selected.bad`, "--files=./selected.bad", "--json"])
    assert.equal(result.code, 1, result.error)
    const data = JSON.parse(result.output) as {
        status: string, partial: boolean, files: string[], expanded: string[], reasons: string[],
        findings: { path: string, code: string }[]
    }
    assert.equal(data.status, "PARTIAL")
    assert.equal(data.partial, true)
    assert.equal("ok" in data, false)
    assert.deepEqual(data.files, [source, "selected.bad"])
    assert.ok(data.expanded.includes("be/src/modules/domain/order"))
    assert.ok(data.reasons.some(reason => reason.includes("owner")))
    assert.ok(data.reasons.some(reason => reason.includes("architecture") && reason.includes("not judged")))
    assert.ok(data.findings.some(finding => finding.path === "selected.bad" && finding.code === "HFS_SLOT_UNDECLARED"))
    assert.ok(data.findings.some(finding => finding.path === "be/src/modules/domain/order/index.ts"))
    assert.ok(data.findings.every(finding => finding.path !== "unrelated.bad"))
    assert.deepEqual(fs.readdirSync(path.join(cwd, CACHE_DIR)), ["sentinel"])
    assert.equal(fs.readFileSync(path.join(cwd, sentinel), "utf8"), "unchanged")
    const text = await check(cwd, ["--gate", "hfs", "--env=local", "--files=README.md"])
    assert.equal(text.code, 1, text.error)
    assert.match(text.output, /^PARTIAL.*README\.md/u)
    assert.match(text.output, /cross-file/u)
    assert.match(text.output, /ms/u)
    assert.match(text.output, /HFS_README_INVALID/u)
    assert.doesNotMatch(text.output, /selected\.bad/u)
    const clean = await check(cwd, ["--gate=hfs", `--files=${cleanPath}`, "--json"])
    assert.equal(clean.code, 0, clean.error || clean.output)
    assert.match(clean.output, /"status": "PARTIAL"/u)
    assert.match(USAGE, /--files/u)
})

test("two named files never read a third file, a TypeScript program or a cached record", async t => {
    const selected = ["be/src/notes.ts", "be/src/other.ts"]
    const files = { ...FILES, "be/src/unrelated.ts": "export const unrelated = 1", "fe/src/unrelated.ts": "", "be/tsconfig.json": "broken" }
    const cwd = appRepo(t, files)
    for (const gate of ["hfs", "secrets"] as const) {
        const started = performance.now()
        const { value, accessed } = recordFs(cwd, () => checkSelectedStructure(cwd, gate, selected, Object.keys(files), () => {}))
        t.diagnostic(`${gate} selected 2 files in ${(performance.now() - started).toFixed(2)} ms`)
        assert.equal(value.checked, 2)
        const inputs = [...filesOf(accessed)].filter(name => name !== "hfs.json")
        assert.deepEqual(inputs.sort(), [...selected].sort())
        assert.ok(![...accessed].some(entry => /^(?:readdirSync|opendirSync) /u.test(entry)))
        assert.equal(fs.existsSync(path.join(cwd, CACHE_DIR)), false)
    }
})

test("a file on an undeclared side cannot be counted as checked", async t => {
    const declaration = JSON.stringify({ hfs: 3, kind: "app", project: "demo", sides: { be: { apps: [{ name: "api", kind: "api" }] } } })
    const cwd = appRepo(t, { ...FILES, "hfs.json": declaration, "fe/src/unowned.ts": "" })
    const result = await check(cwd, ["--gate=hfs", "--files=fe/src/unowned.ts", "--json"])
    assert.equal(result.code, 2)
    assert.match(result.output, /undeclared side/u)
})

test("a selected input forces its HFS reader even when the reader is not in the list", async t => {
    const declaration = ".starcistacks/application-stacks.yaml"
    const cwd = appRepo(t, {
        ...FILES, [declaration]: "schema: starci/application-stacks\n",
        [MANAGED_CI]: ["jobs:", "  test:", "    continue" + "-on-error: true", ""].join("\n")
    })
    const run = await check(cwd, ["--gate=hfs", "--files", declaration, "--json"])
    assert.equal(run.code, 1, run.error)
    const data = JSON.parse(run.output) as { expanded: string[], findings: { path: string, code: string }[] }
    assert.ok(data.expanded.includes(MANAGED_CI))
    assert.ok(data.findings.some(finding => finding.path === MANAGED_CI && finding.code === "HFS_BYPASS_MARKER"))
})

test("a malformed, unavailable or unsafe selection cannot become a full or empty successful run", async t => {
    const cwd = appRepo(t)
    fs.unlinkSync(path.join(cwd, "be/src/other.ts"))
    write(cwd, "local.ts", "")
    for (const input of ["", " ", ",README.md", "README.md,", "README.md,missing", "be/src/other.ts",
        "../README.md", "be/../README.md", path.resolve(cwd, "README.md"), "C:\\project\\README.md", "be", "local.ts"]) {
        const result = await check(cwd, ["--gate", "hfs", "--files", input])
        assert.equal(result.code, 2, input)
        assert.match(result.error, /--files/u)
        assert.equal(result.output, "")
    }
    assert.equal(fs.existsSync(path.join(cwd, CACHE_DIR)), false)
})

test("a tracked path that now leads outside the root through a linked directory is refused", async t => {
    const cwd = appRepo(t)
    const other = appRepo(t)
    fs.renameSync(path.join(cwd, "be"), path.join(cwd, "original"))
    fs.symlinkSync(path.join(other, "be"), path.join(cwd, "be"), "junction")
    const result = await check(cwd, ["--gate=hfs", "--files=be/src/notes.ts"])
    assert.equal(result.code, 2)
    assert.match(result.error, /--files.*outside/u)
    assert.equal(result.output, "")
})

test("file debugging requires an explicit gate and cannot supply another operation or official evidence", async t => {
    const cwd = appRepo(t)
    for (const args of [[], ["--gate=wrong"], ...[
        "--fresh", "--fresh-gate=hfs", "--verdict=answer", "--out=report", "--fix", "--side=be", "--profile",
        "--staged", "--ratchet", "--env=prod", "--shard=1/1", "--coverage-from=coverage", "--release"
    ].map(flag => ["--gate=hfs", flag])]) {
        const result = await check(cwd, [...args, "--files=README.md"])
        assert.equal(result.code, 2, args.join(" "))
        assert.equal(result.output, "")
    }
    for (const env of [{ CI: "1" }, { GITHUB_ACTIONS: "true" }]) {
        const result = await check(cwd, ["--gate=hfs", "--files=README.md"], env)
        assert.equal(result.code, 2)
        assert.match(result.error, /local/u)
    }
    for (const file of [CACHE_DIR, "answer", "report"]) assert.equal(fs.existsSync(path.join(cwd, file)), false)
})

test("file mode keeps install checks and the same gate modes even when the branch is irrelevant", async t => {
    const cwd = appRepo(t)
    const env = { STARCI_JUDGED_BRANCH: "dev" }
    write(cwd, ".starcistacks/application-stacks.yaml", "schema: starci/application-stacks\nbranches:\n  dev:\n    gates:\n      lint: report\n")
    const full = activeProfile(cwd, env)
    assert.equal(full.modes.lint, "report")
    assert.equal(selectedModes(cwd, env, ["lint", "hfs"]).lint, full.modes.lint)
    assert.equal(selectedModes(cwd, {}, ["hfs"]).hfs, full.modes.hfs)
    write(cwd, "package-lock.json", JSON.stringify({ packages: { "node_modules/missing": { version: "1.0.0" } } }))
    const refused = await check(cwd, ["--gate=hfs", "--files=README.md"])
    assert.equal(refused.code, 2)
    assert.match(refused.error, /CHECK_INSTALL_BEHIND/u)
})

test("an ordinary HFS check still reaches the regular gate without --files", async t => {
    const cwd = appRepo(t)
    const result = await check(cwd, ["--profile", "--gate=hfs"])
    assert.equal(result.code, 0, result.error)
    assert.doesNotMatch(result.output, /PARTIAL/u)
})

test("repeated gates judge only the named files with Prettier, ESLint, stylelint and secrets, timed separately", async t => {
    const source = "be/src/notes.ts", style = "fe/apps/web/src/theme.css"
    const cwd = appRepo(t, { ...FILES, [source]: `export const key = "${FAKE_KEY}"\n`, [style]: "a {}\n", "fe/apps/web/src/unrelated.css": "" })
    write(cwd, "node_modules/@starci/eslint-canon-be/package.json", JSON.stringify({ name: "@starci/eslint-canon-be", main: "index.mjs" }))
    write(cwd, "node_modules/@starci/eslint-canon-be/index.mjs", 'export const loadHfs = () => ({}), starciBeConfig = () => [{ files: ["src/**/*.ts"] }]')
    const formatted: string[] = [], linted: string[] = []
    let output = "", error = ""
    const code = await main(["check", "--gate=secrets", "--gate", "format", "--gate=lint", "--gate=lint", "--files", `${source},${style}`, "--json"], {
        cwd, env: {}, orchestrate: nativeOrchestrate, stdout: line => { output += line }, stderr: line => { error += line },
        prettier: {
            getFileInfo: () => ({ ignored: false, inferredParser: "typescript" }),
            resolveConfig: () => ({}), format: text => text,
            check: (_text, options) => { formatted.push(String(options.filepath)); return false }
        },
        runLinter: async spec => {
            const paths = spec.pkg === "eslint" ? (spec.list ?? []) : spec.args.filter(arg => arg.endsWith(".css"))
            linted.push(...paths.map(file => path.join(spec.cwd, file)))
            return { results: paths.map(file => spec.pkg === "eslint"
                ? { filePath: path.join(spec.cwd, file), messages: [{ ruleId: "app/file", severity: 2, message: "source issue" }] }
                : { source: path.join(spec.cwd, file), warnings: [{ rule: "app/style", text: "style issue" }] }) }
        }
    })
    assert.equal(code, 1, error)
    const expected = [source, style].map(file => path.join(cwd, file)).sort()
    assert.deepEqual(formatted.sort(), expected)
    assert.deepEqual(linted.sort(), expected)
    const data = JSON.parse(output) as { status: string, gates: string[], reports: { gate: string, checked: number, elapsedMs: number }[], findings: { code: string }[], elapsedMs: number, selectionMillis: number, setupMillis: number }
    assert.equal(data.status, "PARTIAL")
    assert.deepEqual(data.gates, ["secrets", "format", "lint"])
    assert.deepEqual(data.reports.map(report => report.gate), data.gates)
    assert.ok(data.selectionMillis >= 0 && data.setupMillis >= 0 && data.elapsedMs >= data.selectionMillis + data.setupMillis)
    assert.ok(data.reports.every(report => report.checked === 2 && report.elapsedMs >= 0 && data.elapsedMs >= report.elapsedMs))
    for (const id of ["HFS_PLAINTEXT_SECRET", "HFS_FORMAT", "app/file", "app/style"]) assert.ok(data.findings.some(item => item.code === id), id)
    assert.ok(!output.includes(FAKE_KEY))
    assert.equal(fs.existsSync(path.join(cwd, CACHE_DIR)), false)
})

test("a requested gate that judged no applicable input reports it and cannot return a clean result", async t => {
    const cwd = appRepo(t)
    const result = await check(cwd, ["--gate=lint", "--files=README.md", "--json"])
    assert.equal(result.code, 2)
    assert.match(result.output, /PARTIAL/u)
    assert.match(result.output, /not judged/u)
    assert.equal(fs.existsSync(path.join(cwd, CACHE_DIR)), false)
})

test("app check ESLint keeps local rules and never enters a project graph rule", async t => {
    const cwd = appRepo(t)
    write(cwd, "node_modules/eslint/package.json", JSON.stringify({ name: "eslint", bin: "eslint.js", main: "index.js" }))
    write(cwd, "node_modules/eslint/index.js", `
        exports.ESLint = class {
            constructor({ruleFilter}) {
                for(const ruleId of ["starci-be/owner-cycle", "starci-fe/tier-direction"]) if(ruleFilter({ruleId})) throw Error(ruleId)
                if(!ruleFilter({ruleId:"starci-be/jwt-alg-pinned"})) throw Error("lost native rule")
            }
            async lintFiles(files) { return files.map(filePath => ({ filePath, messages: [] })) }
        }
    `)
    for (const options of [{}, { list: ["src/notes.ts"] }, { list: ["src/notes.ts"], only: [{ rules: ["starci-be/jwt-alg-pinned", "starci-be/owner-cycle"], files: ["src/notes.ts"], untyped: false }] }]) {
        const answer = await runLinter({ cwd: path.join(cwd, "be"), bound: cwd, pkg: "eslint", bin: "eslint", args: ["."], ...options }, nativeTestNode)
        assert.equal(answer.error, undefined)
        assert.equal(answer.results?.length, 1)
    }
})

test("selected lint and types share a plan, submit independently and report in request order", async t => {
    const cwd = appRepo(t)
    write(cwd, "node_modules/@starci/eslint-canon-be/package.json", JSON.stringify({ name: "@starci/eslint-canon-be", main: "index.mjs" }))
    write(cwd, "node_modules/@starci/eslint-canon-be/index.mjs", 'export const loadHfs = () => ({}), starciBeConfig = () => [{ files: ["src/**/*.ts"] }]')
    write(cwd, "node_modules/eslint/package.json", JSON.stringify({ name: "eslint", bin: "eslint.js" }))
    const source = path.join(cwd, "be/src/notes.ts")
    let output = "", count = 0, plans = 0
    let bothStarted: () => void
    const ready = new Promise<void>((resolve, reject) => {
        bothStarted = resolve
        const timer = setTimeout(() => reject(new Error("programs were serialized")), 5000)
        t.after(() => clearTimeout(timer))
    })
    const orchestrate = orchestrateWith(async step => {
        if (++count === 2) bothStarted()
        await ready
        const stdout = step.args.includes("tsc") ? source + "\n" : JSON.stringify([{ filePath: source, messages: [] }])
        return { id: step.id, state: "passed", output: { exitCode: 0, stdout, stderr: "" } }
    })
    const exit = await main(["check", "--gate=types,lint", "--files=be/src/notes.ts", "--json"], {
        cwd, env: {}, orchestrate: async steps => { plans++; return orchestrate(steps) },
        stdout: text => { output += text }, stderr: () => {}
    })
    assert.equal(exit, 0, output)
    assert.equal(count, 2)
    assert.equal(plans, 1)
    const data = JSON.parse(output) as { reports: { gate: string }[] }
    assert.deepEqual(data.reports.map(report => report.gate), ["types", "lint"])
})

test("each public gate has a separate PARTIAL report, including the two coverage selectors", async t => {
    const cwd = appRepo(t)
    const gates = ["hfs", "format", "secrets", "lint", "types", "test", "audit", "uiaudit", "sonar", "codecov"]
    let output = ""
    const code = await main(["check", ...gates.map(gate => "--gate=" + gate), "--files=README.md", "--json"], {
        cwd, env: {}, orchestrate: orchestrateWith(async () => { throw new Error("No external commands in this fixture.") }),
        stdout: text => { output += text }, stderr: () => {},
        prettier: {
            getFileInfo: () => ({ ignored: false, inferredParser: "markdown" }),
            resolveConfig: () => ({}), format: text => text, check: () => true
        }
    })
    assert.equal(code, 2)
    const data = JSON.parse(output) as { status: string, reports: { gate: string, checked: number, reasons: string[] }[] }
    assert.equal(data.status, "PARTIAL")
    assert.deepEqual(data.reports.map(report => report.gate), gates)
    assert.ok(data.reports.every(report => report.checked > 0 || report.reasons.some(line => line.includes("not judged"))))
    assert.equal(fs.existsSync(path.join(cwd, CACHE_DIR)), false)
})

test("selected lint also judges the dependants of changed exported types, and builds no program for a body-only change", async t => {
    const a = "be/src/a.ts", b = "be/src/b.ts", c = "be/src/unrelated.ts"
    const all = { ...FILES, "package.json": "{}", [a]: "export const a = (): number => 1\n", [b]: "import { a } from './a'\nexport const b = a() + 1\n", [c]: "export const c = 1\n" }
    const cwd = appRepo(t, all)
    write(cwd, "node_modules/@starci/eslint-canon-be/package.json", JSON.stringify({ name: "@starci/eslint-canon-be", main: "index.mjs" }))
    write(cwd, "node_modules/@starci/eslint-canon-be/index.mjs", 'export const loadHfs = () => ({}), starciBeConfig = () => [{ files: ["src/**/*.ts"] }]')
    git(cwd, ["checkout", "-q", "-b", "lane"])
    const run = async () => {
        const linted: string[] = [], steps: PlanStep[] = []
        let output = ""
        await main(["check", "--gate=lint", "--files", a, "--json"], {
            cwd, env: {}, orchestrate: orchestrateWith(nativeCommand, steps), stdout: text => { output += text }, stderr: () => {},
            runLinter: async spec => {
                linted.push(...(spec.list ?? []))
                return { results: (spec.list ?? []).map(file => ({ filePath: path.join(spec.cwd, file), messages: [] })) }
            }
        })
        const data = JSON.parse(output) as { expanded: string[], reasons: string[], reports: { checked: number }[] }
        return { linted: linted.sort(), programs: steps.filter(step => JSON.stringify(step).includes("tsc-launch")).length, expanded: data.expanded, reasons: data.reasons.join(" "), checked: data.reports[0]?.checked }
    }
    write(cwd, a, "export const a = (): number => 2\n")
    const body = await run()
    assert.deepEqual([body.linted, body.expanded, body.programs], [["src/a.ts"], [], 0])
    write(cwd, a, "export const a = async (): Promise<number> => 1\n")
    const signature = await run()
    assert.deepEqual(signature.linted, ["src/a.ts", "src/b.ts"])
    assert.deepEqual(signature.expanded, [b])
    assert.equal(signature.checked, 2)
    assert.equal(signature.programs, 1)
    assert.match(signature.reasons, /exported types/iu)
})
