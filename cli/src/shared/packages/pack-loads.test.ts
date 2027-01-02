// A CLI is published only when its packed copy starts on the packages it pins (pack-loads.ts). Packages of the spec's own, installed without a registry.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureNpm } from "../exec.js"
import { TIMED_OUT, run as runProcess } from "../process/index.js"
import type { RunRequest, RunResult } from "../process/index.js"
import { ownStore } from "../process/door-fixture.js"
import { assertCliLoads } from "./pack-loads.js"

const store = ownStore("starci-pack-loads-store-")
test.after(store.remove)

const root = mkdtempSync(join(tmpdir(), "starci-pack-loads-spec-"))
test.after(() => { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })

const packed = async (folder: string, files: Readonly<Record<string, string>>): Promise<string> => {
    const dir = join(root, folder)
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(dir, file, ".."), { recursive: true })
        writeFileSync(join(dir, file), text)
    }
    const run = await captureNpm(["pack", "--pack-destination", root, "--json"], dir)
    assert.equal(run.exitCode, 0, run.stderr)
    return join(root, (JSON.parse(run.stdout) as { readonly filename: string }[])[0]?.filename ?? "")
}
const sibling = (version: string, files: Readonly<Record<string, string>>): Promise<string> =>
    packed(`sibling-${version}`, { "package.json": JSON.stringify({ name: "@starci/spec-sibling", version, type: "module", exports: { "./*": "./*" } }), ...files })
const cli = (version: string, needs: string, files: Readonly<Record<string, string>>): Promise<string> =>
    packed(`cli-${version}`, { "package.json": JSON.stringify({ name: "spec-cli", version, type: "module", dependencies: { "@starci/spec-sibling": `file:${needs.replaceAll("\\", "/")}` } }), ...files })

/**
 * The real install of these two small packages takes about a second. npm may finish it and never exit (run 53274621581), and the budget of an install, a quarter of an
 * hour, is for a whole tree: here it is ended after half a minute without working and started again, three times at most, so npm's own hang is no red test.
 */
const installs = async (request: RunRequest): Promise<RunResult> => {
    let ran = await runProcess({ ...request, timeoutMs: 30_000 })
    for (let tried = 1; tried < 3 && ran.reason === TIMED_OUT; tried += 1) {
        rmSync(join(request.cwd, "node_modules"), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        ran = await runProcess({ ...request, timeoutMs: 30_000 })
    }
    return ran
}
const quiet = { run: installs, say: () => undefined, wait: () => Promise.resolve() }
const loads = (tarball: string): Promise<void> => assertCliLoads({ tarball, name: "spec-cli", registry: ["--offline"] }, quiet)

void test("a CLI whose pinned sibling has all it imports may be published; one whose sibling lacks a module is refused, whether it is loaded at the start or late", async () => {
    const whole = await sibling("2.0.0", { "plan.mjs": "export const plan = 1\n", "late.mjs": "export const late = 1\n" })
    const old = await sibling("1.0.0", { "late.mjs": "export const late = 1\n" })
    const early = { "dist/main.js": 'import { plan } from "@starci/spec-sibling/plan.mjs"\nconsole.log(plan)\n' }
    await loads(await cli("1.0.0", whole, early))
    await assert.rejects(loads(await cli("1.0.1", old, early)), /CLI_PACK_BROKEN|does not start on the packages it pins[\s\S]*plan\.mjs/u)
    const late = (name: string): Record<string, string> => ({ "dist/main.js": "console.log('starts')\n", "dist/verb.js": `export const run = () => import("@starci/spec-sibling/${name}")\n` })
    await loads(await cli("1.0.2", old, late("late.mjs")))
    await assert.rejects(loads(await cli("1.0.3", old, late("plan.mjs"))), /imports modules the packages it pins do not have[\s\S]*spec-sibling\/plan\.mjs/u)
})

/** An install that was ended for not working: npm placed something in the folder and never exited (the release gate of 063ce5c290). */
const hung = (request: RunRequest): RunResult => {
    mkdirSync(join(request.cwd, "node_modules"), { recursive: true })
    writeFileSync(join(request.cwd, "node_modules", "half-done"), "")
    const at = new Date().toISOString()
    return { id: "hung", state: "stopped", exitCode: null, reason: TIMED_OUT, queuedAt: at, startedAt: at, endedAt: at, workers: undefined, stdout: "added 2 packages in 200ms\n", stderr: "ended after 120s without working" }
}

void test("an install ended for not working is started once more in an emptied folder; one whose sibling npm does not serve yet is tried again; a second hang and any other failure are refused", async () => {
    const whole = await sibling("3.0.0", { "plan.mjs": "export const plan = 1\n" })
    const tarball = await cli("2.0.0", whole, { "dist/main.js": "console.log('starts')\n" })
    const given = { tarball, name: "spec-cli", registry: ["--offline"] }
    const told = async (answer: (request: RunRequest, start: number) => Promise<RunResult>): Promise<{ readonly starts: () => number; readonly said: string[]; readonly waited: number[]; readonly done: Promise<void> }> => {
        let starts = 0
        const said: string[] = []
        const waited: number[] = []
        const done = assertCliLoads(given, { run: (request) => answer(request, (starts += 1)), say: (line) => { said.push(line) }, wait: (ms) => { waited.push(ms); return Promise.resolve() } })
        await done.catch(() => undefined)
        return { starts: () => starts, said, waited, done }
    }

    const once = await told((request, start) => {
        if (start === 1) return Promise.resolve(hung(request))
        assert.equal(existsSync(join(request.cwd, "node_modules")), false, "what the hung install left is removed")
        assert.equal(existsSync(join(request.cwd, "package.json")), true)
        return installs(request)
    })
    await once.done
    assert.equal(once.starts(), 2)
    assert.equal(once.said.length, 1)
    assert.match(once.said[0] ?? "", /spec-cli[\s\S]*not working[\s\S]*once more/u)

    const twice = await told((request) => Promise.resolve(hung(request)))
    await assert.rejects(twice.done, (error: unknown) => error instanceof Error && (error as { code?: string }).code === "CLI_PACK_BROKEN" && /ended twice for not working \(timeout\)[\s\S]*without working/u.test(error.message))
    assert.equal(twice.starts(), 2)

    const failing = await told((request) => Promise.resolve({ ...hung(request), state: "failed", exitCode: 1, reason: "exit 1", stderr: "npm error code ERESOLVE" }))
    await assert.rejects(failing.done, /does not install with the packages it pins[\s\S]*ERESOLVE/u)
    assert.equal(failing.starts(), 1)
    assert.equal(failing.said.length, 0)

    const unserved = (request: RunRequest): RunResult => ({ ...hung(request), state: "failed", exitCode: 1, reason: "exit 1", stderr: "npm error code E404" })
    const late = await told((request, start) => start < 3 ? Promise.resolve(unserved(request)) : installs(request))
    await late.done
    assert.equal(late.starts(), 3)
    assert.deepEqual(late.waited, [30_000, 30_000])

    const never = await told((request) => Promise.resolve(unserved(request)))
    await assert.rejects(never.done, /does not install with the packages it pins[\s\S]*E404/u)
    assert.equal(never.starts(), 10)
})
