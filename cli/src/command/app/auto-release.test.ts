// An app's release with no human step (command/app/auto-release.ts): once the dev CI of a landing is green, dev's untagged version is released through
// app check --release --execute and app release push --execute in a worktree at dev's tip, one release of an app at a time; a red step is recorded for the
// owner's channel and pushes nothing past itself; a version released already, or a dev that moved, releases nothing. Dry until --execute.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { autoRelease, failureFile, releaseAfterGreen, releaseLock, releaseTag } from "../../shared/lane/auto-release.js"
import type { AutoReleaseDeps, ReleaseFailure } from "../../shared/lane/auto-release.js"
import { prepareMain } from "./prepare-main.js"
import type { PrepareDeps } from "./prepare-main.js"

const DEV = "b".repeat(40)

interface Shape {
    readonly tagged?: boolean
    readonly busy?: boolean
    readonly red?: string
    readonly prefix?: string
}

const fakeDeps = (shape: Shape): { readonly deps: AutoReleaseDeps; readonly log: string[]; readonly records: ReleaseFailure[] } => {
    const log: string[] = []
    const records: ReleaseFailure[] = []
    const ok = { ok: true, out: "", err: "" }
    const deps: AutoReleaseDeps = {
        git: (_cwd, args) => {
            if (args[0] === "rev-parse" && args[1] === "origin/dev") return Promise.resolve({ ...ok, out: DEV })
            if (args[0] === "show" && args[1]?.endsWith(":package.json") === true) return Promise.resolve({ ...ok, out: JSON.stringify({ version: "0.0.44" }) })
            if (args[0] === "show") return Promise.resolve(shape.prefix === undefined ? { ok: false, out: "", err: "no such path" } : { ...ok, out: `release:\n  tagPrefix: ${shape.prefix}\n` })
            if (args[0] === "rev-parse" && args.includes("--verify")) {
                log.push(`tag? ${String(args.at(-1))}`)
                return Promise.resolve({ ...ok, ok: shape.tagged ?? false })
            }
            return Promise.resolve(ok)
        },
        lock: (file) => {
            log.push(`lock ${file}`)
            return !(shape.busy ?? false)
        },
        unlock: (file) => log.push(`unlock ${file}`),
        release: (_repo, sha) => {
            log.push(`release ${sha.slice(0, 4)}`)
            return Promise.resolve(shape.red === undefined ? undefined : { step: shape.red, run: { exitCode: 1, timedOut: false, stdout: "", stderr: "HFS_GATE_RED lint" } })
        },
        record: (_file, failure) => records.push(failure),
    }
    return { deps, log, records }
}

void test("a green dev whose version has no release tag is released in a worktree at its tip, under the app's release lock", async () => {
    const { deps, log } = fakeDeps({})
    const done = await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: true }, deps)
    assert.equal(done.state, "released")
    assert.equal(done.tag, "v0.0.44")
    assert.deepEqual(log, ["tag? refs/tags/v0.0.44", `lock ${releaseLock("/lanes", "/apps/nivoos")}`, "release bbbb", `unlock ${releaseLock("/lanes", "/apps/nivoos")}`])
})

void test("a red release step is recorded for the owner's channel, refuses, and releases the lock", async () => {
    const { deps, log, records } = fakeDeps({ red: "starci app check --release --execute" })
    await assert.rejects(autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: true }, deps), (error: { code?: string; message?: string }) => error.code === "APP_RELEASE_AUTO_RED" && (error.message ?? "").includes("nothing past it was pushed"))
    assert.equal(records.length, 1)
    assert.deepEqual(records.map((record) => [record.tag, record.step]), [["v0.0.44", "starci app check --release --execute"]])
    assert.equal(log.at(-1), `unlock ${releaseLock("/lanes", "/apps/nivoos")}`)
    assert.match(failureFile("/lanes", "/apps/nivoos", DEV), /_land-status[\\/]_release[\\/]nivoos-bbbbbbbbbbbb\.json$/u)
})

void test("a version released already, a dev that moved, a busy release and a dry run release nothing", async () => {
    const tagged = fakeDeps({ tagged: true })
    assert.equal((await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: true }, tagged.deps)).state, "released-already")
    assert.equal(tagged.log.some((line) => line.startsWith("release")), false)
    const moved = fakeDeps({})
    assert.equal((await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: "c".repeat(40), execute: true }, moved.deps)).state, "moved")
    assert.deepEqual(moved.log, [])
    const busy = fakeDeps({ busy: true })
    assert.equal((await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: true }, busy.deps)).state, "busy")
    assert.equal(busy.log.some((line) => line.startsWith("release") || line.startsWith("unlock")), false)
    const dry = fakeDeps({})
    assert.equal((await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: false }, dry.deps)).state, "would-release")
    assert.equal(dry.log.some((line) => line.startsWith("lock")), false)
})

void test("the release tag takes the declaration's release.tagPrefix, else v", async () => {
    assert.equal(releaseTag("", "1.2.3"), "v1.2.3")
    assert.equal(releaseTag("release:\n  tagPrefix: app-v\n", "1.2.3"), "app-v1.2.3")
    const prefixed = fakeDeps({ prefix: "app-v" })
    assert.equal((await autoRelease({ repo: "/apps/nivoos", lanes: "/lanes", sha: DEV, execute: false }, prefixed.deps)).tag, "app-v0.0.44")
})

void test("after a green dev the watcher's release step says what happened and never throws; the harness releases through promote.yml instead", async (t) => {
    const scratch = mkdtempSync(join(tmpdir(), "starci-release-auto-"))
    t.after(() => { rmSync(scratch, { recursive: true, force: true }); })
    const said: string[] = []
    const { deps, log } = fakeDeps({})
    await releaseAfterGreen(scratch, "/lanes", DEV, (line) => said.push(line), deps)
    assert.match(said.join("\n"), /^release: /u, "a checkout that is no repository is said, not thrown")
    const harness = fileURLToPath(new URL("../../../../", import.meta.url))
    const quiet: string[] = []
    await releaseAfterGreen(harness, "/lanes", DEV, (line) => quiet.push(line), deps)
    assert.deepEqual(quiet, [])
    assert.deepEqual(log, [])
})

const OWING = `${"c".repeat(40)} ${"d".repeat(40)}\nland lane a onto dev\n\nFull-check: owed (land.unchecked)\n`

/** `fakeDeps` with the CI and the full check of preparing main: dev owes it when `owed`, and the settlement moves dev to `tip`. */
const prepareDeps = (given: { readonly owed?: boolean; readonly ci?: boolean; readonly check?: string }) => {
    const base = fakeDeps({})
    const tip = "e".repeat(40)
    let dev = DEV
    const deps: PrepareDeps = {
        ...base.deps,
        git: (cwd, args) => {
            if (args[0] === "rev-parse" && args[1] === "origin/dev") return Promise.resolve({ ok: true, out: dev, err: "" })
            if (args[0] === "log") return Promise.resolve({ ok: true, out: given.owed === true && dev === DEV ? OWING : "", err: "" })
            return base.deps.git(cwd, args)
        },
        ci: (_repo, _lanes, sha) => {
            base.log.push(`ci ${sha.slice(0, 4)}`)
            return Promise.resolve({ green: given.ci ?? true, said: "said" })
        },
        look: () => Promise.resolve([]),
        settle: (_repo, sha) => {
            base.log.push(`full check ${sha.slice(0, 4)}`)
            if (given.check !== undefined) return Promise.resolve({ step: given.check, run: { exitCode: 1, timedOut: false, stdout: "", stderr: "HFS_GATE_RED secrets" } })
            dev = tip
            return Promise.resolve({ tip })
        },
    }
    return { ...base, deps }
}

const steps = (log: readonly string[]): string[] => log.filter((line) => /^(?:ci|full check|release) /u.test(line))

void test("preparing main follows the CI of dev, runs the full check dev owes, and releases the commit that settled it", async () => {
    const owing = prepareDeps({ owed: true })
    assert.equal((await prepareMain({ repo: "/apps/nivoos", lanes: "/lanes", execute: true }, owing.deps)).state, "released")
    assert.deepEqual(steps(owing.log), ["ci bbbb", "full check bbbb", "release eeee"])
    const clear = prepareDeps({})
    assert.equal((await prepareMain({ repo: "/apps/nivoos", lanes: "/lanes", execute: true }, clear.deps)).state, "released")
    assert.deepEqual(steps(clear.log), ["ci bbbb", "release bbbb"])
})

void test("preparing main releases nothing on a red CI or a red full check, and does nothing when dry", async () => {
    const red = prepareDeps({ owed: true, ci: false })
    await assert.rejects(prepareMain({ repo: "/apps/nivoos", lanes: "/lanes", execute: true }, red.deps), (error: { code?: string }) => error.code === "APP_RELEASE_AUTO_CI")
    assert.deepEqual(steps(red.log), ["ci bbbb"])
    const failing = prepareDeps({ owed: true, check: "starci app check --env prod" })
    await assert.rejects(prepareMain({ repo: "/apps/nivoos", lanes: "/lanes", execute: true }, failing.deps), (error: { code?: string }) => error.code === "APP_RELEASE_AUTO_RED")
    assert.deepEqual(steps(failing.log), ["ci bbbb", "full check bbbb"])
    assert.deepEqual(failing.records.map((record) => record.step), ["starci app check --env prod"])
    const dry = prepareDeps({ owed: true })
    assert.equal((await prepareMain({ repo: "/apps/nivoos", lanes: "/lanes", execute: false }, dry.deps)).state, "would-release")
    assert.deepEqual(steps(dry.log), [])
})
