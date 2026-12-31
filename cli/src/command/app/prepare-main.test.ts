// Preparing main (command/app/prepare-main.ts): a dev that moved releases nothing and is refused as that, a failure of the full check is recorded for the
// owner, one preparing of an app runs at a time, and the dry form says what would happen. The seams to GitHub and the full check: prepare-ci.test.ts.
import assert from "node:assert/strict"
import test from "node:test"
import type { ReleaseFailure } from "../../shared/lane/auto-release.js"
import { prepareMain } from "./prepare-main.js"
import type { PrepareDeps } from "./prepare-main.js"

const DEV = "b".repeat(40)
const SETTLED = "e".repeat(40)
const OTHER = "f".repeat(40)
const OWING = `${"c".repeat(40)} ${"d".repeat(40)}\nland lane a onto dev\n\nLanded-lane: a ${"c".repeat(40)}\nFull-check: owed (land.unchecked)\n`
const PUSH = "starci app push origin HEAD:refs/heads/dev"

interface Shape {
    readonly owed?: boolean
    /** Somebody else's commit reaches dev while this step runs. */
    readonly moves?: "ci" | "check" | "release"
    readonly ci?: boolean
    /** The step of the full check that is red. */
    readonly red?: string
    readonly thrown?: string
    readonly held?: string
    /** What the release's red step printed. */
    readonly releaseSaid?: string
    /** dev still owes its full check after the settlement. */
    readonly stillOwed?: boolean
    /** The commit the version's tag names once the full check settled. */
    readonly tagAt?: string
}

const world = (shape: Shape) => {
    let dev = DEV
    const log: string[] = []
    const records: ReleaseFailure[] = []
    const run = (stderr: string) => ({ exitCode: 1, timedOut: false, stdout: "", stderr })
    const deps: PrepareDeps = {
        git: (_cwd, args) => {
            const ok = (out: string) => Promise.resolve({ ok: true, out, err: "" })
            if (args[0] === "rev-parse" && args[1] === "origin/dev") return ok(dev)
            if (args[0] === "rev-parse" && args.includes("--verify")) return Promise.resolve({ ok: shape.tagAt !== undefined && dev !== DEV, out: dev === DEV ? "" : (shape.tagAt ?? ""), err: "" })
            if (args[0] === "show" && args[1]?.endsWith(":package.json") === true) return ok(JSON.stringify({ version: "0.0.44" }))
            if (args[0] === "log") return ok(shape.owed === true && (dev === DEV || shape.stillOwed === true) ? OWING : "")
            return ok("")
        },
        lock: (file) => !(shape.held !== undefined && file.includes(shape.held)),
        unlock: (file) => log.push(`unlock ${file.includes("_app-prepare-") ? "prepare" : "release"}`),
        record: (_file, failure) => records.push(failure),
        release: (_repo, sha) => {
            log.push(`release ${sha.slice(0, 4)}`)
            if (shape.moves === "release") dev = OTHER
            return Promise.resolve(shape.releaseSaid === undefined ? undefined : { step: "starci app check --release --execute", run: run(shape.releaseSaid) })
        },
        ci: () => {
            log.push("ci")
            if (shape.moves === "ci") dev = OTHER
            return Promise.resolve({ green: shape.ci ?? true, said: "said" })
        },
        look: () => Promise.resolve(["CI as it stands"]),
        settle: () => {
            log.push("full check")
            if (shape.moves === "check") dev = OTHER
            if (shape.thrown !== undefined) return Promise.reject(new Error(shape.thrown))
            if (shape.red !== undefined) return Promise.resolve({ step: shape.red, run: run("! [rejected] (non-fast-forward)") })
            if (shape.moves !== "check") dev = SETTLED
            return Promise.resolve({ tip: SETTLED })
        },
    }
    return { deps, log, records }
}

const prepare = (deps: PrepareDeps, execute = true) => prepareMain({ repo: "/apps/one", lanes: "/lanes", execute }, deps)
const moved = (from: string, to: string) => (error: { code?: string; message?: string; exitCode?: number }) =>
    error.code === "APP_RELEASE_AUTO_MOVED" && error.exitCode !== 0 && (error.message ?? "").includes(`from ${from.slice(0, 9)} to ${to.slice(0, 9)}: nothing was released`)

void test("a dev that moves while CI runs is refused as moved, whatever the CI answered, with no failure record", async () => {
    for (const shape of [{ moves: "ci" }, { moves: "ci", ci: false }, { moves: "ci", owed: true }] as const) {
        const { deps, log, records } = world(shape)
        await assert.rejects(prepare(deps), moved(DEV, OTHER))
        assert.equal(log.some((line) => line.startsWith("release") || line === "full check"), false)
        assert.deepEqual(records, [])
    }
})

void test("a dev that moves while the full check runs is refused as moved: a rejected push is no red release", async () => {
    const rejected = world({ owed: true, moves: "check", red: PUSH })
    await assert.rejects(prepare(rejected.deps), moved(DEV, OTHER))
    assert.deepEqual(rejected.records, [])
    // somebody's commit reached dev right after the settlement: the release is of the settled commit, so it says moved too
    const after = world({ owed: true, moves: "check" })
    await assert.rejects(prepare(after.deps), moved(SETTLED, OTHER))
    assert.equal(after.log.some((line) => line.startsWith("release")), false)
    assert.deepEqual(after.records, [])
})

void test("a push refused while dev stands where it stood is a red step, recorded", async () => {
    const { deps, records } = world({ owed: true, red: PUSH })
    await assert.rejects(prepare(deps), (error: { code?: string }) => error.code === "APP_RELEASE_AUTO_RED")
    assert.deepEqual(records.map((record) => record.step), [PUSH])
})

void test("a dev that moves while the release warms its cache is refused as moved, with no failure record", async () => {
    const { deps, records, log } = world({ moves: "release", releaseSaid: `RELEASE_CACHE_WARM: dev moved from ${DEV.slice(0, 10)} to ${OTHER.slice(0, 10)} while the cache warmed` })
    await assert.rejects(prepare(deps), moved(DEV, OTHER))
    assert.deepEqual(records, [])
    assert.deepEqual(log.slice(-2), ["unlock release", "unlock prepare"])
})

void test("a failure thrown inside the full check is recorded for the owner like a red step", async () => {
    const { deps, records, log } = world({ owed: true, thrown: "git worktree add: already exists" })
    await assert.rejects(prepare(deps), /already exists/u)
    assert.deepEqual(records.map((record) => [record.sha, record.tag, record.step, record.reason]), [[DEV, "v0.0.44", "the full check", "git worktree add: already exists"]])
    assert.equal(log.at(-1), "unlock prepare")
})

void test("a second prepare-main of one app, or a release that is running, is refused and nothing runs twice", async () => {
    const second = world({ owed: true, held: "_app-prepare-one.lock" })
    await assert.rejects(prepare(second.deps), (error: { code?: string }) => error.code === "APP_RELEASE_AUTO_BUSY")
    assert.deepEqual(second.log, [])
    const releasing = world({ held: "_app-release-one.lock" })
    await assert.rejects(prepare(releasing.deps), (error: { code?: string }) => error.code === "APP_RELEASE_AUTO_BUSY")
    assert.deepEqual(releasing.records, [])
})

void test("a full check still owed after the settlement is refused, never a success with nothing released", async () => {
    const { deps, log, records } = world({ owed: true, stillOwed: true })
    await assert.rejects(prepare(deps), (error: { code?: string; exitCode?: number }) => error.code === "APP_RELEASE_AUTO_OWED" && error.exitCode !== 0)
    assert.equal(log.some((line) => line.startsWith("release")), false)
    assert.deepEqual(records, [])
})

void test("a version found released after the settlement is a success only when its tag names the settled commit", async () => {
    const same = await prepare(world({ owed: true, tagAt: SETTLED }).deps)
    assert.equal(same.state, "released-already")
    assert.match(same.lines.join("\n"), /from the very commit prepared here \(e{9}\)/u)
    const other = world({ owed: true, tagAt: OTHER })
    await assert.rejects(prepare(other.deps), (error: { code?: string; message?: string }) => error.code === "APP_RELEASE_AUTO_TAKEN" && (error.message ?? "").includes(`from ${OTHER.slice(0, 9)}, not from ${SETTLED.slice(0, 9)}`))
    assert.equal(other.log.some((line) => line.startsWith("release")), false)
})

void test("dry says the debt, how the CI stands and the release it would make, and does nothing", async () => {
    const owing = world({ owed: true })
    const said = await prepare(owing.deps, false)
    assert.equal(said.state, "would-release")
    assert.match(said.lines[0] ?? "", /full check is owed for c{10} \(a\)/u)
    assert.equal(said.lines[1], "CI as it stands")
    assert.match(said.lines[2] ?? "", /would release v0\.0\.44 from dev b{9} and its settlement/u)
    assert.deepEqual(owing.log, [])
    const clear = await prepare(world({}).deps, false)
    assert.match(clear.lines[0] ?? "", /no full check is owed/u)
})
