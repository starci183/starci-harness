import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { borrowFromSibling, engineKey, frontKey as read, manageChecks, residentClient, serveChecks, warmFiles, workerChannel, workerReady } from "./check-daemon.js"
import { askElsewhereFirst, helperAsked, lendReading, readHost } from "../host-reader.js"

void test("a replacement HFS package changes the engine key with the same application and entry point", t => {
    const cwd = mkdtempSync(join(tmpdir(), "check-package-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    const manifest = join(cwd, "package.json")
    const key = () => engineKey(cwd, "hfs", [], manifest)
    writeFileSync(manifest, '{"version":"1"}')
    const initial = key()
    writeFileSync(manifest, '{"version":"2"}')
    assert.notEqual(key(), initial)
    const second = key()
    writeFileSync(join(cwd, "starci-files.json"), '{"runtime/slots.json":"changed"}')
    assert.notEqual(key(), second)
})

void test("the warm front end accepts only the same local profile, file gate and installation", t => {
    const cwd = mkdtempSync(join(tmpdir(), "warm-front-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    const key = read(cwd, "lint", {})
    assert.notEqual(key, read(cwd, "hfs", {}))
    for (const name of ["CI", "GITHUB_ACTIONS", "STARCI_JUDGED_BRANCH", "STARCI_PROFILE_GATES", "GIT_INDEX_FILE"]) {
        assert.notEqual(key, read(cwd, "lint", { [name]: "changed" }), name)
    }
    mkdirSync(join(cwd, "node_modules"))
    writeFileSync(join(cwd, "node_modules", ".package-lock.json"), "{}")
    assert.notEqual(key, read(cwd, "lint", {}))
})

void test("a warm file request uses the existing judge, forwards its exit and retires on changed settings", async t => {
    const cwd = mkdtempSync(join(tmpdir(), "warm-judge-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    const channel = workerChannel(cwd, "lint")
    mkdirSync(dirname(channel), { recursive: true })
    const config = join(cwd, "tsconfig.json")
    writeFileSync(config, "{}")
    const paths = ["a.ts", "fe/[id].tsx"]
    let calls = 0
    assert.equal(await workerReady(cwd, "lint"), false)
    await serveChecks(channel, "lint", files => {
        calls++
        return Promise.resolve({ checked: files.length, findings: [], reasons: [], expanded: [] })
    }, 5000, undefined, undefined, () => null, {
        root: cwd,
        main: async (args, io) => {
            assert.deepEqual(args, ["check", "--gate", "lint", "--files=a.ts", "--files=fe/[id].tsx", "--json"])
            await io.orchestrate?.([{ id: "file diagnostics", judge: async () => {
                const answer = await io.resident?.("lint", paths, ["tsconfig.json"])
                io.stdout(String(answer?.checked))
                io.stderr("notes")
            } }])
            return 1
        },
    })
    assert.equal(await workerReady(cwd, "lint"), true)
    assert.equal(await warmFiles(cwd, "lint", ["--release"], false), undefined)
    assert.equal(await warmFiles(cwd, "lint", ["x.css"], true), undefined)
    assert.deepEqual(await warmFiles(cwd, "lint", paths, true), { stdout: "2", stderr: "notes", exitCode: 1 })
    writeFileSync(config, '{"strict":true}')
    assert.equal(await warmFiles(cwd, "lint", paths, true), undefined)
    assert.equal(calls, 1)
    assert.equal(await workerReady(cwd, "lint"), false)
})

void test("a worker serves three calls, notices new settings, and shuts down on idle", async t => {
    const cwd = mkdtempSync(join(tmpdir(), "check-worker-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    const config = "tsconfig.json"
    const files = ["a.ts"]
    const tracked = [...files, config]
    writeFileSync(join(cwd, config), "{}")
    writeFileSync(join(cwd, "a.ts"), "one")
    const key = engineKey(cwd, "types", tracked)
    let starts = 0
    let installs = 0
    const seen: string[] = []
    const client = residentClient(cwd, cwd, async (channel, gate) => {
        starts++
        await serveChecks(channel, gate, paths => {
            seen.push(...paths)
            return Promise.resolve({ checked: paths.length, expanded: [], findings: [], reasons: [] })
        }, 500, undefined, undefined, () => { installs++; return null })
    })
    for (const text of ["one", "two", "three"]) {
        writeFileSync(join(cwd, "a.ts"), text)
        const reply = await client("types", files, tracked)
        assert.equal(reply?.checked, 1)
        assert.equal(engineKey(cwd, "types", tracked), key)
    }
    assert.equal(await client.install(["types"]), null)
    assert.equal(installs, 1)
    assert.equal(await client.install(["audit"]), undefined)
    assert.deepEqual(seen, ["a.ts", "a.ts", "a.ts"])
    assert.equal(await client("audit", files, tracked), undefined)
    writeFileSync(join(cwd, config), '{"strict":true}')
    assert.notEqual(engineKey(cwd, "types", tracked), key)
    assert.equal(starts, 1)
    assert.equal((await client("types", files, tracked))?.checked, 1)
    assert.equal(starts, 2)
    await new Promise(resolve => setTimeout(resolve, 1050))
    assert.equal(existsSync(join(cwd, "types.json")), false)
})

/** Serves a worker of `cwd` that lends what `lend` gives; `held` keeps a judge running until it is let go. */
const lending = async (cwd: string, lend: () => Promise<{ askedMs: number; line: string } | undefined>, held?: Promise<void>): Promise<void> => {
    const channel = workerChannel(cwd, "hfs")
    mkdirSync(dirname(channel), { recursive: true })
    await serveChecks(channel, "hfs", async () => {
        await held
        return { checked: 1, findings: [], reasons: [], expanded: [] }
    }, 5000, undefined, undefined, () => null, {
        root: cwd,
        main: async (_args, io) => {
            await io.orchestrate?.([{ id: "file diagnostics", judge: async () => { await io.resident?.("hfs", ["a.ts"], []) } }])
            return 0
        },
    }, lend)
}

const inTemp = (t: { after: (done: () => void) => void }, prefix: string): string => {
    const cwd = mkdtempSync(join(tmpdir(), prefix))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    return cwd
}

void test("a ping hands the worker's reading of the host to who asks, even while the worker judges", { timeout: 20_000 }, async t => {
    const cwd = inTemp(t, "warm-lend-")
    let release = (): void => undefined
    const held = new Promise<void>(resolve => { release = resolve })
    const reading = { askedMs: Date.now(), line: "8,1|1,0,1,0,0" }
    await lending(cwd, () => Promise.resolve(reading), held)
    const judged = warmFiles(cwd, "hfs", ["a.ts"], false)
    const taken: unknown[] = []
    assert.equal(await workerReady(cwd, "hfs", lent => { taken.push(lent); return true }), true)
    assert.deepEqual(taken, [reading])
    release()
    assert.equal((await judged)?.exitCode, 0)
})

void test("a worker with no reading, or a slow or failing one, is still ready and lends nothing", async t => {
    const never = (): Promise<undefined> => new Promise(() => undefined)
    for (const lend of [() => Promise.resolve(undefined), () => Promise.reject(new Error("no host")), never]) {
        const cwd = inTemp(t, "warm-none-")
        await lending(cwd, lend)
        const taken: unknown[] = []
        const started = Date.now()
        assert.equal(await workerReady(cwd, "hfs", lent => { taken.push(lent); return false }), true)
        assert.deepEqual(taken, [undefined])
        assert.ok(Date.now() - started < 1000)
    }
})

void test("a worker that dies between the ping and the check leaves the regular path in charge", async t => {
    const cwd = inTemp(t, "warm-dies-")
    await lending(cwd, () => Promise.resolve(undefined))
    assert.equal(await workerReady(cwd, "hfs"), true)
    // Nothing answers on the channel any more, as after the process was killed.
    writeFileSync(workerChannel(cwd, "hfs"), "00000000-0000-0000-0000-000000000000")
    assert.equal(await warmFiles(cwd, "hfs", ["a.ts"], false), undefined)
    assert.equal(await workerReady(cwd, "hfs"), false)
})

void test("a worker without a helper reads the host from a sibling that has one, fresh at each lending, and starts none", { timeout: 60_000 }, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "starci-sibling-"))
    t.after(() => { rmSync(cwd, { recursive: true, force: true }) })
    const channel = workerChannel(cwd, "hfs")
    mkdirSync(dirname(channel), { recursive: true })
    const line = `1000,100|${String(process.pid)},${String(process.ppid)},1048576,0,0`
    let lendings = 0
    await serveChecks(channel, "hfs", () => Promise.resolve({ checked: 0, expanded: [], findings: [], reasons: [] }), 60_000, undefined, undefined, undefined, undefined,
        () => { lendings++; return Promise.resolve({ askedMs: Date.now(), line }) })
    t.after(async () => {
        askElsewhereFirst(undefined)
        await manageChecks(cwd, "stop")
    })
    askElsewhereFirst(() => borrowFromSibling(cwd, "lint"))
    assert.deepEqual((await readHost())?.rows.map((row) => row.pid), [process.pid])
    await delay(5)
    assert.equal((await lendReading())?.line, line)
    assert.equal(lendings, 2, "what is lent on is asked anew")
    assert.equal(helperAsked(), false)
})
