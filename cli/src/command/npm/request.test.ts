// `starci npm run` and `starci npm exec`: the kind a command states, what may be stopped to be measured, and arguments that reach the program as they were given.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { Refusal } from "../../shared/errors.js"
import { RUN_KINDS, runOn } from "../../shared/heavy/index.js"
import type { RunRequest, RunResult } from "../../shared/heavy/index.js"
import { doorOn, ownStore, steadyMachine } from "../../shared/heavy/virtual-host-fixture.js"
import { timeoutMsOf } from "../../shared/outcome.js"
import { resolveKind } from "./kind.js"
import { scriptKind, toolKind } from "../../shared/packages/script-kind.js"
import { npmExec, npmExecVerb } from "./exec.js"
import { execRequest, scriptRequest } from "./request.js"
import { npmRun, npmRunVerb } from "./run.js"

const store = ownStore("starci-npm-door-")
test.after(store.remove)

/** The real door, on a store and a host of the spec's own, that keeps what it was asked. */
const door = (): { readonly asked: RunRequest[]; readonly run: (request: RunRequest) => Promise<RunResult> } => {
    const asked: RunRequest[] = []
    const host = doorOn(steadyMachine())
    return { asked, run: (request) => { asked.push(request); return runOn(host, request) } }
}

const refusal = (code: string) => (error: unknown): boolean => error instanceof Refusal && error.code === code

const app = (t: TestContext, scripts: Readonly<Record<string, string>>): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-npm-run-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "app", version: "1.0.0", scripts }))
    return root
}

void test("a kind is read from a script's exact name or the program, never from an argument", () => {
    assert.deepEqual(["build", "test", "lint", "typecheck", "build:fe", "test:e2e", "constructor"].map(scriptKind), ["build", "test", "eslint", "tsc", undefined, undefined, undefined])
    assert.equal(toolKind(["eslint", "."]), "eslint")
    assert.equal(toolKind(["stylelint", "a.css"]), "eslint")
    assert.equal(toolKind(["next", "build"]), "appBuild")
    assert.equal(toolKind(["next", "dev"]), undefined)
    assert.equal(toolKind(["other", "eslint", "tsc"]), undefined)
    assert.equal(toolKind(["node", "--test", "dist/a.test.js"]), "test")
    assert.equal(toolKind(["node", "--import", "--test"]), "test")
    assert.equal(toolKind(["node", "run.js", "--test"]), undefined, "a word of the script's own")
    assert.equal(toolKind(["C:/node/node.exe", "D:/app/node_modules/jest/bin/jest.js", "--ci"]), "test")
    assert.equal(toolKind(["node", "node_modules/typescript/bin/tsc", "--noEmit"]), "tsc")
    assert.equal(toolKind(["node", "node_modules/next/dist/bin/next", "build"]), "appBuild")
    assert.equal(toolKind(["node", "scripts/jest.js"]), undefined, "a script of the app's own")
    assert.equal(toolKind([]), undefined)
})

void test("a command that does not say its kind is refused with every kind listed; a --kind that contradicts it is refused", () => {
    assert.throws(() => resolveKind(undefined, undefined, "npm run build:fe"), (error: unknown) => refusal("RUN_KIND_REQUIRED")(error) && error instanceof Error && RUN_KINDS.every((kind) => error.message.includes(kind)))
    assert.throws(() => resolveKind(undefined, "compile", "x"), refusal("CLI_USAGE"))
    assert.equal(resolveKind(undefined, "build", "x"), "build")
    assert.equal(resolveKind("tsc", "tsc", "x"), "tsc")
    assert.equal(resolveKind("build", "appBuild", "x"), "appBuild", "an app's own build is named build too")
    assert.throws(() => resolveKind("tsc", "eslint", "x"), refusal("RUN_KIND_CONTRADICTED"))
})

void test("a script runs by name with its arguments after --, labelled without them", (t) => {
    const root = app(t, { test: "node --test" })
    const asked = scriptRequest({ cwd: root, timeoutMs: 90_000 }, "test", ["--token=s3cret"])
    assert.deepEqual(asked.argv, ["npm", "run", "test", "--", "--token=s3cret"])
    assert.equal(asked.label, "npm run test")
    assert.equal(asked.kind, "test")
    assert.equal(asked.timeoutMs, 90_000)
    assert.throws(() => scriptRequest({ cwd: root }, "nope", []), refusal("NPM_SCRIPT_UNKNOWN"))
    assert.equal(timeoutMsOf("90"), 90_000)
    for (const flag of ["soon", "0", "1.5"]) assert.throws(() => timeoutMsOf(flag), refusal("CLI_USAGE"), flag)
})

void test("only a command that says its own kind and writes no source may be stopped part way to measure it", (t) => {
    const root = app(t, { build: "tsc -b", lint: "eslint . --fix", typecheck: "npm run gen && tsc", gen: "prisma generate", test: "jest", pretest: "npm run codegen", codegen: "x", other: "node x.js" })
    const restartable = (script: string, args: readonly string[] = [], kind?: string): boolean | undefined => scriptRequest({ cwd: root, kind }, script, args).restartable
    assert.equal(restartable("build"), true)
    assert.equal(restartable("build", ["--fix"]), false, "the caller's own arguments count")
    assert.equal(restartable("lint"), false, "the script fixes files")
    assert.equal(restartable("typecheck"), false, "a script it calls generates sources")
    assert.equal(restartable("test"), false, "what npm runs before it generates sources")
    assert.equal(restartable("other", [], "test"), false, "its kind is only the caller's word")
    assert.equal(execRequest({ cwd: root }, ["eslint", "."]).restartable, true)
    assert.equal(execRequest({ cwd: root }, ["eslint", "--fix", "."]).restartable, false)
    assert.equal(execRequest({ cwd: root }, ["jest", "-u"]).restartable, false)
    assert.equal(execRequest({ cwd: root, kind: "eslint" }, ["prettier", "."]).restartable, false)
})

void test("an explicit --smoke is the caller's word that the command may be stopped, for a kind that can be", (t) => {
    const root = app(t, { lint: "eslint . --fix", other: "node x.js" })
    for (const asked of [scriptRequest({ cwd: root, smoke: true }, "lint", []), scriptRequest({ cwd: root, kind: "build", smoke: true }, "other", [])]) {
        assert.equal(asked.smokeOnly, true)
        assert.equal(asked.restartable, true)
    }
    for (const kind of ["appBuild", "install", "uat"]) assert.throws(() => scriptRequest({ cwd: root, kind, smoke: true }, "other", []), refusal("RUN_SMOKE_KIND"), kind)
})

void test("exec runs only what the install holds, and never installs", (t) => {
    const root = app(t, {})
    assert.deepEqual(execRequest({ cwd: root }, ["eslint", ".", "--", "a.ts"]).argv, ["npx", "--no-install", "--", "eslint", ".", "--", "a.ts"])
    assert.throws(() => execRequest({ cwd: root, kind: "build" }, ["--yes", "evil"]), refusal("CLI_USAGE"))
    for (const command of [["npm", "ci"], ["npm", "install", "x"], ["pnpm", "add", "x"], ["yarn"]]) assert.throws(() => execRequest({ cwd: root, kind: "install" }, command), refusal("NPM_EXEC_INSTALL"), command.join(" "))
})

void test("node takes its own options before the file it runs, and a program as text never", async (t) => {
    const root = app(t, {})
    writeFileSync(join(root, "say.mjs"), "console.log(JSON.stringify(process.execArgv), process.argv[2])\n")
    const asked = execRequest({ cwd: root, kind: "tsc" }, ["node", "--liftoff-only", "--heap-growing-percent=40", join(root, "say.mjs"), "job"])
    assert.equal(asked.label, "npm exec node say.mjs")
    const ran = await door().run(asked)
    assert.equal(ran.exitCode, 0, ran.stderr)
    assert.equal(ran.stdout.split("\n").at(-1), '["--liftoff-only","--heap-growing-percent=40"] job')
    for (const command of [["node"], ["node", "--liftoff-only"], ["node", "-e", "1"], ["node", "-pe", "1"], ["node", "--eval=1", "x.js"]]) assert.throws(() => execRequest({ cwd: root, kind: "tsc" }, command), refusal("CLI_USAGE"), command.join(" "))
    assert.throws(() => execRequest({ cwd: root, kind: "install" }, ["node", "--liftoff-only", "/n/npm-cli.js", "ci"]), refusal("NPM_EXEC_INSTALL"))
})

void test("an argument reaches the program through the real npm as it was given, whatever a shell would make of it", async (t) => {
    const root = app(t, { show: "node show.cjs", test: "node show.cjs" })
    writeFileSync(join(root, "show.cjs"), "console.log(JSON.stringify(process.argv.slice(2)))\n")
    const bin = join(root, "node_modules", ".bin")
    mkdirSync(bin, { recursive: true })
    // The two launchers npm writes for a package's bin: a shell script, and its .cmd on Windows.
    writeFileSync(join(bin, "show"), "#!/bin/sh\nexec node \"$(dirname \"$0\")/../../show.cjs\" \"$@\"\n", { mode: 0o755 })
    writeFileSync(join(bin, "show.cmd"), "@ECHO off\r\nnode \"%~dp0\\..\\..\\show.cjs\" %*\r\n")
    const args = ["a b", "& echo pwned", "%PATH%", "$(echo pwned)", "`echo pwned`", "say \"hi\"", "it's", "a|b", "<in >out", "", "*", "--", "--prefix", "--version"]
    for (const asked of [scriptRequest({ cwd: root }, "test", args), execRequest({ cwd: root, kind: "test" }, ["show", ...args])]) {
        const ran = await door().run(asked)
        assert.equal(ran.exitCode, 0, ran.stderr)
        assert.deepEqual(JSON.parse(ran.stdout.split("\n").at(-1) ?? ""), args, asked.label)
    }
    assert.throws(() => scriptRequest({ cwd: root }, "test", ["a\nb"]), refusal("NPM_ARGUMENT_NEWLINE"))
})

void test("the folder to measure lies in the command's own", (t) => {
    const root = app(t, {})
    const of = (workloadDir: string): string | undefined => execRequest({ cwd: root, workloadDir }, ["tsc", "-p", "be/tsconfig.json"]).workloadDir
    assert.equal(of("be"), join(root, "be"))
    assert.equal(of(join(root, "be")), join(root, "be"))
    assert.equal(of("."), root)
    assert.equal(of("..be"), join(root, "..be"), "a name that only starts with two dots")
    for (const outside of ["..", "../../other", join(root, "..", "other"), `${root}-2`]) assert.throws(() => of(outside), refusal("RUN_WORKLOAD_OUTSIDE"), outside)
})

void test("npmExec runs node <file> on this Node with no npx between, with the caller's own bounds, and returns the output without printing it", async (t) => {
    const root = app(t, {})
    const file = join(root, "job.cjs")
    writeFileSync(file, "console.log(JSON.stringify([process.execPath, process.env.JOB, process.argv[2]])); console.error('job-says-note'); process.exit(3)\n")
    const { asked, run } = door()
    const printed = t.mock.method(process.stdout, "write")
    const told = t.mock.method(process.stderr, "write")
    const result = await npmExec({ cwd: root, kind: "eslint", command: ["node", file, "line\nbreak"], env: { JOB: "7" }, timeoutMs: 5000, maxOutputBytes: 1000, restartable: true }, run)
    // The test runner reports through the same stream, so only the job's own words count.
    const shown = [...printed.mock.calls, ...told.mock.calls].map((call) => typeof call.arguments[0] === "string" ? call.arguments[0] : Buffer.from(call.arguments[0]).toString("utf8")).join("")
    printed.mock.restore()
    told.mock.restore()
    assert.equal(shown.includes("job-says-note"), false, "the caller alone decides what is shown")
    assert.deepEqual(JSON.parse(result.stdout), [process.execPath, "7", "line\nbreak"])
    assert.equal(result.stderr.trimEnd(), "job-says-note")
    assert.equal(result.exitCode, 3)
    assert.equal(result.kind, "eslint")
    assert.equal(result.label, "npm exec node job.cjs")
    const [request] = asked
    assert.deepEqual(request?.argv, ["node", file, "line\nbreak"])
    assert.deepEqual([request.timeoutMs, request.maxOutputBytes, request.restartable, request.onOutput], [5000, 1000, true, undefined])
})

void test("a node command needs its kind, is not stopped to be measured unless the caller says so, and cannot hide an install", (t) => {
    const root = app(t, {})
    assert.throws(() => execRequest({ cwd: root }, ["node", "job.mjs"]), refusal("RUN_KIND_REQUIRED"))
    assert.equal(execRequest({ cwd: root, kind: "tsc" }, ["node", "job.mjs"]).restartable, false)
    assert.equal(execRequest({ cwd: root }, ["eslint", "."]).restartable, true)
    assert.equal(execRequest({ cwd: root, restartable: false }, ["eslint", "."]).restartable, false, "the caller knows more than the words say")
    assert.throws(() => execRequest({ cwd: root, kind: "install" }, ["node", "C:/node/node_modules/npm/bin/npm-cli.js", "ci"]), refusal("NPM_EXEC_INSTALL"))
    for (const command of [["node"], ["node", "-e", "1"]]) assert.throws(() => execRequest({ cwd: root, kind: "tsc" }, command), refusal("CLI_USAGE"))
})

void test("npmRun returns a script's output and exit code the same way", async (t) => {
    const root = app(t, { test: "node -e \"console.log('ran'); process.exit(5)\"" })
    const result = await npmRun({ cwd: root, script: "test" }, door().run)
    assert.match(result.stdout, /^ran$/mu)
    assert.equal(result.exitCode, 5)
    assert.equal(result.label, "npm run test")
})

void test("both commands declare that a command which does not say its kind needs --kind", () => {
    const askedOfRun = (script: string, kind?: string): string | undefined => npmRunVerb.demands?.({ script, kind })
    const askedOfExec = (command: readonly string[], kind?: string): string | undefined => npmExecVerb.demands?.({ command, kind })
    assert.match(askedOfRun("codegen") ?? "", /"npm run codegen" does not say what kind of work it is/)
    assert.match(askedOfRun("build", "test") ?? "", /is build/)
    assert.match(askedOfRun("codegen", "much") ?? "", /--kind takes one of/)
    assert.match(askedOfExec(["playwright", "test"]) ?? "", /"npm exec playwright" does not say/)
    for (const right of [askedOfRun("build"), askedOfRun("codegen", "build"), askedOfExec(["node", "--test", "a.js"]), askedOfExec(["playwright", "test"], "uat")]) assert.equal(right, undefined)
})
