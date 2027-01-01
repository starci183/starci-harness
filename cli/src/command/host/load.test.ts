import assert from "node:assert/strict"
import test from "node:test"
import { listProcesses } from "../../shared/process-table.js"
import type { HostProcess } from "../../shared/process-table.js"
import type { VerbContext } from "../../shared/verb.js"
import { describeLoad, hostLoadVerb, loadsOf, programOf, shortOf } from "./load.js"

const MB = 1_048_576
const row = (pid: number, ppid: number, cpuMs: number, more: Partial<HostProcess> = {}): HostProcess => ({ pid, ppid, name: "node.exe", commandLine: "node x.js", cpuMs, startedMs: 1000 + pid, cwd: "D:/lanes/one/be", memoryBytes: 100 * MB, ...more })
const worktreeOf = (cwd: string): string | null => /^D:\/lanes\/[^/]+/u.exec(cwd)?.[0] ?? null

void test("a program is the package of its script, else the script, else its own name", () => {
    assert.equal(programOf({ name: "node.exe", commandLine: String.raw`"C:\node\node.exe" --max-old-space-size=4096 D:\a\node_modules\eslint\bin\eslint.js .` }), "node eslint")
    assert.equal(programOf({ name: "node", commandLine: "node /a/node_modules/@scope/tool/cli.mjs" }), "node @scope/tool")
    assert.equal(programOf({ name: "node", commandLine: "/usr/bin/node /srv/app/dist/main.js --port 1" }), "node dist/main.js")
    assert.equal(programOf({ name: "MainThread", commandLine: "node /srv/app/dist/main.js" }), "node dist/main.js")
    assert.equal(programOf({ name: "node.exe", commandLine: "" }), "node")
    assert.equal(programOf({ name: "postgres.exe", commandLine: "" }), "postgres")
})

void test("the processes of one run are one line, the heaviest first, and a process with no run stands under its program", () => {
    const before = [row(10, 1, 0), row(11, 10, 1000), row(12, 10, 0), row(20, 1, 500, { name: "esbuild.exe", cwd: "D:/lanes/two" })]
    const after = [row(10, 1, 0), row(11, 10, 3000), row(12, 10, 1000), row(13, 11, 1000), row(20, 1, 1000, { name: "esbuild.exe", cwd: "D:/lanes/two" })]
    const runs = [{ id: "abcdef12-0", label: "eslint .", processes: [{ pid: 10, startedMs: 1010 }] }]
    assert.deepEqual(loadsOf(before, after, { elapsedMs: 1000, runs, worktreeOf }), [
        { worktree: "D:/lanes/one", command: "eslint .", run: "abcdef12-0", processes: 4, cores: 4, memoryMb: 400 },
        { worktree: "D:/lanes/two", command: "esbuild", run: null, processes: 1, cores: 0.5, memoryMb: 100 },
    ])
})

void test("a run inside another is told by itself", () => {
    const rows = [row(10, 1, 0), row(11, 10, 0)]
    const runs = [{ id: "outer", label: "app check", processes: [{ pid: 10, startedMs: 1010 }] }, { id: "inner", label: "jest", processes: [{ pid: 11, startedMs: 1011 }] }]
    assert.deepEqual(loadsOf(rows, rows, { elapsedMs: 1000, runs, worktreeOf }).map(({ run }) => run), ["outer", "inner"])
})

void test("a pid used again is no process of the run, and its earlier time is not taken off", () => {
    const again = row(10, 1, 200, { startedMs: 90_000 })
    const [only] = loadsOf([row(10, 1, 9000)], [again], { elapsedMs: 1000, runs: [{ id: "old", label: "eslint .", processes: [{ pid: 10, startedMs: 1010 }] }], worktreeOf })
    assert.deepEqual({ run: only?.run, cores: only?.cores }, { run: null, cores: 0.2 })
})

void test("the processor at rest is no load, and a process whose folder is not told stands outside a repository", () => {
    const loads = loadsOf([], [row(0, 0, 9000, { name: "" }), row(5, 1, 0, { cwd: null })], { elapsedMs: 1000, runs: [], worktreeOf })
    assert.deepEqual(loads.map(({ worktree, processes }) => ({ worktree, processes })), [{ worktree: null, processes: 1 }])
})

void test("the first line says the processor, the memory and the disk, then each worktree with its heaviest commands, the heaviest first", () => {
    const one = { worktree: "D:/lanes/one", command: "eslint .", run: "abcdef12-0", processes: 30, cores: 14.5, memoryMb: 10240 }
    const loads = [{ ...one, worktree: null, command: "postgres", run: null, cores: 15 }, one, { ...one, command: "node jest", run: null, processes: 1, cores: 3, memoryMb: 1024 }]
    const text = describeLoad({ busyPercent: 97, cores: 40, freeMemoryMb: 2048, memoryMb: 65536, freeDiskMb: 102400, short: ["processor", "memory"], loads })
    assert.deepEqual(text.split("\n"), [
        "processor 97% of 40 cores, memory 2.0 GB free of 64.0 GB, disk 100.0 GB free",
        " 17.5 cores  11.0 GB   31 processes  D:/lanes/one",
        "     14.5 cores  10.0 GB   30 processes  eslint .  (run abcdef12)",
        "      3.0 cores   1.0 GB    1 processes  node jest",
        " 15.0 cores  10.0 GB   30 processes  outside a repository",
        "     15.0 cores  10.0 GB   30 processes  postgres",
        "  6.3 cores by processes that ended meanwhile: many short commands one after another",
        "red: this computer has no processor and no memory left; the first lines say who has it",
    ])
})

void test("it is red when the processor or the memory is gone, and green else", () => {
    assert.deepEqual(shortOf({ busyPercent: 95, freeMemoryMb: 30_000, memoryMb: 64_000 }), ["processor"])
    assert.deepEqual(shortOf({ busyPercent: 20, freeMemoryMb: 3_000, memoryMb: 64_000 }), ["memory"])
    assert.deepEqual(shortOf({ busyPercent: 94, freeMemoryMb: 3_200, memoryMb: 64_000 }), [])
})

void test("on this computer it sees the process that asks, with its memory, and a processor and a memory that can be", async () => {
    const { data } = await hostLoadVerb.run({ cwd: process.cwd(), progress: () => undefined } as unknown as VerbContext, {})
    assert.ok(data.busyPercent >= 0 && data.busyPercent <= 100, String(data.busyPercent))
    assert.ok(data.freeMemoryMb > 0 && data.freeMemoryMb < data.memoryMb)
    const mine = data.loads.filter(({ worktree, memoryMb }) => worktree !== null && memoryMb > 10)
    // Under a run of the harness the line stands under the label of that run, else under its program.
    assert.ok(mine.some(({ command, run }) => run !== null || command.startsWith("node")), JSON.stringify(data.loads.slice(0, 5)))
    const table = await listProcesses(false)
    assert.ok(typeof table !== "string" && (table.find(({ pid }) => pid === process.pid)?.cpuMs ?? 0) > 0)
})
