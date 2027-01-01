import { existsSync, readFileSync, readlinkSync } from "node:fs"
import { join } from "node:path"
import { captureTool, captureToolSync } from "./exec.js"
import { listHost } from "./host-reader.js"

/**
 * The host's process table, read without a shell: each process's pid, parent, image name, command line, the CPU
 * time it used, when it started and, when asked, its working folder. Read by the
 * reap that ends what holds a harness worktree (command/lane/worktree-reap.ts). A read only, never a kill. On Windows the one helper of this process answers
 * (shared/host-reader.ts), elsewhere `ps`.
 */

/** One process as the host lists it. */
export interface HostProcess {
    readonly pid: number
    readonly ppid: number
    readonly name: string
    readonly commandLine: string
    /** The CPU time it has used so far (user and kernel, over all its threads) in ms; null when the host does not say. */
    readonly cpuMs: number | null
    /** The memory it holds in bytes: its own on Windows, the resident set elsewhere. Absent when the host does not say. */
    readonly memoryBytes?: number
    /** When it started, epoch ms; null when the host does not say. Tells a live process from a later one that reuses its pid. */
    readonly startedMs: number | null
    /** Its current working folder, read only when asked (`withCwd`); null when the host does not let it be read. */
    readonly cwd: string | null
}

const listWindows = async (withCwd: boolean): Promise<HostProcess[] | string> => {
    const rows = await listHost(withCwd)
    return rows?.map((row) => ({ ...row, commandLine: row.commandLine ?? "", cwd: row.cwd === "" ? null : row.cwd })) ?? "the helper that reads the process table of Windows gave no answer"
}

/** A `ps` elapsed time ("[dd-][hh:]mm:ss[.cc]") in ms; null when it does not parse. */
export const psTimeMs = (text: string): number | null => {
    const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim())
    if (match === null) return null
    return (((Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0)) * 60 + Number(match[3])) * 60 + Number(match[4])) * 1000
}

/** Every process's working folder where /proc has none: one `lsof -d cwd` over the host (macOS and the BSDs). */
const lsofCwds = async (): Promise<Map<number, string>> => {
    const found = new Map<number, string>()
    const run = await captureTool("lsof", ["-n", "-d", "cwd", "-Fpn"], process.cwd(), { timeoutMs: 30_000 }).catch(() => undefined)
    let pid = 0
    for (const line of (run?.stdout ?? "").split("\n")) {
        if (line.startsWith("p")) pid = Number(line.slice(1))
        else if (line.startsWith("n") && pid > 0) found.set(pid, line.slice(1))
    }
    return found
}

const procCwd = (pid: number): string | null => {
    try {
        return readlinkSync(join("/proc", String(pid), "cwd"))
    } catch {
        return null
    }
}

/** The CPU time of a process from /proc, in the hundredths of a second Linux counts; `ps` tells whole seconds there. Null when it has ended or there is no /proc. */
const procCpuMs = (pid: number): number | null => {
    try {
        // The name of the process stands in brackets and may hold anything; what follows its last bracket is a plain row, user and kernel time the 12th and 13th of it.
        const fields = (readFileSync(`/proc/${String(pid)}/stat`, "utf8").split(")").at(-1) ?? "").trim().split(" ")
        const used = Number(fields[11]) + Number(fields[12])
        return Number.isFinite(used) ? used * 10 : null
    } catch {
        return null
    }
}

const listPosix = async (withCwd: boolean): Promise<HostProcess[] | string> => {
    const run = await captureTool("ps", ["-eo", "pid=,ppid=,etime=,time=,rss=,comm=,args="], process.cwd(), { timeoutMs: 30_000 }).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
    if (typeof run === "string") return `ps: ${run}`
    if (run.exitCode !== 0) return `ps exited ${String(run.exitCode)}`
    const proc = existsSync("/proc/self/cwd")
    const cwds = withCwd && !proc ? await lsofCwds() : new Map<number, string>()
    const at = Date.now()
    return run.stdout.split("\n").flatMap((line) => {
        const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(\S+)(?:\s+(\S.*)|\s*)$/.exec(line)
        if (match === null) return []
        const pid = Number(match[1])
        const elapsed = psTimeMs(match[3] ?? "")
        let cwd: string | null = null
        if (withCwd) cwd = proc ? procCwd(pid) : (cwds.get(pid) ?? null)
        return [{ pid, ppid: Number(match[2]), name: match[6] ?? "", commandLine: match[7] ?? "", cpuMs: (proc ? procCpuMs(pid) : null) ?? psTimeMs(match[4] ?? ""), memoryBytes: Number(match[5]) * 1024, startedMs: elapsed === null ? null : at - elapsed, cwd }]
    })
}

/**
 * When each of `pids` started, epoch ms, in one question to the OS: on Windows the question itself costs a PowerShell start, so many pids cost what one does. A
 * pid that is not running, or whose start this user may not read, is absent; undefined when the OS could not be asked at all.
 */
export const processStarts = (pids: readonly number[]): ReadonlyMap<number, number> | undefined => {
    const list = pids.filter((pid) => Number.isSafeInteger(pid) && pid > 0).join(",")
    if (list === "") return new Map()
    if (process.platform === "win32") {
        const shell = join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
        const script = `Get-Process -Id ${list} -ErrorAction SilentlyContinue | ForEach-Object { if ($_.StartTime) { '{0} {1}' -f $_.Id, [long]($_.StartTime.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds } }; 'end'`
        const run = captureToolSync(shell, ["-NoProfile", "-NonInteractive", "-Command", script], process.cwd(), 15_000)
        if (!/^end\s*$/mu.test(run.stdout)) return undefined
        return new Map([...run.stdout.matchAll(/^(\d+) (\d+)\s*$/gmu)].map((line) => [Number(line[1]), Number(line[2])]))
    }
    const run = captureToolSync("ps", ["-o", "pid=,lstart=", "-p", list], process.cwd(), 15_000)
    // ps exits 1 with no output when none of them runs, and says why on stderr when it could not look.
    if (run.exitCode !== 0 && (run.stdout !== "" || run.stderr !== "")) return undefined
    return new Map([...run.stdout.matchAll(/^[ \t]*(\d+)[ \t]+(\S.*)$/gmu)].map((line): [number, number] => [Number(line[1]), Date.parse(line[2] ?? "")]).filter(([, ms]) => Number.isFinite(ms)))
}

/** Every process of the host (`HostProcess`); `withCwd` reads each one's working folder too. A host without the tool answers why not. */
export const listProcesses = async (withCwd = false): Promise<HostProcess[] | string> => (process.platform === "win32" ? listWindows(withCwd) : listPosix(withCwd))
