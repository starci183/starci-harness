// The memory figure of a command: what it took before, what the app declares, what its family took, and how each is kept.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { parseDocument } from "yaml"
import { captureGitSync } from "../git.js"
import { withCore } from "../state/store.js"
import { asksDaemon, coldEstimate, coldJudgement, demandFor, familyOf, kindFigure, memoryBlock, nextDemand, programOf, recordDemand, recordPartial, syncBudgets } from "./figure.js"
import type { Demand, Wanted } from "./figure.js"
import { ownStore } from "./virtual-host-fixture.js"

const store = ownStore("starci-figure-")
test.after(store.remove)

const cold = { factor: 2, peers: 3, jobs: 20 }
const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}
const repository = (name: string): string => {
    const root = mkdtempSync(join(store.dir, `${name}-`))
    captureGitSync(["init", "-q"], root)
    return root
}
/** A folder with a stacks declaration and no repository of its own, as an app is. */
const appWith = (yaml: string): string => {
    const app = mkdtempSync(join(store.dir, "app-"))
    for (const folder of [".starcistacks", "be", "fe"]) mkdirSync(join(app, folder))
    writeFileSync(join(app, ".starcistacks", "application-stacks.yaml"), yaml)
    return app
}
const figureOf = (cwd: string, kind: string, label: string, fallback: number, more: Partial<Wanted> = {}): Demand => must(demandFor({ cwd, kind, label, fallback, ...more }, cold))
const learn = (demand: Demand, peakMb: number, heapMb = 8192): void => {
    withCore((db) => recordDemand(db, demand, { peakMb, success: true, oom: false, heapMb }, 1.2, 5))
}

void test("the next figure averages the last five peaks with one margin; a failure teaches nothing, running out of heap raises it", () => {
    const seen = { peakMb: 5000, success: true, oom: false, heapMb: 8192 }
    assert.deepEqual(nextDemand([], 8192, seen, 1.2, 5), { peaks: [5000], mb: 6000 })
    assert.deepEqual(nextDemand([9000, 4000, 5000, 5000, 6000], 9000, seen, 1.2, 5), { peaks: [4000, 5000, 5000, 6000, 5000], mb: 6000 })
    assert.equal(nextDemand([5000], 6000, { ...seen, peakMb: 7000 }, 1.2, 5)?.mb, 7200)
    assert.equal(nextDemand([], 8192, { ...seen, success: false }, 1.2, 5), undefined)
    assert.equal(nextDemand([], 8192, { ...seen, peakMb: null }, 1.2, 5), undefined)
    assert.deepEqual(nextDemand([100], 8192, { ...seen, success: false, oom: true }, 1.2, 5), { peaks: [], mb: 9831 })
})

void test("a new command is estimated from its measured family, and light neighbours never lower an unknown one", () => {
    const wanted = { tool: "build", scope: "packages/hfs", mode: "no-cache", pool: "", family: "aaaa" }
    const row = (job: string, family: string | null, ...peaks: number[]): Record<string, unknown> => ({ job, family, peaks: JSON.stringify(peaks), mb: Math.ceil(peaks.reduce((a, b) => a + b, 0) * 1.2 / peaks.length) })
    const at = (rows: Record<string, unknown>[], over: Partial<typeof wanted> = {}): number => coldEstimate(rows, { ...wanted, ...over }, 4096, cold)
    assert.equal(at([]), 4096)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 400, 500)]), 1080)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 20)]), 256)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "bbbb", 20)]), 4096, "a light check of the same kind and folder says nothing about another family")
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "bbbb", 9600)]), 11520, "the folder's build took more than the cap: a new command of the folder may too")
    const elsewhere = ["a", "b", "c"].map((name) => row(`build.packages/${name}.no-cache.0123456789ab`, "aaaa", 500))
    assert.equal(at(elsewhere.slice(0, 2)), 4096)
    assert.equal(at(elsewhere), 600, "its siblings speak for it, without a margin on the highest of them")
    assert.equal(at([...elsewhere, row("build.packages/d.no-cache.0123456789ab", "aaaa", 9000)]), 4096)
    assert.equal(at([row("build.packages/hfs.cache.0123456789ab", "aaaa", 100)]), 4096, "a warm run never lowers a cold one")
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 500)], { mode: "cache" }), 1200)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 500)], { pool: "w8" }), 4096)
    assert.equal(at([row("test.packages/hfs.no-cache.w8.0123456789ab", "aaaa", 500)], { tool: "test", pool: "w8" }), 1200)
    assert.equal(familyOf("npm run build @starci/hfs"), familyOf("npm run build packages/grammar"))
    assert.notEqual(familyOf("npm pack @starci/hfs"), familyOf("npm run build @starci/hfs"))
    assert.equal(familyOf("app check distribution terraform validate terraform/app"), "app check distribution terraform validate")
})

void test("the first type check of a package books what its sibling packages take, not what the root of the repository does", () => {
    // Every figure a type check of a package of nivoos has in this host's history (2026-12-24), and those of its root. Before, such a command booked 8,192.
    const packages = [474, 437, 449, 483, 810, 515, 612, 457, 695, 605, 596, 414, 461, 468, 478, 448, 666, 604, 599, 717, 475, 484, 556]
    const row = (scope: string, mb: number, partial = 0): Record<string, unknown> => ({ job: `tsc.${scope}.no-cache.0123456789ab`, family: "aaaa", peaks: partial === 1 ? "[]" : JSON.stringify([Math.floor(mb / 1.2)]), mb, partial })
    const rows = [...packages.map((mb, index) => row(`packages/p${String(index)}`, mb)), row("root", 7400), row("fe/apps/app", 5200)]
    const at = (scope: string, given = rows): number => coldEstimate(given, { tool: "tsc", scope, mode: "no-cache", pool: "", family: "aaaa" }, 8192, cold)
    assert.equal(at("packages/new"), 717)
    assert.equal(at("packages/new", [...rows, row("packages/stopped", 9000, 1)]), 717, "a stopped reading is no evidence")
    assert.equal(at("be"), 5200, "the top of the project has no siblings: all its folders speak, and one in twenty is above it")
    assert.equal(at("packages/p4"), 1620, "one measurement in the folder itself is nearer than any sibling, and has the margin")
})

void test("through the history, a command never measured takes its family's figure and says where it comes from", () => {
    const root = repository("family")
    const one = figureOf(root, "build", "npm run build packages/one", 4096)
    assert.deepEqual([one.estimateMb, one.source], [4096, "cap"])
    learn(one, 600, 4096)
    const again = figureOf(root, "build", "npm run build packages/one", 4096)
    assert.deepEqual([again.estimateMb, again.source], [720, "history"])
    const two = figureOf(root, "build", "npm run build packages/two", 4096)
    assert.deepEqual([two.estimateMb, two.source], [1440, "family"])
    assert.equal(figureOf(root, "build", "npm pack packages/two", 4096).source, "cap")
    assert.equal(demandFor({ cwd: dirname(store.dir), kind: "build", label: "x", fallback: 1 }, cold), undefined, "outside a project nothing is kept")
})

void test("the figure of a stopped smoke is a first estimate only: it never lowers a reading, never enters the average and is no family evidence", () => {
    const root = repository("partial")
    const demand = figureOf(root, "build", "npm run build packages/one", 4096)
    withCore((db) => {
        assert.equal(recordPartial(db, demand, 900), 900)
        assert.equal(recordPartial(db, demand, 600), 900, "a later stop never lowers it")
    })
    const again = figureOf(root, "build", "npm run build packages/one", 4096)
    assert.deepEqual([again.estimateMb, again.source], [900, "partial"])
    const sibling = figureOf(root, "build", "npm run build packages/two", 4096)
    assert.deepEqual([sibling.estimateMb, sibling.source], [4096, "cap"])
    const row = { job: "build.root.no-cache.0123456789ab", family: "aaaa", peaks: "[]", mb: 9000, partial: 1 }
    assert.deepEqual(coldJudgement([row], { tool: "build", scope: "root", mode: "no-cache", pool: "", family: "aaaa" }, 4096, cold), { mb: 9000, evidence: false }, "it may raise the folder's default, never stand as evidence")
    learn(again, 500, 4096)
    assert.equal(figureOf(root, "build", "npm run build packages/one", 4096).estimateMb, 600, "the first complete run replaces it")
})

void test("what a docker client asks its daemon for names it, and its own tree is never its figure", () => {
    assert.equal(programOf(["docker", "compose", "-p", "demo", "up", "-d", "--build"]), "docker-compose-up")
    assert.equal(programOf(["docker", "build", "."]), "docker-build")
    assert.equal(programOf(["docker", "buildx", "build", "."]), "docker-build")
    assert.equal(programOf(["docker", "compose", "build"]), "docker-build")
    assert.equal(programOf(["docker", "ps"]), "docker")
    assert.equal(programOf(["C:/tools/helm.exe", "lint"]), "helm")
    assert.equal(programOf(["C:/node/node.exe", "C:/app/node_modules/@starci/hfs/cache/command-worker.mjs", "terraform", "validate"]), "terraform", "the worker of @starci/hfs is not the program")
    assert.equal(programOf(["node", "job.mjs", "terraform"]), "node")
    assert.deepEqual(["docker-compose-up", "docker-build", "docker", "helm", undefined].map(asksDaemon), [true, true, true, false, false])
    const app = appWith("schema: starci/application-stacks\nheavyMemoryMiB:\n  docker-build: 6000\nstacks: {}\n")
    const build = figureOf(app, "appBuild", "image api", 4096, { program: "docker-build" })
    assert.deepEqual([build.estimateMb, build.source], [6000, "declared"])
    learn(build, 60)
    assert.equal(figureOf(app, "appBuild", "image api", 4096, { program: "docker-build" }).estimateMb, 6000, "a reading of the client counts for nothing")
    assert.equal(figureOf(app, "appBuild", "image api", 4096, { program: "docker-build", measuredOutside: true }).estimateMb, 72, "one read from the container does")
    assert.equal(figureOf(app, "uat", "demo compose up", 4096, { program: "docker-compose-up" }).source, "cap")
})

void test("a light tool books its own weight, whatever the app's build beside it took, until it is measured itself", () => {
    const root = repository("tools")
    learn(figureOf(root, "appBuild", "npm run build:be", 12_288), 9600)
    assert.equal(figureOf(root, "appBuild", "npm run build:fe", 12_288).estimateMb, 12_288)
    const lint = (chart: string): Demand => figureOf(root, "appBuild", `app check distribution helm lint ${chart}`, 1024, { program: "helm", own: true })
    assert.deepEqual([lint("charts/app").estimateMb, lint("charts/app").source], [1024, "cap"])
    learn(lint("charts/app"), 600)
    assert.equal(lint("charts/app").estimateMb, 720)
    assert.deepEqual([lint("charts/other").estimateMb, lint("charts/other").source], [1024, "family"])
})

void test("the same app shares a figure across runs and keeps apart other apps, folders, tools and worker counts", () => {
    const yaml = "schema: starci/application-stacks\n# keep the stack intact\nstacks: {}\n"
    const [app, other] = [appWith(yaml), appWith(yaml)]
    const get = (root = app, side = "be", kind = "eslint", workers?: number): Demand => figureOf(join(root, side), kind, "lint", 8192, { workers })
    const task = get()
    learn(task, 4067)
    assert.equal(get().estimateMb, 4881)
    for (const apart of [get(other), get(app, "fe"), get(app, "be", "tsc")]) assert.equal(apart.estimateMb, 8192)
    assert.notEqual(get(app, "be", "test", 2).key, get(app, "be", "test", 8).key)
    assert.equal(get(app, "fe").project, task.project)
    assert.notEqual(get(other).project, task.project)
    assert.doesNotMatch(task.project, /[\\/]/u)
    const lint = (label: string): Demand => figureOf(join(app, "fe"), "eslint", `app check lint ${label}`, 8192)
    assert.equal(lint("stylelint fe").key, "stylelint.fe.no-cache")
    learn(lint("stylelint fe"), 81)
    assert.equal(lint("stylelint fe").estimateMb, 98)
    assert.equal(lint("eslint fe chunk 1/7").estimateMb, 8192)
    assert.equal(lint("eslint fe chunk 7/7").key, "eslint.fe.no-cache")
    syncBudgets(app, 1.2)
    assert.equal(readFileSync(join(app, ".starcistacks", "application-stacks.yaml"), "utf8"), yaml, "nothing is published outside a lane")
})

void test("a warm measurement never seeds cold work, and the declared budgets round-trip without raw labels", () => {
    const yaml = "schema: starci/application-stacks\nheavyMemoryMiB:\n  eslint:\n    be:\n      cache: 3100\n"
    const app = appWith(yaml)
    const at = (mode: "cache" | "no-cache"): Demand => figureOf(join(app, "fe"), "eslint", "lint", 8192, { mode })
    assert.equal(at("no-cache").estimateMb, 8192)
    learn(at("cache"), 500)
    assert.equal(at("cache").estimateMb, 600)
    assert.equal(at("no-cache").estimateMb, 8192)
    const rows = [{ job: "eslint.fe.unknown", mb: 121 }, { job: "eslint.fe", mb: 123 }, { job: "eslint.fe.cache", mb: 600 }, { job: "eslint.fe.no-cache", mb: 9000 }, { job: "test.be.cache.w2.0123", mb: 4200 }]
    const block = must(memoryBlock(parseDocument(yaml), rows, 1.2).block)
    assert.deepEqual(parseDocument(block).toJS(), { heavyMemoryMiB: { eslint: { fe: { cache: 600, "no-cache": 9000 }, be: { cache: 3100 } }, test: { be: { cache: { "w2.0123": 4200 } } } } })
    assert.deepEqual(memoryBlock(parseDocument(block), rows, 1.2), { block: undefined, skipped: [] })
    writeFileSync(join(app, ".starcistacks", "application-stacks.yaml"), `schema: starci/application-stacks\n${block}`)
    assert.equal(at("no-cache").estimateMb, 9000)
})

void test("a command and its variants in one folder each keep their budget, whichever came first, and an entry without a place costs no other its own", () => {
    // Rows of miamia, 2026-12-24: the bare one is `app check` itself, the others are the same verb with arguments. No figure of the app was written because of them.
    const rows = [{ job: "check.root.no-cache", mb: 730 }, { job: "check.root.no-cache.29a13da5c43b", mb: 214 }, { job: "check.root.no-cache.3be66daa8f9e", mb: 164 }, { job: "check.root.no-cache.65d37237024b", mb: 239 }, { job: "eslint.be.no-cache", mb: 1571 }, { job: "eslint.fe.no-cache", mb: 1943 }]
    const head = "schema: starci/application-stacks\n"
    const { block, skipped } = memoryBlock(parseDocument(head), rows, 1.2)
    assert.deepEqual(skipped, [])
    const written = parseDocument(must(block)).toJS() as { readonly heavyMemoryMiB: Record<string, Record<string, Record<string, unknown>>> }
    assert.deepEqual(written.heavyMemoryMiB.check?.root?.["no-cache"], { plain: 730, "29a13da5c43b": 214, "3be66daa8f9e": 164, "65d37237024b": 239 })
    assert.deepEqual(parseDocument(must(memoryBlock(parseDocument(head), rows.toReversed(), 1.2).block)).toJS(), written, "in any order")
    assert.equal(memoryBlock(parseDocument(must(block)), rows, 1.2).block, undefined)
    const app = appWith(head + must(block))
    assert.deepEqual([figureOf(app, "check", "app check", 1024).estimateMb, figureOf(app, "check", "app check", 1024).source], [730, "declared"])
    const full = memoryBlock(parseDocument(`${head}heavyMemoryMiB:\n  check: 900\n`), rows, 1.2)
    assert.deepEqual(full.skipped, rows.map((row) => row.job).filter((job) => job.startsWith("check.")))
    assert.ok(parseDocument(must(full.block)).hasIn(["heavyMemoryMiB", "eslint", "be", "no-cache"]))
})

void test("a command nothing measured starts at what 95 of 100 measured jobs of its kind on this host stay under, in any project, never above the cap", () => {
    const kind = (jobs: readonly (readonly [string, number])[], over: Partial<{ tool: string; mode: string }> = {}): number | undefined =>
        kindFigure(jobs.map(([job, mb]) => ({ job, mb, partial: null })), { tool: "appBuild", mode: "no-cache", ...over }, 12_288, cold)
    const twenty = Array.from({ length: 20 }, (_, at): [string, number] => [`appBuild.packages/p${String(at)}.no-cache.0123456789ab`, 400 + at])
    assert.equal(kind(twenty.slice(1)), undefined, "too few to say")
    assert.equal(kind(twenty), 418)
    assert.equal(kind([...twenty.slice(1), ["appBuild.fe.no-cache.0123456789ab", 19_767]]), 419, "one giant does not set the figure of the rest")
    assert.equal(kind(twenty.map(([job]) => [job, 20_000])), 12_288)
    assert.equal(kind(twenty.map(([job]) => [job, 8])), 256)
    assert.equal(kind(twenty.map(([job, mb]) => [job.replace("no-cache", "cache"), mb])), undefined, "a warm run never lowers a cold one")
    assert.equal(kind(twenty, { tool: "tsc" }), undefined)
    const root = repository("kind")
    const { project } = figureOf(root, "install", "npm ci", 3072)
    withCore((db) => {
        for (let at = 0; at < 20; at += 1) db.prepare("INSERT INTO heavy_history (project, job, peaks, mb, heap, family) VALUES (?, ?, '[]', ?, 0, 'of another')").run(`${project}-other`, `install.packages/p${String(at)}.no-cache.0123456789ab`, 500)
    })
    const first = figureOf(root, "install", "npm ci", 3072)
    assert.deepEqual([first.estimateMb, first.source], [500, "kind"])
    assert.deepEqual([figureOf(root, "install", "helm x", 1024, { own: true }).source, figureOf(root, "test", "jest", 5120).source], ["cap", "cap"])
})

void test("a docker build nobody can read books what the app builds of this host take", () => {
    const root = repository("image")
    const image = (): Demand => figureOf(root, "appBuild", "docker build", 12_288, { program: "docker-build" })
    assert.deepEqual([image().estimateMb, image().source], [12_288, "cap"])
    // The twenty largest cold app builds of this host's history (2026-12-24).
    for (const [index, mb] of [9947, 8737, 7072, 6121, 5388, 5334, 3083, 3075, 2855, 2668, 2579, 2522, 1632, 1589, 1489, 1475, 1141, 1137, 1130, 1127].entries()) learn(figureOf(root, "appBuild", `npm run build:${String.fromCodePoint(97 + index)}`, 12_288), mb)
    const builds = withCore((db) => db.prepare("SELECT job, mb, partial FROM heavy_history WHERE job LIKE 'appBuild.%'").all())
    const known = must(kindFigure(builds, { tool: "appBuild", mode: "no-cache" }, 12_288, cold))
    assert.ok(known < 12_288)
    assert.deepEqual([image().estimateMb, image().source], [known, "kind"])
    assert.equal(figureOf(root, "appBuild", "docker compose up", 12_288, { program: "docker-compose-up" }).source, "cap", "what containers take is read from them")
})

void test("a figure that wobbles within the margin rewrites nothing, one that moved past it either way is written", () => {
    const yaml = "schema: starci/application-stacks\nheavyMemoryMiB:\n  eslint:\n    be:\n      cache: 1000\n"
    const after = (mb: number): string | undefined => memoryBlock(parseDocument(yaml), [{ job: "eslint.be.cache", mb }], 1.2).block
    for (const mb of [834, 999, 1000, 1001, 1200]) assert.equal(after(mb), undefined, String(mb))
    for (const mb of [833, 1201]) assert.deepEqual(parseDocument(must(after(mb))).toJS(), { heavyMemoryMiB: { eslint: { be: { cache: mb } } } }, String(mb))
})
