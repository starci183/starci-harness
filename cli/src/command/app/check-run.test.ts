// The one level of `app check`: a lane's gate, a push of dev or main, the release and CI run the same whole check (command/app/check-run.ts,
// push.ts, command/lane/gate.ts). `--level` is gone and refused; a push judges its pins first.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { Refusal } from "../../shared/errors.js"
import type { VerbResult } from "../../shared/verb.js"
import type { PushTarget } from "../../shared/packages/dev-local.js"
import { isWholeRun, pushRefsOf, pushTargetOfArgs, refuseLevel, runAppCheck } from "./check-run.js"
import type { CheckPorts } from "./check-run.js"

const ZERO = "0".repeat(40)
const line = (ref: string): string => `refs/heads/x ${"a".repeat(40)} ${ref} ${ZERO}`

interface World {
    readonly ports: CheckPorts
    readonly log: string[]
    readonly targets: PushTarget[]
    readonly forwarded: (readonly string[])[]
}

const world = (options: { readonly depsOff?: boolean; readonly deps?: () => readonly string[]; readonly hfsExit?: number } = {}): World => {
    const log: string[] = []
    const targets: PushTarget[] = []
    const forwarded: (readonly string[])[] = []
    const ports: CheckPorts = {
        depsOff: () => options.depsOff === true,
        deps: (target) => {
            targets.push(target)
            return Promise.resolve(options.deps?.() ?? [])
        },
        hfs: (args): Promise<VerbResult<unknown>> => {
            forwarded.push(args)
            log.push("hfs")
            return Promise.resolve({ data: { findings: [] }, message: "", exitCode: options.hfsExit ?? 0 })
        },
        say: (text) => log.push(text),
    }
    return { ports, log, targets, forwarded }
}

const push = (ref: string): string[] => ["--env", "prod", "--push-refs", line(ref)]
const run = (args: readonly string[], w: World, asMain = false) => runAppCheck(args, w.ports, { asMain, current: "lane/x" })

void test("--level is refused with a line that says what to run, in every spelling", () => {
    for (const args of [["--level", "dev"], ["--level=full"], ["--env", "prod", "--level"]]) {
        assert.throws(() => {
            refuseLevel(args)
        }, (error: unknown) => error instanceof Refusal && error.code === "CLI_USAGE" && /--level is gone.*starci app check.*--gate/u.test(error.message), args.join(" "))
    }
    refuseLevel(["--env", "prod", "--gate", "lint"])
})

void test("a run is whole with no selector; --gate and --side ask for a part", () => {
    assert.equal(isWholeRun(["--env", "prod", "--json", "--push-refs", "x"]), true)
    for (const flag of ["--gate", "--files", "--side", "--fix", "--coverage-from", "--shard", "--out", "--fresh", "--staged", "--ratchet", "--profile"]) {
        assert.equal(isWholeRun([flag, "x"]), false, flag)
        assert.equal(isWholeRun([`${flag}=x`]), false, flag)
    }
})

void test("file selections reach HFS intact and its partial report is returned unchanged", async () => {
    const args = ["--gate", "types", "--gate=codecov", "--gate", "test", "--files", "src/a.ts,src/b.ts", "--files=src/c.ts"]
    const w = world()
    const result = { data: { output: { status: "PARTIAL", partial: true, gates: ["types", "codecov", "test"] } }, message: "", exitCode: 1 }
    const ports: CheckPorts = {
        ...w.ports,
        hfs: async (forwarded) => {
            await w.ports.hfs(forwarded)
            return result
        },
    }
    assert.equal(await runAppCheck(args, ports, { asMain: false, current: "lane/x" }), result)
    assert.deepEqual(w.forwarded, [args])
    assert.deepEqual(w.targets, [])
})

void test("partial checks do not read the branch or evaluate the dependency profile", async () => {
    const w = world()
    const result = await runAppCheck(["--gate=hfs", "--files=a.ts"], {
        ...w.ports, depsOff: () => assert.fail("profile for dependency gate")
    }, { asMain: false, get current(): string { return assert.fail("branch lookup") } })
    assert.equal(result.exitCode, 0)
})

void test("a file selection cannot use a push pass or check dependencies for a push", async () => {
    const w = world()
    const covered = { ...w.ports, hotfix: () => "covered" }
    for (const args of [["--push-refs", line("refs/heads/dev"), "--files=a.ts"], ["--files", "a.ts", "--push-refs=x"]]) {
        await assert.rejects(runAppCheck(["--gate", "hfs", ...args], covered, { asMain: false, current: "dev" }),
            (error: unknown) => error instanceof Refusal && error.exitCode === 2 && /--files.*--push-refs.*--gate <gate>/u.test(error.message))
    }
    assert.deepEqual(w.log, [])
    assert.deepEqual(w.targets, [])
})

void test("a check of named files is refused for production without loading the registry of unrelated commands", (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "local-check-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }) })
    writeFileSync(join(cwd, "hfs.json"), "{}\n")
    const main = fileURLToPath(new URL("../../main.js", import.meta.url))
    const probe = join(cwd, "probe.mjs")
    const registry = new URL("../../registry.js", import.meta.url).href
    writeFileSync(probe, `import { registerHooks } from "node:module"
registerHooks({ load(url, context, next) {
    if (url === ${JSON.stringify(registry)}) throw new Error("registry loaded")
    return next(url, context)
} })\n`)
    const env = { ...process.env, STARCI_LOCAL_ROOT: join(cwd, "state"), NODE_TEST_CONTEXT: undefined, STARCI_ROLE: undefined }
    const reply = spawnSync(process.execPath, ["--import", pathToFileURL(probe).href, main, "app", "check", "--gate=lint", "--files=a.ts", "--env=prod", "--json"], { cwd, env, encoding: "utf8" })
    assert.equal(reply.status, 2, reply.stdout + reply.stderr)
    assert.match(reply.stdout, /"code": "CLI_USAGE"/u)
    assert.ok(reply.stdout.includes("--files"))
})

void test("the built CLI refuses --files before release and production checks", (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "check-files-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }) })
    writeFileSync(join(cwd, "hfs.json"), "{}\n")
    const main = fileURLToPath(new URL("../../main.js", import.meta.url))
    const env = { ...process.env, STARCI_LOCAL_ROOT: join(cwd, "state"), NODE_TEST_CONTEXT: undefined, STARCI_ROLE: undefined }
    for (const flag of ["--release=true", "--env=prod"]) {
        const reply = spawnSync(process.execPath, [main, "app", "check", "--gate=hfs", "--files", "a.ts", flag, "--json"], { cwd, env, encoding: "utf8" })
        assert.equal(reply.status, 2, reply.stdout + reply.stderr)
        assert.match(reply.stdout, /"code": "CLI_USAGE"/u)
        assert.match(reply.stdout, /--files.*(?:--release|--env prod)/u)
    }
})

void test("the structure gate of the installed @starci/hfs reaches its verdict through the built CLI, its own child process included", (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "check-real-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }) })
    writeFileSync(join(cwd, "hfs.json"), "{}\n")
    writeFileSync(join(cwd, "package.json"), '{ "name": "real", "private": true }\n')
    for (const args of [["init", "-q"], ["add", "-A"]]) assert.equal(spawnSync("git", args, { cwd }).status, 0)
    const main = fileURLToPath(new URL("../../main.js", import.meta.url))
    const env = { ...process.env, STARCI_LOCAL_ROOT: join(cwd, "state"), NODE_TEST_CONTEXT: undefined, STARCI_ROLE: undefined }
    const reply = spawnSync(process.execPath, [main, "app", "check", "--gate=hfs", "--json"], { cwd, env, encoding: "utf8" })
    const report = JSON.parse(reply.stdout) as { readonly data: { readonly output: { readonly findings: readonly { readonly code: string; readonly message: string }[] } } }
    const { findings } = report.data.output
    assert.deepEqual(findings.filter((finding) => finding.code === "HFS_STEP_FAILED"), [], "a step that gives no verdict")
    assert.ok(findings.some((finding) => finding.code === "HFS_DECLARATION_INVALID"), "the rules judged the empty declaration")
})

void test("a push of dev, a lane branch, main and a run with no push all hand @starci/hfs the same arguments", async () => {
    const forwarded: (readonly string[])[] = []
    for (const args of [push("refs/heads/dev"), push("refs/heads/lane/x"), push("refs/heads/main"), ["--env", "prod"]]) {
        const w = world()
        assert.equal((await run(args, w)).exitCode, 0)
        forwarded.push(...w.forwarded)
    }
    assert.deepEqual(forwarded, [["--env", "prod"], ["--env", "prod"], ["--env", "prod"], ["--env", "prod"]])
})

void test("the pins are judged for the pushed refs, else for the checked-out branch; a --gate run with no push judges none", async () => {
    const pushed = world()
    await run(push("refs/heads/dev"), pushed)
    const local = world()
    await run(["--env", "prod"], local)
    const part = world()
    await run(["--gate", "lint"], part)
    assert.deepEqual([pushed.targets.map((t) => t.refs), local.targets.map((t) => t.refs), part.targets], [[["refs/heads/dev"]], [["refs/heads/lane/x"]], []])
})

void test("a refused pin stops the run before @starci/hfs; a declared-off deps gate is skipped, except on a push judged as main", async () => {
    const refuses = (): never => {
        throw new Refusal("DEPS_PIN_UNPUBLISHED", "CI cannot install these committed @starci pins")
    }
    const refused = world({ deps: refuses })
    const answer = await run(["--env", "prod"], refused)
    assert.equal(answer.exitCode, 1)
    assert.deepEqual((answer.data as { findings: { code: string; path: string }[] }).findings.map((f) => [f.code, f.path]), [["DEPS_PIN_UNPUBLISHED", "package.json"]])
    assert.equal(refused.forwarded.length, 0)
    const off = world({ deps: refuses, depsOff: true })
    assert.equal((await run(push("refs/heads/dev"), off)).exitCode, 0)
    assert.ok(off.log.some((text) => text.startsWith("deps: off by declaration")))
    const main = world({ deps: refuses, depsOff: true })
    assert.equal((await run(push("refs/heads/main"), main, true)).exitCode, 1)
    assert.equal(main.forwarded.length, 0)
    const noted = world({ deps: () => ["dev-local: refs/heads/dev accepts DEPS_PIN_UNPUBLISHED"] })
    const accepted = await run(["--env", "prod"], noted)
    assert.deepEqual((accepted.data as { deps?: { notes: string[] } }).deps?.notes, ["dev-local: refs/heads/dev accepts DEPS_PIN_UNPUBLISHED"])
    assert.equal(pushRefsOf(["--push-refs=abc"]), "abc")
})

void test("a clean tree can lose an ignored compiler input between a whole check and the push", async () => {
    const w = world()
    assert.equal((await run(["--env", "prod"], w)).exitCode, 0)
    const finding = { code: "TS2322", message: "The fallback declaration has a different type" }
    const changed: CheckPorts = {
        ...w.ports,
        hfs: (args) => {
            w.forwarded.push(args)
            return Promise.resolve({ data: { findings: [finding] }, message: finding.message, exitCode: 1 })
        },
    }
    const reply = await runAppCheck(push("refs/heads/dev"), changed, { asMain: false, current: "dev" })
    assert.equal(reply.exitCode, 1)
    assert.deepEqual(reply.data, { findings: [finding] })
    assert.deepEqual(w.forwarded, [["--env", "prod"], ["--env", "prod"]])
})

void test("a push after a green run checks pins and asks HFS to reuse verified records", async () => {
    const w = world()
    for (const args of [["--env", "prod"], push("refs/heads/dev"), push("refs/heads/main")]) {
        assert.equal((await run(args, w)).exitCode, 0)
    }
    assert.deepEqual(w.forwarded, [["--env", "prod"], ["--env", "prod"], ["--env", "prod"]])
    assert.equal(w.targets.length, 3)
})

void test("a stale install refusal from HFS survives a previous successful run", async () => {
    const w = world()
    await run(["--env", "prod"], w)
    const stale = world({ hfsExit: 1 })
    const reply = await runAppCheck(push("refs/heads/dev"), { ...w.ports, hfs: stale.ports.hfs }, { asMain: false, current: "dev" })
    assert.equal(reply.exitCode, 1)
    assert.equal(stale.forwarded.length, 1)
})

void test("a standing hotfix pass skips the check for its one push: no deps gate, no hfs", async () => {
    const w = world()
    const covered: CheckPorts = { ...w.ports, hotfix: (refs) => (refs === undefined ? undefined : "hotfix: abc is the one commit of the running starci lane hotfix") }
    const answer = await runAppCheck(push("refs/heads/dev"), covered, { asMain: false, current: "dev" })
    assert.equal(answer.exitCode, 0)
    assert.equal(w.forwarded.length, 0)
    assert.equal(w.targets.length, 0)
    assert.match(w.log.at(-1) ?? "", /^hotfix: abc/u)
    await runAppCheck(["--env", "prod"], covered, { asMain: false, current: "dev" })
    assert.equal(w.forwarded.length, 1, "a run with no push refs is judged as before")
})

void test("a lane push names its own branch as the target", () => {
    assert.deepEqual(pushTargetOfArgs(["-u", "origin", "HEAD"], "lane/x").refs, ["refs/heads/lane/x"])
    assert.deepEqual(pushTargetOfArgs([], undefined).refs, [])
})

void test("a push of main or a release tag asks whether a full check is owed, before anything runs; a push of dev or a lane does not", async () => {
    const w = world()
    const asked: string[] = []
    const owing: CheckPorts = { ...w.ports, owed: (_sha, ref) => { asked.push(ref); return Promise.reject(new Refusal("LAND_CHECK_OWED", "owed")) } }
    for (const ref of ["refs/heads/main", "refs/tags/v1.0.0"]) await assert.rejects(runAppCheck(push(ref), owing, { asMain: true, current: "dev" }), { code: "LAND_CHECK_OWED" })
    assert.deepEqual(w.log, [])
    for (const ref of ["refs/heads/dev", "refs/heads/lane/x"]) await runAppCheck(push(ref), owing, { asMain: false, current: "dev" })
    assert.deepEqual(asked, ["refs/heads/main", "refs/tags/v1.0.0"])
})
