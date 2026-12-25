// The harness check cache (contexts/lane/cache/harness.yaml, shared/release/check-cache.ts): its keying, its reuse by the harness gate, its invalidation
// when a workspace dependency changes, its reuse by CI's plan from the trusted base only, and forged-record detection. Over a throwaway repository with
// real commits shaped like the harness, through the real plan (`release affected`), keys, record writer and gate loop; only the steps' commands are
// replaced by a runner that records what ran. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import { listPackages } from "../../shared/workspace.js"
import { affectedBy, climbsToRoot, outsideReads } from "../../shared/release/affected.js"
import type { Affected } from "../../shared/release/affected.js"
import { bookOf, CACHE_FORMAT, ciReuse, closureOf, FORGED, isCachedKind, keyParts, loadPrimitives, parseVerdict, readTreeFiles, recordFile, STEPS_VERSION, treeKeys, trustOf, VERDICT_SCHEMA, verdictOf, verifyTrust, writeRecords } from "../../shared/release/check-cache.js"
import type { Verdict, VerifyRun } from "../../shared/release/check-cache.js"
import { openGateCache, runHarnessGate } from "./check.js"
import type { GateStep, StepRunner } from "../../shared/release/check-steps.js"

interface Repo {
    readonly root: string
    readonly write: (files: Readonly<Record<string, string>>) => void
    readonly commit: (files?: Readonly<Record<string, string>>) => string
    readonly done: () => void
}

const manifest = (name: string, scripts: Readonly<Record<string, string>>, extra: object = {}): string => JSON.stringify({ name, version: "1.0.0", scripts, ...extra })

/** grammar; gallery, which installs grammar as a `file:` copy; heroicons, which reads neither; hfs, whose spec reads infra/ from the root; the CLI. */
const harnessLike = (): Repo => {
    const root = mkdtempSync(join(tmpdir(), "starci-check-cache-"))
    const git = (...args: string[]): string => {
        const result = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(result.exitCode, 0, result.stderr)
        return result.stdout.trim()
    }
    const write = (files: Readonly<Record<string, string>>): void => {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
        }
    }
    write({
        "hfs.json": '{ "kind": "runtime" }',
        "contexts/index/main.md": "# contexts\n",
        "infra/roles.yaml": "roles: {}\n",
        "packages/grammar/package.json": manifest("@starci/grammar", { build: "tsc", typecheck: "tsc --noEmit" }),
        "packages/grammar/src/tabs.ts": "export const tabs = 1\n",
        "packages/gallery/package.json": manifest("@starci/gallery", { build: "tsc", typecheck: "tsc --noEmit", test: "node --test" }, { devDependencies: { "@starci/grammar": "file:../grammar" } }),
        "packages/gallery/src/board.ts": "export const board = 1\n",
        "packages/heroicons/package.json": manifest("@starci/heroicons", { build: "tsc", test: "node --test" }),
        "packages/heroicons/src/index.ts": "export const icon = 1\n",
        "packages/hfs/package.json": manifest("@starci/hfs", { test: "node --test" }),
        "packages/hfs/src/recipients.spec.mts": "const owner = new URL('../../../infra/roles.yaml', import.meta.url)\n",
        "cli/package.json": manifest("starci-harness", { build: "tsc", typecheck: "tsc --noEmit", test: "node --test" }),
        "cli/src/main.ts": "export {}\n",
    })
    git("init", "-q")
    git("add", ".")
    git("commit", "-q", "-m", "base")
    return {
        root,
        write,
        commit: (files = {}) => {
            write(files)
            git("add", "--all", ".")
            git("commit", "-q", "--allow-empty", "-m", "change")
            return git("rev-parse", "HEAD")
        },
        done: () => {
            rmSync(root, { recursive: true, force: true })
        },
    }
}

/** The full plan of the repository (every node), as the full gate and the keys see it. */
const fullPlan = (repo: Repo): Promise<Affected> => affectedBy(repo.root, undefined, undefined)

const scriptsIn = (repo: Repo) => {
    const all = listPackages(repo.root)
    return (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
}

/** A runner that runs nothing and answers green, except the steps `red` names (`<kind> <dir>`); it keeps what it was asked to run. */
const fakeRunner = (red: readonly string[] = []): { readonly run: StepRunner; readonly ran: string[] } => {
    const ran: string[] = []
    return {
        ran,
        run: (_root: string, step: GateStep) => {
            ran.push(`${step.kind} ${step.dir}`)
            return Promise.resolve({ ok: !red.includes(`${step.kind} ${step.dir}`), output: "" })
        },
    }
}

/** One FAST-level gate over the full plan with the cache, the way `starci check` runs it: open, run, record. */
const gateOnce = async (repo: Repo, options: { readonly fresh?: boolean; readonly red?: readonly string[] } = {}) => {
    const plan = await fullPlan(repo)
    const cache = await openGateCache(repo.root, plan, "dev", options.fresh === true, plan.head)
    const runner = fakeRunner(options.red)
    const gate = await runHarnessGate(repo.root, plan, "dev", scriptsIn(repo), [], runner.run, () => undefined, cache.reusable)
    const written = await cache.record(gate)
    return { gate, ran: runner.ran, written, forged: cache.forged }
}

void test("outside reads: a package's spec that climbs to the root names that top-level tree, and nothing it does not climb to", () => {
    const tops = ["contexts", "infra", "packages", "cli", "README.md"]
    assert.deepEqual(outsideReads("packages/hfs", ["const owner = new URL('../../../infra/roles.yaml', import.meta.url)"], tops), ["infra"])
    assert.deepEqual(outsideReads("packages/grammar", ['readFileSync(join(here, "..", "..", "..", "contexts", "ui"))'], tops), ["contexts"])
    assert.deepEqual(outsideReads("packages/gallery", ['import "../grammar/dist/index.js"', "const infra = 1"], tops), [])
    assert.deepEqual(outsideReads("packages/hfs", ['import type { Affected } from "../../cli/src/command/release/affected.js"'], tops), ["cli"])
})

void test("a node whose files climb to the repository root from below its folder is a root reader; one that reaches a sibling or its own root is not", () => {
    assert.equal(climbsToRoot("packages/hfs", ["const repoRoot = path.resolve(here, '..', '..', '..')"]), true)
    assert.equal(climbsToRoot("packages/grammar", ['new URL("../../../contexts/ui/use/diagram", import.meta.url)']), true)
    assert.equal(climbsToRoot("packages/stylelint-canon", ['path.resolve(here, "..", "..", "eslint-canon-fe")']), false)
    assert.equal(climbsToRoot("packages/test-world", ['join(__dirname, "..", "..", "tsconfig.json")']), false)
    assert.equal(climbsToRoot("cli", ['join(here, "..", "..", "contexts")']), true)
})

void test("keying: a key is stable, portable between an uncommitted edit and its commit, and moves only for the node whose tree changed", async () => {
    const repo = harnessLike()
    try {
        const plan = await fullPlan(repo)
        const before = await treeKeys(repo.root, plan.graph)
        const again = await treeKeys(repo.root, plan.graph)
        for (const node of plan.graph) assert.equal(again.key(node.dir, "test"), before.key(node.dir, "test"), `${node.dir} keys alike twice`)
        assert.notEqual(before.key("packages/heroicons", "test"), before.key("packages/heroicons", "build"), "each step has its own key")
        repo.write({ "packages/heroicons/src/index.ts": "export const icon = 2\n" })
        const dirty = await treeKeys(repo.root, plan.graph)
        assert.notEqual(dirty.key("packages/heroicons", "test"), before.key("packages/heroicons", "test"), "an uncommitted edit moves its node's key")
        assert.equal(dirty.key("packages/grammar", "test"), before.key("packages/grammar", "test"), "a node that does not read heroicons keeps its key")
        repo.commit()
        const committed = await treeKeys(repo.root, plan.graph)
        assert.equal(committed.key("packages/heroicons", "test"), dirty.key("packages/heroicons", "test"), "the commit of the edit keys as the edit did")
        repo.write({ "packages/heroicons/node_modules/x/index.js": "x\n", "packages/heroicons/dist/index.js": "built\n", ".cache/check/test/packages-heroicons.jsonl": "" })
        const noise = await treeKeys(repo.root, plan.graph)
        assert.equal(noise.key("packages/heroicons", "test"), committed.key("packages/heroicons", "test"), "node_modules, dist and .cache never join a key")
    } finally {
        repo.done()
    }
})

void test("keying: a root tree a package's spec reads joins its key, so an edit there reruns it", async () => {
    const repo = harnessLike()
    try {
        const plan = await fullPlan(repo)
        const hfs = plan.graph.find((node) => node.dir === "packages/hfs")
        assert.ok(hfs?.reads.includes("infra") === true && hfs.reads.includes("contexts"), "a spec that climbs to the root may read any tree there: every top-level tree joins its key")
        assert.deepEqual(hfs.needs, ["cli", "packages/gallery", "packages/grammar", "packages/heroicons"], "and every node")
        const before = await treeKeys(repo.root, plan.graph)
        repo.commit({ "infra/roles.yaml": "roles: {a: 1}\n" })
        const after = await treeKeys(repo.root, plan.graph)
        assert.notEqual(after.key("packages/hfs", "test"), before.key("packages/hfs", "test"))
        assert.equal(after.key("packages/heroicons", "test"), before.key("packages/heroicons", "test"))
    } finally {
        repo.done()
    }
})

void test("reuse: the second gate over an unchanged tree reuses every cached step and installs and builds nothing", async () => {
    const repo = harnessLike()
    try {
        const first = await gateOnce(repo)
        assert.ok(first.ran.includes("test packages/gallery") && first.ran.includes("build packages/grammar"), "a cold cache runs every step")
        assert.ok(first.written.files.includes(recordFile("test", "packages/gallery")), "a green step writes its record")
        const line = readFileSync(join(repo.root, recordFile("test", "packages/gallery")), "utf8")
        assert.match(line, /^\{"data":\{"parts":\{.*\},"verdict":"green"\},"findings":\[\],"hash":"[0-9a-f]{64}","path":"packages\/gallery","step":"test"\}\n$/u, "the record is hfs's canonical line, one per file")
        repo.commit()
        const second = await gateOnce(repo)
        assert.deepEqual(second.ran, [], "nothing runs: every cached step has a green record under its key")
        assert.ok(second.gate.steps.every((step) => step.ok === "reused"))
        assert.deepEqual(second.written.files, [], "a reused step rewrites nothing")
    } finally {
        repo.done()
    }
})

void test("invalidation: a change in a workspace dependency reruns its dependents, which rebuild it first; an unrelated package stays reused", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        repo.commit({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
        const plan = await fullPlan(repo)
        assert.deepEqual(closureOf("packages/gallery", plan.graph), ["packages/gallery", "packages/grammar"])
        const next = await gateOnce(repo)
        assert.ok(next.ran.includes("typecheck packages/grammar"), "the changed package reruns")
        assert.ok(next.ran.includes("test packages/gallery") && next.ran.includes("typecheck packages/gallery"), "its dependent's key moved with it, so it reruns")
        assert.ok(next.ran.indexOf("build packages/grammar") < next.ran.indexOf("test packages/gallery"), "the dependency is built before the dependent runs")
        assert.ok(!next.ran.some((step) => step.endsWith("packages/heroicons")), "heroicons reads neither: reused, not even installed")
    } finally {
        repo.done()
    }
})

void test("a red step writes no record and reruns next time; the green steps beside it keep theirs", async () => {
    const repo = harnessLike()
    try {
        const first = await gateOnce(repo, { red: ["test packages/heroicons"] })
        assert.ok(!first.written.files.includes(recordFile("test", "packages/heroicons")))
        assert.ok(first.written.files.includes(recordFile("build", "packages/heroicons")))
        const second = await gateOnce(repo)
        assert.deepEqual(second.ran, ["install packages/heroicons", "build packages/heroicons", "test packages/heroicons"], "only the red step reruns, after the preparation it needs")
    } finally {
        repo.done()
    }
})

void test("forged: an edited record is HARNESS_CHECK_CACHE_FORGED and never reused; a green record a fresh run contradicts is FORGED and removed", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const file = join(repo.root, recordFile("test", "packages/heroicons"))
        const p = await loadPrimitives()
        const green = readFileSync(file, "utf8")
        writeFileSync(file, green.replace('"verdict":"green"', '"verdict":"red"'))
        assert.equal(bookOf(readTreeFiles(repo.root), p).forged[0]?.code, FORGED, "a verdict edited by hand")
        writeFileSync(file, green.replace(/"source":"[0-9a-f]{8}/u, '"source":"00000000'))
        const edited = await gateOnce(repo)
        assert.ok(edited.forged.some((finding) => finding.code === FORGED && finding.message.includes("hash its own parts do not make")), "parts that no longer make the hash")
        assert.ok(edited.ran.includes("test packages/heroicons"), "a forged record is never reused")
        writeFileSync(join(repo.root, recordFile("test", "packages/grammar")), "not a record\n")
        assert.ok(bookOf(readTreeFiles(repo.root), p).forged.some((finding) => finding.message.includes("are not records")), "a line that is no record")
        rmSync(join(repo.root, recordFile("test", "packages/grammar")))
        const lied = await gateOnce(repo, { fresh: true, red: ["test packages/gallery"] })
        assert.ok(lied.written.contradicted.some((finding) => finding.code === FORGED && finding.path === "packages/gallery"), "a committed green record whose step now runs red")
        assert.ok(!existsSync(join(repo.root, recordFile("test", "packages/gallery"))), "the contradicted record is removed")
    } finally {
        repo.done()
    }
})

void test("CI reuses only the records of the trusted base, never the commit's own, and fails the plan on a forged one", async () => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        const base = repo.commit()
        repo.commit({ "packages/heroicons/src/index.ts": "export const icon = 3\n" })
        await gateOnce(repo)
        repo.commit()
        const plan = await fullPlan(repo)
        const reuse = await ciReuse(repo.root, base, plan.graph, ["packages/gallery", "packages/heroicons"], scriptsIn(repo))
        assert.deepEqual(reuse.reused, ["packages/gallery"], "heroicons' new record is the commit's own claim: CI runs it")
        assert.deepEqual(reuse.forged, [])
        const file = join(repo.root, recordFile("test", "packages/heroicons"))
        writeFileSync(file, readFileSync(file, "utf8").replace('"findings":[]', '"findings":[1]'))
        const forged = await ciReuse(repo.root, base, plan.graph, ["packages/heroicons"], scriptsIn(repo))
        assert.equal(forged.forged[0]?.code, FORGED)
    } finally {
        repo.done()
    }
})

void test("the full gate trusts the records while the newest finished verify run of main or of the sha is green, or none ran", () => {
    const run = (over: Partial<VerifyRun>): VerifyRun => ({ databaseId: 1, status: "completed", conclusion: "success", headSha: "a", headBranch: "main", url: "u", createdAt: "2026-11-26T00:00:00Z", ...over })
    assert.equal(verifyTrust([], "h").trusted, true)
    assert.equal(verifyTrust(undefined, "h").trusted, false, "an unreadable list proves nothing")
    assert.equal(verifyTrust([run({ conclusion: "failure" })], "h").trusted, false)
    assert.equal(verifyTrust([run({ conclusion: "failure" }), run({ createdAt: "2026-11-27T00:00:00Z", headBranch: "dev", headSha: "h" })], "h").trusted, true, "a newer green run for the gated sha clears a red main")
    assert.equal(verifyTrust([run({ conclusion: "cancelled", createdAt: "2026-11-27T00:00:00Z" }), run({ conclusion: "failure" })], "h").trusted, false, "a cancelled run is no verdict")
    assert.equal(verifyTrust([run({ headBranch: "lane/x", headSha: "z", conclusion: "failure" })], "h").trusted, true, "a run of another branch and sha does not speak for the release")
})

/** A red verify run of main on the sha `head`, and the full gate's reuse under it: the cached steps the gate reused and the ones it ran, by `<kind> <dir>`. */
const fullGateUnder = async (repo: Repo, verdict: (run: VerifyRun) => Promise<string | undefined>, runs?: VerifyRun[]) => {
    const plan = await fullPlan(repo)
    const red: VerifyRun = { databaseId: 7, status: "completed", conclusion: "failure", headSha: "nightly", headBranch: "main", url: "https://runs/7", createdAt: "2026-12-13T00:00:00Z" }
    const cache = await openGateCache(repo.root, plan, "full", false, plan.head, () => Promise.resolve(runs ?? [red]), verdict)
    const runner = fakeRunner()
    const gate = await runHarnessGate(repo.root, plan, "full", scriptsIn(repo), [], runner.run, () => undefined, cache.reusable)
    const cached = gate.steps.filter((step) => isCachedKind(step.kind))
    const label = (step: { readonly kind: string; readonly dir: string }): string => `${step.kind} ${step.dir}`
    return { line: cache.line, reused: cached.filter((step) => step.ok === "reused").map(label).toSorted((left, right) => left.localeCompare(right)), ranFor: (kind: string, dir: string) => cached.some((step) => step.kind === kind && step.dir === dir && step.ok === true) }
}

/** The verdict file of a nightly whose run is for sha `nightly`. */
const verdictFile = (over: Partial<Verdict> = {}): string => JSON.stringify({ schema: VERDICT_SCHEMA, head: "nightly", forged: 0, unverified: [], ...over })

/** A repository whose every cached step has a green record at the current tree, as a gate on a lane leaves it. */
const warmRepo = async (): Promise<Repo> => {
    const repo = harnessLike()
    await gateOnce(repo)
    return repo
}

void test("trust per step: a red verify caused by one failed test trusts every other record, and the failed step runs", async () => {
    const repo = await warmRepo()
    try {
        const all = (await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [] })), [])).reused
        assert.ok(all.includes("test packages/heroicons") && all.includes("typecheck cli"), `a green or absent verify reuses everything (${all.join(", ")})`)
        const under = await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [{ dir: "packages/heroicons", step: "test" }] })))
        for (const step of all) {
            // The build of the folder a running step needs is preparation and runs, though its own record holds.
            if (step === "build packages/heroicons") continue
            assert.equal(under.reused.includes(step), step !== "test packages/heroicons", `${step}: ${step === "test packages/heroicons" ? "runs" : "is reused"}`)
        }
        assert.ok(under.ranFor("test", "packages/heroicons"), "the failed step ran")
        assert.match(under.line, /red/)
        assert.match(under.line, /packages\/heroicons test/)
    } finally {
        repo.done()
    }
})

void test("trust per step: a failed build names the steps skipped behind it, so the steps that depend on it run and the others are reused", async () => {
    const repo = await warmRepo()
    try {
        // The verdict a real fresh gate writes when grammar's build is red: gallery installs grammar, so its steps are skipped behind it.
        repo.commit({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
        const fresh = await gateOnce(repo, { fresh: true, red: ["build packages/grammar"] })
        const verdict = verdictOf(fresh.gate.steps, fresh.forged.length, "nightly")
        const named = verdict.unverified.map((ref) => `${ref.step} ${ref.dir}`)
        assert.ok(named.includes("build packages/grammar") && named.includes("test packages/gallery"), `the failed build and the steps skipped behind it are named: ${named.join(", ")}`)
        assert.ok(!named.some((step) => step.endsWith("packages/heroicons")), "a package that does not need grammar is verified")
        const under = await fullGateUnder(repo, () => Promise.resolve(JSON.stringify(verdict)))
        for (const step of named) assert.ok(!under.reused.includes(step.replace("types", "typecheck")), `${step} is not reused`)
        // every build runs in a full gate: `check esm-dist` loads each package from its built dist whatever the cache proves (command/check/check.ts)
        assert.ok(under.reused.includes("test packages/heroicons") && under.reused.includes("declarations packages/heroicons"), "the packages the red build does not touch are reused")
    } finally {
        repo.done()
    }
})

void test("trust per step: a red verify that found a forged record, or whose verdict is missing, unreadable, foreign or explains nothing, trusts nothing", async () => {
    const repo = await warmRepo()
    try {
        const named = { unverified: [{ dir: "packages/heroicons", step: "test" }] }
        const cases: readonly (readonly [string, (run: VerifyRun) => Promise<string | undefined>])[] = [
            ["a forged record", () => Promise.resolve(verdictFile({ ...named, forged: 1 }))],
            ["no verdict uploaded", () => Promise.resolve(undefined)],
            ["a verdict that cannot be fetched", () => Promise.reject(new Error("gh"))],
            ["a verdict that is not JSON", () => Promise.resolve("not json")],
            ["another schema", () => Promise.resolve(JSON.stringify({ schema: "other", head: "nightly", forged: 0, ...named }))],
            ["another sha", () => Promise.resolve(verdictFile({ ...named, head: "other" }))],
            ["a malformed step", () => Promise.resolve(verdictFile({ unverified: [{ dir: 1, step: "test" }] as never }))],
            ["a red run no step explains, from a verdict that does not count what it reused", () => Promise.resolve(verdictFile())],
            ["a red run no step explains that reused steps instead of running them", () => Promise.resolve(verdictFile({ reused: 3 }))],
        ]
        for (const [name, verdict] of cases) assert.deepEqual((await fullGateUnder(repo, verdict)).reused, [], `${name}: nothing is reused`)
        const unreadable = await trustOf(undefined, "h", () => Promise.resolve(verdictFile(named)))
        assert.equal(unreadable.trusted, false, "an unreadable run list trusts nothing, with or without a verdict")
        assert.equal(unreadable.distrusted("packages/heroicons", "build"), true)
    } finally {
        repo.done()
    }
})

void test("trust per step: a red verify whose every cached step ran green (red for a light gate, nothing forged) trusts every record", async () => {
    const repo = await warmRepo()
    try {
        // The verdict a real fresh gate writes when every cached step is green: no step to blame and none reused.
        const fresh = await gateOnce(repo, { fresh: true })
        const verdict = verdictOf(fresh.gate.steps, fresh.forged.length, "nightly")
        assert.deepEqual(verdict.unverified, [])
        assert.equal(verdict.reused, 0, "a fresh gate reuses nothing")
        const all = (await fullGateUnder(repo, () => Promise.resolve(verdictFile({ unverified: [] })), [])).reused
        const under = await fullGateUnder(repo, () => Promise.resolve(JSON.stringify(verdict)))
        assert.deepEqual(under.reused, all, "every record a green verify would reuse is reused")
        assert.match(under.line, /every cached step ran green/)
        assert.equal(parseVerdict(JSON.stringify(verdict), "nightly")?.reused, 0, "the count is read back")
        assert.equal(parseVerdict(verdictFile({ reused: -1 }), "nightly")?.reused, undefined, "a count that is no count is absent")
    } finally {
        repo.done()
    }
})

void test("trust per step: a green verify reuses every record, and a verdict is only read for a red run", async () => {
    const repo = await warmRepo()
    try {
        let read = 0
        const green: VerifyRun = { databaseId: 8, status: "completed", conclusion: "success", headSha: "nightly", headBranch: "main", url: "u", createdAt: "2026-12-13T00:00:00Z" }
        const under = await fullGateUnder(repo, () => {
            read += 1
            return Promise.resolve(undefined)
        }, [green])
        assert.equal(read, 0, "no verdict is read for a green run")
        assert.ok(under.reused.length > 0 && under.reused.includes("test packages/heroicons"))
    } finally {
        repo.done()
    }
})

void test("the verdict a fresh gate writes names the cached steps that ran red or were skipped behind a red build, counts the forged records, and reads back", () => {
    const steps = [
        { kind: "install", dir: "packages/a", ok: false as const },
        { kind: "build", dir: "packages/a", ok: false as const },
        { kind: "typecheck", dir: "packages/a", ok: "skipped" as const },
        { kind: "test", dir: "packages/b", ok: false as const },
        { kind: "test", dir: "packages/c", ok: true as const },
        { kind: "check", dir: "cli", ok: false as const },
        { kind: "test", dir: "packages/d", ok: "reused" as const },
    ]
    const verdict = verdictOf(steps, 2, "sha")
    assert.deepEqual(verdict, { schema: VERDICT_SCHEMA, head: "sha", forged: 2, unverified: [{ dir: "packages/a", step: "build" }, { dir: "packages/a", step: "types" }, { dir: "packages/b", step: "test" }], reused: 1 })
    assert.deepEqual(parseVerdict(JSON.stringify(verdict), "sha"), verdict)
    assert.equal(parseVerdict(JSON.stringify(verdict), "other"), undefined)
})

void test("writing records prunes the files of a node that is gone, of a step no longer cached, and of another format or steps version; it keeps the current ones", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-check-prune-"))
    try {
        const p = await loadPrimitives()
        const parts = keyParts("packages/a", [{ dir: "packages/a", needs: [], reads: [] }], new Map([["packages/a", "t"]]), "node24 npm11", p.combineHashes)
        const put = (step: string, dir: string, mine: typeof parts): void => {
            const file = join(root, recordFile(step, dir))
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, p.serializeRecords([{ path: dir, step, hash: "h", findings: [], data: { parts: mine, verdict: "green" } }]))
        }
        put("test", "packages/a", parts)
        put("test", "packages/deleted", parts)
        put("lint", "packages/a", { ...parts, steps: `${STEPS_VERSION}-old` })
        put("types", "packages/a", { ...parts, format: `${CACHE_FORMAT}-old` })
        put("retired", "packages/a", parts)
        const unparsable = join(root, recordFile("build", "packages/a"))
        mkdirSync(dirname(unparsable), { recursive: true })
        writeFileSync(unparsable, "not a record\n")
        const touched = await writeRecords(root, [], [], [{ dir: "packages/a" }])
        const byName = (a: string, b: string) => a.localeCompare(b)
        assert.deepEqual(touched.toSorted(byName), [recordFile("lint", "packages/a"), recordFile("retired", "packages/a"), recordFile("test", "packages/deleted"), recordFile("types", "packages/a")].toSorted(byName))
        assert.equal(existsSync(join(root, recordFile("test", "packages/a"))), true, "the current record of a live node stays")
        assert.equal(existsSync(unparsable), true, "a file that does not parse is left for the forged-record check")
        assert.deepEqual(await writeRecords(root, [], [], [{ dir: "packages/a" }]), [], "a second write prunes nothing more")
        assert.deepEqual(await writeRecords(root, [], []), [], "without a graph nothing is pruned")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
