import { spawn } from "node:child_process"
import type { ChildProcessByStdio } from "node:child_process"
import type { Readable, Writable } from "node:stream"
import { join } from "node:path"
import { captureToolSync } from "./exec.js"

/**
 * The one reader of a Windows host in this CLI process. Node cannot ask Windows for another process's memory, parent or start, nor for the free commit, so a
 * helper does: one PowerShell for the whole life of the process, started at the first question, answering each over its pipes and ending when they close.
 *
 * It asks the kernel for its process table in one call (NtQuerySystemInformation, 24 ms for 800 processes, 2026-12-24). WMI took 634 ms for the same rows, most
 * of it in a service of its own, and twenty commands that each asked it four times a second took 13 of the 28 cores of a host. Nothing here asks WMI.
 *
 * A sampler of a CLI is no part of the work it measures: it holds a named event, and no reader lists a process that does.
 */

/** One process as the table has it. */
export interface TableRow {
    readonly pid: number
    readonly ppid: number
    readonly workingSetMb: number
    /** When it started, epoch ms; null for a process without a start (the idle process). */
    readonly startedMs: number | null
    /** The processor time it has used so far, in ms. */
    readonly cpuMs: number
}

/** One process with what only a question of its own tells: its name, its command line and its working folder; null where this user may not ask. */
export interface ListedRow extends TableRow {
    readonly name: string
    readonly commandLine: string | null
    readonly cwd: string | null
}

/** What the host may still commit and the page file it has allocated, in MiB. */
export interface CommitReading {
    readonly freeMb: number
    readonly pageFileMb: number
}

/** One reading of the host. */
export interface HostReading {
    /** When it was asked for: a process that started later may be missing from it. */
    readonly askedMs: number
    readonly commit: CommitReading
    readonly rows: readonly TableRow[]
}

// Offsets of SYSTEM_PROCESS_INFORMATION, of RTL_USER_PROCESS_PARAMETERS and of the PEB in a 64-bit process.
const SOURCE = `
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class StarciHost {
    [StructLayout(LayoutKind.Sequential)] struct Memory { public int length, load; public ulong phys, freePhys, commit, freeCommit, virt, freeVirt, ext; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref Memory m);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h, IntPtr at, byte[] to, IntPtr size, out IntPtr read);
    [DllImport("kernel32.dll")] static extern bool IsWow64Process(IntPtr h, out bool wow);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int what, IntPtr to, int size, out int needs);
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int what, IntPtr to, int size, out int needs);
    static int room = 1 << 21;
    public static string Commit() {
        var m = new Memory(); m.length = Marshal.SizeOf(typeof(Memory));
        if (!GlobalMemoryStatusEx(ref m)) return "";
        return (m.freeCommit >> 20) + "," + (m.commit > m.phys ? (m.commit - m.phys) >> 20 : 0);
    }
    static bool Sampler(int pid, string name) {
        EventWaitHandle mark;
        if (name != "powershell.exe" || !EventWaitHandle.TryOpenExisting("StarCi-Rss-" + pid, out mark)) return false;
        mark.Dispose();
        return true;
    }
    static string Text(string s) { return s == null ? "-" : Convert.ToBase64String(Encoding.UTF8.GetBytes(s)); }
    static string Command(int pid) {
        IntPtr h = OpenProcess(0x1000, false, pid);
        if (h == IntPtr.Zero) return null;
        IntPtr to = IntPtr.Zero;
        try {
            int needs; NtQueryInformationProcess(h, 60, IntPtr.Zero, 0, out needs);
            if (needs < 16) return null;
            to = Marshal.AllocHGlobal(needs);
            if (NtQueryInformationProcess(h, 60, to, needs, out needs) != 0) return null;
            return Marshal.PtrToStringUni(Marshal.ReadIntPtr(to, 8), (ushort)Marshal.ReadInt16(to) / 2);
        } finally { if (to != IntPtr.Zero) Marshal.FreeHGlobal(to); CloseHandle(h); }
    }
    static byte[] Peek(IntPtr h, long at, int size) { var to = new byte[size]; IntPtr read; return ReadProcessMemory(h, new IntPtr(at), to, new IntPtr(size), out read) && read.ToInt64() == size ? to : null; }
    static string Folder(int pid) {
        IntPtr h = OpenProcess(0x0410, false, pid);
        if (h == IntPtr.Zero) return null;
        IntPtr info = Marshal.AllocHGlobal(48);
        try {
            bool wow; int needs;
            if (!IsWow64Process(h, out wow) || wow || NtQueryInformationProcess(h, 0, info, 48, out needs) != 0) return null;
            var p = Peek(h, Marshal.ReadInt64(info, 8) + 0x20, 8); if (p == null) return null;
            var s = Peek(h, BitConverter.ToInt64(p, 0) + 0x38, 16); if (s == null) return null;
            int size = BitConverter.ToUInt16(s, 0); if (size == 0) return null;
            var t = Peek(h, BitConverter.ToInt64(s, 8), size); return t == null ? null : Encoding.Unicode.GetString(t);
        } finally { Marshal.FreeHGlobal(info); CloseHandle(h); }
    }
    public static string Table(bool full, bool folders) {
        IntPtr b; int needs;
        while (true) {
            b = Marshal.AllocHGlobal(room);
            int s = NtQuerySystemInformation(5, b, room, out needs);
            if (s == 0) break;
            Marshal.FreeHGlobal(b);
            if (s != unchecked((int)0xC0000004)) return "";
            room = needs + (1 << 18);
        }
        var o = new StringBuilder();
        try {
            for (IntPtr q = b; ; ) {
                int next = Marshal.ReadInt32(q), pid = (int)Marshal.ReadInt64(q, 80), size = (ushort)Marshal.ReadInt16(q, 56);
                string name = size == 0 ? "" : Marshal.PtrToStringUni(Marshal.ReadIntPtr(q, 64), size / 2);
                if (!Sampler(pid, name)) {
                    o.Append('|').Append(pid).Append(',').Append(Marshal.ReadInt64(q, 88)).Append(',').Append(Marshal.ReadInt64(q, 144)).Append(',').Append(Marshal.ReadInt64(q, 32)).Append(',').Append(Marshal.ReadInt64(q, 40) + Marshal.ReadInt64(q, 48));
                    if (full) o.Append(',').Append(Text(name)).Append(',').Append(Text(Command(pid))).Append(',').Append(folders ? Text(Folder(pid)) : "-");
                }
                if (next == 0) break;
                q = new IntPtr(q.ToInt64() + next);
            }
        } finally { Marshal.FreeHGlobal(b); }
        return o.ToString();
    }
    public static void Serve() {
        var mark = new EventWaitHandle(false, EventResetMode.ManualReset, "StarCi-Rss-" + System.Diagnostics.Process.GetCurrentProcess().Id);
        var asked = new StreamReader(Console.OpenStandardInput());
        var told = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false), 65536);
        for (string line; (line = asked.ReadLine()) != null; ) {
            told.Write(Commit()); told.Write(Table(line != "table", line == "folders")); told.Write('\\n'); told.Flush();
        }
        GC.KeepAlive(mark);
    }
}`

const script = (call: string): string => `$ErrorActionPreference='Stop'\nif ([IntPtr]::Size -ne 8) { exit 1 }\nAdd-Type -TypeDefinition @'\n${SOURCE}\n'@\n${call}`
const shell = (): string => join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
// -EncodedCommand carries the script as UTF-16LE base64, so the C# source needs no quoting on a command line.
const argsOf = (call: string): string[] => ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script(call), "utf16le").toString("base64")]

/** What the helper is asked: the table, the table with each process's own facts, or those and the working folders. */
export type Question = "table" | "list" | "folders"

/** How long one who asks waits for the answer: on a host short of memory even the start of the helper takes seconds. */
const ANSWER_MS = 30_000
/** How long a helper may owe an answer before it counts as dead. A late one is kept: another start would load the host just when it is loaded. */
const DEAD_MS = 600_000
/** How long no helper is started again after one that died. */
const REST_MS = 60_000

type Helper = ChildProcessByStdio<Writable, Readable, null>

/** Starts the helper; a spec counts the starts through its own. */
export type StartHelper = () => Helper

const startShell: StartHelper = () => spawn(shell(), argsOf("[StarciHost]::Serve()"), { stdio: ["pipe", "pipe", "ignore"], windowsHide: true })

/** The times of a helper, in ms: how long one who asks waits, how long it may owe an answer, and the rest after its death. */
export interface HelperTimes {
    readonly answerMs?: number
    readonly deadMs?: number
    readonly restMs?: number
}

/** Asks one helper, one question after the other; undefined when it could not be asked or its answer is late. */
export type Ask = (question: Question) => Promise<string | undefined>

/**
 * The line that answers each question, from one helper that is started at the first and then kept. It never holds the process: its handles count only while an
 * answer is awaited, and a helper whose pipes close ends itself. An answer that comes late is dropped, and the same helper serves the next question; only
 * one that ended, or owes an answer for DEAD_MS, is replaced.
 */
export const helperOn = (start: StartHelper = startShell, { answerMs = ANSWER_MS, deadMs = DEAD_MS, restMs = REST_MS }: HelperTimes = {}): Ask => {
    let helper: Helper | undefined
    let restUntil = 0
    const waiting: { readonly askedMs: number; awaited: boolean; readonly tell: (line: string | undefined) => void }[] = []
    const handles = (one: Helper): { readonly ref?: () => void; readonly unref?: () => void }[] => [one, one.stdin as unknown as { ref?: () => void }, one.stdout as unknown as { ref?: () => void }]
    const hold = (one: Helper): void => { for (const handle of handles(one)) handle.ref?.() }
    const letGo = (one: Helper): void => { for (const handle of handles(one)) handle.unref?.() }
    const lost = (one: Helper): void => {
        if (helper !== one) return
        helper = undefined
        restUntil = Date.now() + restMs
        one.kill()
        for (const { tell } of waiting.splice(0)) tell(undefined)
    }
    const started = (): Helper => {
        const one = start()
        let pending = ""
        one.stdout.setEncoding("utf8")
        one.stdout.on("data", (chunk: string) => {
            const lines = (pending + chunk).split("\n")
            pending = lines.pop() ?? ""
            for (const line of lines) waiting.shift()?.tell(line.trim())
            if (!waiting.some((each) => each.awaited)) letGo(one)
        })
        one.on("error", () => { lost(one) })
        one.on("exit", () => { lost(one) })
        one.stdin.on("error", () => { lost(one) })
        return one
    }
    return (question) => {
        if (helper !== undefined && Date.now() - (waiting[0]?.askedMs ?? Infinity) >= deadMs) lost(helper)
        if (helper === undefined) {
            if (Date.now() < restUntil) return Promise.resolve(undefined)
            helper = started()
        }
        const one = helper
        hold(one)
        return new Promise((resolve) => {
            const asked = {
                askedMs: Date.now(),
                awaited: true,
                tell: (line: string | undefined): void => {
                    clearTimeout(late)
                    asked.awaited = false
                    resolve(line === "" ? undefined : line)
                },
            }
            const late = setTimeout(() => {
                asked.tell(undefined)
                if (!waiting.some((each) => each.awaited)) letGo(one)
            }, answerMs)
            waiting.push(asked)
            one.stdin.write(`${question}\n`)
        })
    }
}

const FILETIME_EPOCH_MS = 11_644_473_600_000
const HUNDRED_NS = 10_000

const commitOf = (text: string): CommitReading | undefined => {
    const [free, page] = text.split(",").map(Number)
    return Number.isSafeInteger(free) && Number.isSafeInteger(page) && Number(free) > 0 ? { freeMb: Number(free), pageFileMb: Number(page) } : undefined
}

const rowOf = (fields: readonly string[]): TableRow => {
    const created = Number(fields[3])
    return { pid: Number(fields[0]), ppid: Number(fields[1]), workingSetMb: Number(fields[2]) / 1_048_576, startedMs: created === 0 ? null : Math.floor(created / HUNDRED_NS - FILETIME_EPOCH_MS), cpuMs: Number(fields[4]) / HUNDRED_NS }
}

const textOf = (field: string | undefined): string | null => (field === undefined || field === "-" ? null : Buffer.from(field, "base64").toString("utf8"))

/** A `table` answer as a reading; undefined when it holds none. Pure. */
export const readingOf = (line: string, askedMs: number): HostReading | undefined => {
    const [head = "", ...rows] = line.split("|")
    const commit = commitOf(head)
    return commit === undefined || rows.length === 0 ? undefined : { askedMs, commit, rows: rows.map((row) => rowOf(row.split(","))) }
}

/** A `list` or `folders` answer as rows. Pure. */
export const listedOf = (line: string): ListedRow[] =>
    line.split("|").slice(1).map((row) => {
        const fields = row.split(",")
        return { ...rowOf(fields), name: textOf(fields[5]) ?? "", commandLine: textOf(fields[6]), cwd: textOf(fields[7]) }
    })

/** A reading as another process took it: what its helper answered and when it was asked. */
export interface LentReading {
    readonly askedMs: number
    readonly line: string
}

let helper: Ask | undefined
let last: HostReading | undefined
let lastLine: string | undefined
// Until then a reading lent to this process serves it, and no helper is started for it.
let lentUntil = 0
let coming: Promise<HostReading | undefined> | undefined

// Asked before a helper of this process is started: it lends this process a reading (`borrowReading`) or does nothing.
let elsewhere: (() => Promise<unknown>) | undefined

/** From now on a process without a helper asks `source` for a reading first, and starts its own only when that gives none. */
export const askElsewhereFirst = (source: (() => Promise<unknown>) | undefined): void => {
    elsewhere = source
}

/** Asks the one helper of this process, started with the first question. */
const ask: Ask = (question) => {
    helper ??= helperOn()
    return helper(question)
}

/** Whether this process has asked its helper: from then on nothing else is started to read the host. */
export const helperAsked = (): boolean => helper !== undefined

/** The last reading of this process, whatever its age. */
export const lastReading = (): HostReading | undefined => last

/** Takes a reading now. Those who ask while one is on its way get that one. */
export const readHost = (): Promise<HostReading | undefined> => {
    if (helper === undefined && Date.now() < lentUntil) return Promise.resolve(last)
    coming ??= (async () => {
        try {
            if (helper === undefined && elsewhere !== undefined) {
                await elsewhere().catch(() => undefined)
                if (Date.now() < lentUntil) return last
            }
            const askedMs = Date.now()
            const line = await ask("table")
            const reading = line === undefined ? undefined : readingOf(line, askedMs)
            if (reading !== undefined) {
                last = reading
                lastLine = line
            }
            return reading
        } finally {
            coming = undefined
        }
    })()
    return coming
}

/** A reading of this process to hand to another; undefined when the host gave none. */
export const lendReading = async (): Promise<LentReading | undefined> => {
    // What is lent on must be newer than the one who asks: a borrowed reading is asked for anew.
    if (helper === undefined && elsewhere !== undefined) lentUntil = 0
    const reading = await readHost()
    return reading === undefined || lastLine === undefined ? undefined : { askedMs: reading.askedMs, line: lastLine }
}

const finite = (value: number): boolean => Number.isFinite(value)

/**
 * Takes the reading another process lent, when it is whole and younger than `maxAgeMs`: it is then this process's last reading and serves it until that age,
 * with no helper of its own. Anything else is no reading, and the host is read as if none had been offered.
 */
export const borrowReading = (lent: unknown, maxAgeMs: number, now = Date.now()): boolean => {
    if (typeof lent !== "object" || lent === null || !("askedMs" in lent) || !("line" in lent)) return false
    const { askedMs, line } = lent
    if (typeof askedMs !== "number" || !Number.isSafeInteger(askedMs) || typeof line !== "string" || askedMs > now || now - askedMs >= maxAgeMs) return false
    const reading = readingOf(line, askedMs)
    if (!reading?.rows.every((row) => finite(row.pid) && finite(row.ppid) && finite(row.workingSetMb) && finite(row.cpuMs) && (row.startedMs === null || finite(row.startedMs)))) return false
    if (last !== undefined && last.askedMs >= askedMs) return false
    last = reading
    lastLine = line
    lentUntil = askedMs + maxAgeMs
    return true
}

/** Every process with its own facts, `folders` with its working folder too; undefined when the host could not be asked. */
export const listHost = async (folders: boolean): Promise<ListedRow[] | undefined> => {
    const line = await ask(folders ? "folders" : "list")
    return line === undefined ? undefined : listedOf(line)
}

/** The free commit for a caller that cannot wait: a start of its own, so only for a process that has not asked its helper. */
export const commitNow = (): CommitReading | undefined => commitOf(captureToolSync(shell(), argsOf("[Console]::Out.Write([StarciHost]::Commit())"), process.cwd(), 15_000).stdout)
