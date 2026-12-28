// The one reader of a Windows host: what it answers, that a process starts it once, and that nothing of the CLI asks WMI.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import type { ChildProcessByStdio } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Readable, Writable } from "node:stream"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { borrowReading, helperAsked, helperOn, listedOf, lastReading, readHost, readingOf } from "./host-reader.js"
import { listProcesses } from "./process-table.js"
import { selfStartMs } from "./process-start.js"

const onWindows = { skip: process.platform === "win32" ? false : "Windows only" }

/** A helper that answers each question with its number, or ends at the word `table` when told to. */
const answering = (code: string): ChildProcessByStdio<Writable, Readable, null> => spawn(process.execPath, ["-e", code], { stdio: ["pipe", "pipe", "ignore"] })
const COUNTS = "let n=0;require('node:readline').createInterface({input:process.stdin}).on('line',(q)=>console.log(q+' '+(++n)))"

// These run first: they speak of a process that has not asked its own helper yet.
void test("a lent reading that is stale, from the future, malformed or absent is no reading", () => {
    const now = 1_000_000
    const good = "8192,1024|4,0,1048576,0,10000"
    const refused: unknown[] = [undefined, null, "x", {}, { askedMs: now }, { line: good }, { askedMs: now - 5000, line: good }, { askedMs: now + 1, line: good },
        { askedMs: "1000000", line: good }, { askedMs: now, line: "" }, { askedMs: now, line: "8192,1024" }, { askedMs: now, line: "0,1024|4,0,1,0,0" },
        { askedMs: now, line: "8192,1024|x,0,1,0,0" }, { askedMs: now, line: "8192,1024|4,0,1,0" }, { askedMs: now, line: 7 }]
    for (const lent of refused) assert.equal(borrowReading(lent, 5000, now), false, JSON.stringify(lent))
    assert.equal(lastReading(), undefined)
})

void test("a fresh lent reading serves this process, which starts no helper for it", async () => {
    const askedMs = Date.now() - 100
    assert.equal(borrowReading({ askedMs, line: "8192,1024|4,0,1048576,0,10000" }, 60_000), true)
    assert.deepEqual((await readHost())?.commit, { freeMb: 8192, pageFileMb: 1024 })
    assert.equal((await readHost())?.askedMs, askedMs)
    assert.equal(helperAsked(), false)
    // An older one never replaces it.
    assert.equal(borrowReading({ askedMs: askedMs - 1, line: "1,1|4,0,1,0,0" }, 60_000), false)
    assert.equal(lastReading()?.commit.freeMb, 8192)
})

void test("a lent reading serves until its age is the limit, then the process reads the host itself", onWindows, async () => {
    const askedMs = Date.now()
    assert.equal(borrowReading({ askedMs, line: "8192,1024|4,0,1048576,0,10000" }, 40), true)
    await new Promise((resolve) => setTimeout(resolve, 60))
    const own = await readHost()
    assert.equal(helperAsked(), true)
    assert.ok((own?.askedMs ?? 0) > askedMs && (own?.rows.length ?? 0) > 1)
})

void test("a process asks one helper however much it asks, and each question gets its own answer", async () => {
    let starts = 0
    const ask = helperOn(() => {
        starts += 1
        return answering(COUNTS)
    })
    assert.deepEqual(await Promise.all([ask("table"), ask("list"), ask("folders")]), ["table 1", "list 2", "folders 3"])
    assert.equal(await ask("table"), "table 4")
    assert.equal(starts, 1)
})

void test("a helper that ends or says nothing answers undefined, and none is started again at once", async () => {
    let starts = 0
    const ending = helperOn(() => {
        starts += 1
        return answering("process.exit(1)")
    })
    assert.deepEqual(await Promise.all([ending("table"), ending("list")]), [undefined, undefined])
    assert.equal(await ending("table"), undefined)
    assert.equal(starts, 1)
    assert.equal(await helperOn(() => answering("process.stdin.resume()"), { answerMs: 200 })("table"), undefined)
})

void test("a late helper is kept: its late answer is dropped, and it serves the next question with that question's own answer", async () => {
    let starts = 0
    // It answers in order, as the real one does: the first question holds the second up.
    const slow = "let n=0;require('node:readline').createInterface({input:process.stdin}).on('line',(q)=>{if(++n===1)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1500);console.log(q+' '+n)})"
    const ask = helperOn(() => {
        starts += 1
        return answering(slow)
    }, { answerMs: 1000, restMs: 0 })
    // The first answer comes 1.5 s after its question at the earliest, so who asks has stopped waiting.
    assert.equal(await ask("table"), undefined)
    let said: string | undefined
    for (let tries = 0; said === undefined && tries < 60; tries += 1) said = await ask("list")
    assert.match(said ?? "", /^list \d+$/u)
    assert.equal(starts, 1)
})

void test("ten late readings in a row leave one helper", async () => {
    let starts = 0
    const ask = helperOn(() => {
        starts += 1
        return answering("process.stdin.resume()")
    }, { answerMs: 50, restMs: 0 })
    const said: (string | undefined)[] = []
    for (let late = 0; late < 10; late += 1) said.push(await ask("table"))
    assert.deepEqual(said, Array.from({ length: 10 }, () => undefined))
    assert.equal(starts, 1)
})

void test("a helper that dies, or owes an answer for too long, is replaced by one", async () => {
    let starts = 0
    const dying = helperOn(() => {
        starts += 1
        return answering(starts === 1 ? "process.exit(1)" : COUNTS)
    }, { restMs: 0 })
    assert.equal(await dying("table"), undefined)
    assert.deepEqual(await Promise.all([dying("table"), dying("list")]), ["table 1", "list 2"])
    assert.equal(starts, 2)
    starts = 0
    // Dead sooner than the answer is given up: a timer may fire a millisecond short of the clock, and the next question must find it dead.
    const silent = helperOn(() => {
        starts += 1
        return answering(starts === 1 ? "process.stdin.resume()" : COUNTS)
    }, { answerMs: 200, deadMs: 100, restMs: 0 })
    assert.equal(await silent("table"), undefined)
    await silent("list")
    assert.equal(starts, 2)
})

void test("an answer is read by its fields, and one without a table or a commit is none", () => {
    const text = (value: string): string => Buffer.from(value).toString("base64")
    const created = (1_798_000_000_000 + 11_644_473_600_000) * 10_000
    assert.deepEqual(readingOf(`2048,1024|0,0,8192,0,0|7,4,3145728,${String(created)},20000`, 5), {
        askedMs: 5,
        commit: { freeMb: 2048, pageFileMb: 1024 },
        rows: [{ pid: 0, ppid: 0, workingSetMb: 0.0078125, startedMs: null, cpuMs: 0 }, { pid: 7, ppid: 4, workingSetMb: 3, startedMs: 1_798_000_000_000, cpuMs: 2 }],
    })
    assert.equal(readingOf("2048,1024", 5), undefined)
    assert.equal(readingOf("|7,4,1,1,0", 5), undefined)
    assert.deepEqual(listedOf(`2048,1024|7,4,1048576,0,20000,${text("node.exe")},${text("node a, b | c")},-`), [{ pid: 7, ppid: 4, workingSetMb: 1, startedMs: null, cpuMs: 2, name: "node.exe", commandLine: "node a, b | c", cwd: null }])
})

void test("the table of the host has this process as it is: its parent, start, memory, command line and folder", onWindows, async () => {
    const reading = await readHost()
    assert.ok(reading !== undefined && reading.commit.freeMb > 0)
    assert.equal(lastReading(), reading)
    const own = reading.rows.find((row) => row.pid === process.pid)
    assert.equal(own?.ppid, process.ppid)
    assert.ok(Math.abs((own.startedMs ?? 0) - selfStartMs()) < 2000)
    assert.ok(own.workingSetMb > 10)
    const listed = await listProcesses(true)
    if (typeof listed === "string") assert.fail(listed)
    const self = listed.find((item) => item.pid === process.pid)
    assert.equal(self?.name.toLowerCase(), "node.exe")
    assert.match(self.commandLine, /host-reader\.test\.js/u)
    assert.equal(self.cwd?.replace(/\\$/u, "").toLowerCase(), process.cwd().toLowerCase())
    assert.ok(!listed.some((item) => item.ppid === process.pid && item.name === "powershell.exe"), "the helper is no part of what it reads")
})

void test("commands that wait, run and are measured start one PowerShell for the whole life of their CLI process", onWindows, () => {
    const folder = mkdtempSync(join(tmpdir(), "starts-"))
    const heavy = (file: string): string => JSON.stringify(pathToFileURL(fileURLToPath(new URL(`./heavy/${file}`, import.meta.url))).href)
    try {
        writeFileSync(join(folder, "many.mjs"), `
import cp from "node:child_process"
import { syncBuiltinESMExports } from "node:module"
let shells = 0
for (const name of ["spawn", "spawnSync"]) {
    const real = cp[name]
    cp[name] = (tool, ...rest) => {
        if (/powershell/iu.test(String(tool))) shells += 1
        return real(tool, ...rest)
    }
}
syncBuiltinESMExports()
const { run } = await import(${heavy("index.js")})
const { connectHeavy, heavyRules } = await import(${heavy("host.js")})
const rules = { ...heavyRules(), sampleSeconds: 1, pollSeconds: 0.2, commitFloorMb: 0, diskFloorMb: 0, commitRampSeconds: 0 }
connectHeavy({ rules: () => rules, silent: () => true })
// Each lives through several readings: on a busy host one reading takes longer than the second between two.
const one = (at) => run({ kind: "eslint", label: "sleeper " + at, cwd: process.cwd(), argv: [process.execPath, "-e", "setTimeout(() => {}, 8000)"] })
const ended = await Promise.all(Array.from({ length: 20 }, (_, at) => one(at)))
console.log(JSON.stringify({ shells, passed: ended.filter((each) => each.state === "passed").length, measured: ended.filter((each) => each.peakMb !== null).length }))
`)
        const ran = spawnSync(process.execPath, [join(folder, "many.mjs")], { cwd: folder, encoding: "utf8", env: { ...process.env, STARCI_LOCAL_ROOT: folder, CI: "" } })
        assert.equal(ran.status, 0, ran.stderr)
        assert.deepEqual(JSON.parse(ran.stdout.trim().split("\n").at(-1) ?? ""), { shells: 1, passed: 20, measured: 20 })
    } finally {
        rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
})

void test("while the PowerShell of a process is late, the free commit is the one last read and no other is started", onWindows, () => {
    const folder = mkdtempSync(join(tmpdir(), "late-"))
    const host = JSON.stringify(pathToFileURL(fileURLToPath(new URL("./heavy/host.js", import.meta.url))).href)
    try {
        writeFileSync(join(folder, "late.mjs"), `
import cp from "node:child_process"
import { syncBuiltinESMExports } from "node:module"
let shells = 0
const { spawn } = cp
// The first question is answered at once, the second never.
const slow = "let n=0;require('node:readline').createInterface({input:process.stdin}).on('line',()=>{if(++n===1)console.log('2048,1024|7,4,1048576,1,0')})"
cp.spawn = (tool, args, options) => {
    if (!/powershell/iu.test(String(tool))) return spawn(tool, args, options)
    shells += 1
    return spawn(process.execPath, ["-e", slow], options)
}
cp.spawnSync = () => {
    shells += 1
    return { status: 1, stdout: "", stderr: "" }
}
syncBuiltinESMExports()
const { connectHeavy, freeCommitMb, heavyRules, lookAtHost } = await import(${host})
const rules = { ...heavyRules(), sampleSeconds: 0.1 }
connectHeavy({ rules: () => rules, silent: () => true })
await lookAtHost()
await new Promise((resolve) => setTimeout(resolve, 1000))
void lookAtHost()
console.log(JSON.stringify({ free: [freeCommitMb(), freeCommitMb()], shells }))
process.exit(0)
`)
        const ran = spawnSync(process.execPath, [join(folder, "late.mjs")], { cwd: folder, encoding: "utf8", env: { ...process.env, STARCI_LOCAL_ROOT: folder, CI: "" } })
        assert.equal(ran.status, 0, ran.stderr)
        assert.deepEqual(JSON.parse(ran.stdout.trim().split("\n").at(-1) ?? ""), { free: [2048, 2048], shells: 1 })
    } finally {
        rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
})

void test("nothing of the CLI asks WMI for a process or for the memory of the host", () => {
    const src = fileURLToPath(new URL("../../src", import.meta.url))
    const asks = readdirSync(src, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".ts") && !file.endsWith("host-reader.test.ts"))
        .filter((file) => /Win32_\w+|\bwmic\b|Get-WmiObject/u.test(readFileSync(join(src, file), "utf8")))
    assert.deepEqual(asks, [])
})
