import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { diskWarningLines } from "./disk-warning.js"
import type { DiskWarningDeps } from "./disk-warning.js"
import type { LaneRules } from "../../shared/config/lanes.js"

const rules: LaneRules = { schema: "starci/lanes", root: null, kinds: { gate: { count: 2, warnMinutes: 120, pollSeconds: 1 } }, janitor: { idleHours: 6, touchedMinutes: 60, dirs: ["node_modules"] } } as unknown as LaneRules

/** A lanes folder with three landed lane folders (a, b, c), one of them (b) with a process working inside, and a lane (d) that has not landed. */
const world = (t: { after: (fn: () => void) => void }, over: Partial<DiskWarningDeps> = {}): { dir: string; deps: DiskWarningDeps; paths: Record<string, string> } => {
    const dir = mkdtempSync(join(tmpdir(), "disk-warning-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    const paths: Record<string, string> = {}
    for (const lane of ["a", "b", "c", "d", "mine"]) {
        paths[lane] = join(dir, `h-${lane}`)
        mkdirSync(join(dir, `h-${lane}`))
    }
    const deps: DiskWarningDeps = {
        freeMb: () => 30_000,
        warnMb: () => 51_200,
        trees: () => Object.entries(paths).map(([lane, path]) => ({ path, lane, branch: `lane/${lane}` })),
        landed: () => ["a", "b", "c", "mine"].map((lane) => ({ lane, laneSha: "" })),
        live: () => Promise.resolve({ root: dir, rules, processes: [{ pid: 4242, ppid: 1, name: "bash.exe", cpuMs: 0, startedMs: 0, cwd: join(dir, "h-b"), commandLine: "bash" }], spared: new Set<number>() }),
        rules: () => rules,
        ...over,
    }
    return { dir, deps, paths }
}

void test("under the early threshold the gate warns and lists the landed worktrees that can go, not the one in use, not unlanded, not its own", async (t) => {
    const w = world(t)
    const lines = await diskWarningLines(w.dir, "mine", w.deps)
    assert.match(lines[0] ?? "", /^WARNING: 29\.3 GB free on the drive of .+ under the early warning of 50 GB \(host\.diskWarnMb of \.config\/settings\.yaml\)\.$/)
    assert.match(lines[1] ?? "", /^ {2}2 landed lane worktree\(s\) can be removed .*this gate removes none/)
    const listed = lines.filter((line) => line.startsWith("    "))
    assert.deepEqual(listed, [`    a: ${join(w.dir, "h-a")}`, `    c: ${join(w.dir, "h-c")}`])
    assert.match(lines.at(-1) ?? "", /^ {2}1 more landed worktree\(s\) are in use/)
})

void test("with room, or an unreadable drive, there is no warning and nothing is read of the lanes", async (t) => {
    const w = world(t, { freeMb: () => 51_200 })
    assert.deepEqual(await diskWarningLines(w.dir, "mine", w.deps), [])
    const blind = world(t, { freeMb: () => null })
    assert.deepEqual(await diskWarningLines(blind.dir, "mine", blind.deps), [])
})

void test("the host says its own threshold", async (t) => {
    const low = world(t, { freeMb: () => 20_000, warnMb: () => 10_000 })
    assert.deepEqual(await diskWarningLines(low.dir, "mine", low.deps), [])
    const high = world(t, { freeMb: () => 70_000, warnMb: () => 81_920 })
    assert.match((await diskWarningLines(high.dir, "mine", high.deps))[0] ?? "", /under the early warning of 80 GB/)
})

void test("a drive with no landed worktree left says so; nothing is deleted by the warning", async (t) => {
    const w = world(t, { landed: () => [] })
    const lines = await diskWarningLines(w.dir, "mine", w.deps)
    assert.match(lines[1] ?? "", /no landed lane worktree is left to remove/)
    for (const path of Object.values(w.paths)) assert.ok(rmSafe(path), `${path} still exists`)
})

/** True when the folder still exists. */
const rmSafe = (path: string): boolean => {
    try {
        mkdirSync(path)
        return false
    } catch {
        return true
    }
}
