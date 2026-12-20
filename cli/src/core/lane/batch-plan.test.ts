// Batch landing's pure decisions (core/lane/batch-plan.ts): which lanes a batch takes, the halving search that isolates the failing lanes of a red batch
// (with a fake gate runner), and the one version step a batch gives each package it changes. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import test from "node:test"
import { devSyncSchema, laneBatchOf } from "../../harness/machines.js"
import { commonPrefix, foldChangelog, isolate, nextBatchName, oneStep, planBumps, selectLanes } from "./batch-plan.js"
import type { GroupGate, LaneCandidate } from "./batch-plan.js"

const candidate = (lane: string, given: Partial<LaneCandidate> = {}): LaneCandidate => ({ lane, branch: `lane/${lane}`, path: `/lanes/${lane}`, head: `${lane}-head`, pushed: `${lane}-head`, clean: true, landed: false, committedAt: 100, ...given })

void test("selecting lanes: only lanes that passed their own gate (pushed at HEAD, clean, not landed), oldest first, at most maxLanes, each other lane with its reason", () => {
    const { chosen, skipped } = selectLanes(
        [
            candidate("young", { committedAt: 300 }),
            candidate("old", { committedAt: 100 }),
            candidate("mid", { committedAt: 200 }),
            candidate("ahead", { pushed: "older" }),
            candidate("unpushed", { pushed: undefined }),
            candidate("dirty", { clean: false }),
            candidate("done", { landed: true }),
        ],
        { max: 2 },
    )
    assert.deepEqual(chosen.map((lane) => lane.lane), ["old", "mid"])
    const reasons = new Map(skipped.map((skip) => [skip.lane, skip.reason]))
    assert.match(reasons.get("young") ?? "", /over maxLanes \(2\)/u)
    assert.match(reasons.get("ahead") ?? "", /have not passed lane gate --push/u)
    assert.match(reasons.get("unpushed") ?? "", /origin has no lane\/unpushed/u)
    assert.match(reasons.get("dirty") ?? "", /not committed/u)
    assert.match(reasons.get("done") ?? "", /already landed/u)
})

void test("selecting lanes with --ungated: a committed, clean, unlanded lane is taken pushed or not; a dirty or landed lane never; --lanes and maxLanes still apply; without it the skip reasons name --ungated", () => {
    const lanes = [
        candidate("gated", { committedAt: 100 }),
        candidate("ahead", { pushed: "older", committedAt: 200 }),
        candidate("unpushed", { pushed: undefined, committedAt: 300 }),
        candidate("late", { pushed: undefined, committedAt: 400 }),
        candidate("dirty", { pushed: undefined, clean: false }),
        candidate("done", { pushed: undefined, landed: true }),
    ]
    const ungated = selectLanes(lanes, { max: 3, ungated: true })
    assert.deepEqual(ungated.chosen.map((lane) => lane.lane), ["gated", "ahead", "unpushed"])
    const reasons = new Map(ungated.skipped.map((skip) => [skip.lane, skip.reason]))
    assert.match(reasons.get("late") ?? "", /over maxLanes \(3\)/u)
    assert.match(reasons.get("dirty") ?? "", /not committed/u)
    assert.match(reasons.get("done") ?? "", /already landed/u)
    assert.deepEqual(selectLanes(lanes, { only: ["unpushed", "dirty"], max: 10, ungated: true }).chosen.map((lane) => lane.lane), ["unpushed"])
    const gatedOnly = selectLanes(lanes, { max: 10 })
    assert.deepEqual(gatedOnly.chosen.map((lane) => lane.lane), ["gated"])
    const without = new Map(gatedOnly.skipped.map((skip) => [skip.lane, skip.reason]))
    for (const lane of ["ahead", "unpushed", "late"]) assert.match(without.get(lane) ?? "", /lane batch --ungated takes it/u)
    for (const lane of ["dirty", "done"]) assert.doesNotMatch(without.get(lane) ?? "", /--ungated/u)
})

void test("selecting lanes: --lanes narrows the batch to the named lanes and names a lane that has no worktree", () => {
    const { chosen, skipped } = selectLanes([candidate("a"), candidate("b"), candidate("c")], { only: ["c", "a", "ghost"], max: 10 })
    assert.deepEqual(chosen.map((lane) => lane.lane), ["a", "c"])
    assert.deepEqual(skipped, [{ lane: "ghost", reason: "no lane worktree of that name in the lanes folder" }])
})

void test("off by default: a devSync without laneBatch, or with an empty one, is off with maxLanes 10 and maxParallelGates 2, and parsing adds no key", () => {
    const bare = devSyncSchema.parse({})
    assert.equal("laneBatch" in bare, false, "a settings file without the key is parsed, printed and rewritten exactly as before")
    assert.deepEqual(laneBatchOf(bare), { enabled: false, maxLanes: 10, maxParallelGates: 2 })
    assert.deepEqual(laneBatchOf(devSyncSchema.parse({ laneBatch: {} })), { enabled: false, maxLanes: 10, maxParallelGates: 2 })
    assert.deepEqual(laneBatchOf(devSyncSchema.parse({ laneBatch: { enabled: true, maxLanes: 4, maxParallelGates: 1 } })), { enabled: true, maxLanes: 4, maxParallelGates: 1 })
    assert.equal(devSyncSchema.safeParse({ laneBatch: { maxParallelGates: 0 } }).success, false)
})

/** A fake gate: red when the group holds a bad lane, recording every group it gated and the most gates that ran at once. */
const fakeGate = (bad: ReadonlySet<string>, delayMs = 5): { readonly gate: (lanes: readonly string[], path: string) => Promise<GroupGate>; readonly calls: string[]; readonly peak: () => number } => {
    const calls: string[] = []
    let running = 0
    let peak = 0
    return {
        calls,
        peak: () => peak,
        gate: async (lanes, path) => {
            calls.push(`${path === "" ? "all" : path}:${lanes.join("")}`)
            running += 1
            peak = Math.max(peak, running)
            await new Promise((settle) => setTimeout(settle, delayMs))
            running -= 1
            const red = lanes.filter((lane) => bad.has(lane))
            return red.length === 0 ? { verdict: "green", detail: "green" } : { verdict: "red", detail: `red: ${red.join(",")}` }
        },
    }
}

void test("halving: a green batch is gated once and lands whole", async () => {
    const fake = fakeGate(new Set())
    const found = await isolate(["a", "b", "c"], fake.gate, 2)
    assert.deepEqual(fake.calls, ["all:abc"])
    assert.deepEqual(found.green, [{ lanes: ["a", "b", "c"], path: "" }])
    assert.deepEqual(found.red, [])
})

void test("halving: a red batch is split in halves until the failing lanes are isolated; the rest land in green groups, and no more than maxParallelGates gates run at once", async () => {
    const fake = fakeGate(new Set(["c", "f"]))
    const lanes = ["a", "b", "c", "d", "e", "f", "g", "h"]
    const found = await isolate(lanes, fake.gate, 2)
    assert.deepEqual(found.red.map((red) => red.lane).toSorted((left, right) => left.localeCompare(right)), ["c", "f"])
    assert.deepEqual(found.green.flatMap((group) => group.lanes).toSorted((left, right) => left.localeCompare(right)), ["a", "b", "d", "e", "g", "h"])
    assert.deepEqual(found.held, [])
    assert.ok(fake.peak() <= 2, `at most 2 gates at once (saw ${String(fake.peak())})`)
    for (const group of found.green) assert.ok(fake.calls.includes(`${group.path}:${group.lanes.join("")}`), `every landing group passed its own gate (${group.path})`)
    const serial = fakeGate(new Set(["c"]))
    await isolate(lanes, serial.gate, 1)
    assert.equal(serial.peak(), 1)
})

void test("halving: one bad lane among three is isolated with the two good lanes green together", async () => {
    const fake = fakeGate(new Set(["c"]))
    const found = await isolate(["a", "b", "c"], fake.gate, 2)
    assert.deepEqual(found.green, [{ lanes: ["a", "b"], path: "-1" }])
    assert.deepEqual(found.red.map((red) => red.lane), ["c"])
})

void test("halving: a batch red only together (each half green alone) lands the first half and holds the second; a gate with no verdict blames no lane", async () => {
    const together = (lanes: readonly string[]): Promise<GroupGate> => Promise.resolve(lanes.includes("a") && lanes.includes("d") ? { verdict: "red", detail: "red: types" } : { verdict: "green", detail: "green" })
    const found = await isolate(["a", "b", "c", "d"], together, 2)
    assert.deepEqual(found.green.flatMap((group) => group.lanes), ["a", "b"])
    assert.deepEqual(found.held.flatMap((group) => group.lanes), ["c", "d"])
    assert.deepEqual(found.red, [])
    const oom = await isolate(["a", "b"], () => Promise.resolve({ verdict: "unjudged", detail: "oom" }), 2)
    assert.deepEqual(oom, { green: [], red: [], held: [], unjudged: [{ lanes: ["a", "b"], detail: "oom" }] })
})

void test("one bump per batch: each changed published package gets ONE step above the land branch's version, whatever the lanes raised it to", () => {
    assert.equal(oneStep("6.18.10"), "6.18.11")
    assert.equal(oneStep("1.1.0-alpha.265"), "1.1.0-alpha.266")
    assert.equal(oneStep("2.0.0-beta"), "2.0.0-beta.0")
    const base = [
        { dir: "cli", name: "starci-harness", version: "1.1.0-alpha.265", private: false },
        { dir: "packages/hfs", name: "@starci/hfs", version: "6.18.10", private: false },
        { dir: "packages/grammar", name: "@starci/grammar", version: "0.64.81", private: false },
        { dir: "packages/private", name: "@starci/private", version: "0.0.0", private: true },
    ]
    const merged = [
        { dir: "cli", name: "starci-harness", version: "1.1.0-alpha.265", private: false },
        { dir: "packages/hfs", name: "@starci/hfs", version: "6.18.12", private: false },
        { dir: "packages/grammar", name: "@starci/grammar", version: "0.64.81", private: false },
        { dir: "packages/private", name: "@starci/private", version: "0.0.0", private: true },
    ]
    const bumps = planBumps(base, merged, ["cli/src/a.ts", "packages/hfs/package.json", "packages/grammar/.cache/x.jsonl", "packages/private/src/b.ts", "contexts/x.md"])
    assert.deepEqual(bumps, [
        { dir: "cli", name: "starci-harness", from: "1.1.0-alpha.265", to: "1.1.0-alpha.266", merged: "1.1.0-alpha.265" },
        { dir: "packages/hfs", name: "@starci/hfs", from: "6.18.10", to: "6.18.11", merged: "6.18.12" },
    ], "two lanes that each raised hfs give one step; a cache record changes no package; a private package and a contexts file bump nothing")
})

void test("one bump per batch: the lanes' changelog sections fold into one section of the batch version, each paragraph once, every older section kept", () => {
    const text = ["# Changelog", "", "Versioned history starts at beta.", "", "## 6.18.11 - 2026-12-18", "", "- lane a", "", "## 6.18.11 - 2026-12-18", "", "- lane b", "", "- lane a", "", "## 6.18.12 - 2026-12-18", "", "- lane c", "", "## 6.18.10 - 2026-12-17", "", "- old", ""].join("\n")
    const folded = foldChangelog(text, "6.18.10", "6.18.11", { body: "- fallback", suffix: "" })
    assert.equal(folded, ["# Changelog", "", "Versioned history starts at beta.", "", "## 6.18.11 - 2026-12-18", "", "- lane a", "", "- lane b", "", "- lane c", "", "## 6.18.10 - 2026-12-17", "", "- old", ""].join("\n"))
    const none = foldChangelog(["# Changelog", "", "## 1.0.0", "", "- first", ""].join("\n"), "1.0.0", "1.0.1", { body: "- Landed in batch-1: a, b.", suffix: "" })
    assert.equal(none, ["# Changelog", "", "## 1.0.1", "", "- Landed in batch-1: a, b.", "", "## 1.0.0", "", "- first", ""].join("\n"), "a changed package no lane wrote a section for gets the batch's one line")
})

void test("batch names: the next free <prefix>batch-<n>, the prefix every lane shares", () => {
    assert.equal(nextBatchName("h-", ["dev", "h-batch-1", "h-batch-3-1", "batch-9"]), "h-batch-4")
    assert.equal(nextBatchName("", ["dev"]), "batch-1")
    assert.equal(commonPrefix(["h-a", "h-gx-b"]), "h-")
    assert.equal(commonPrefix(["h-a", "nivo-b"]), "")
})
