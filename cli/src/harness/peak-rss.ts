import { join } from "node:path"
import { captureTool } from "../shared/exec.js"
import { listProcesses } from "./process-table.js"

interface Row {
    readonly pid: number
    readonly ppid: number
    readonly startedMs: number | null
    readonly workingSetMb: number
}

/** Sum only contemporaneous RSS. Shared mappings may be counted in several processes. */
export const treeSample = (root: number, rows: readonly Row[]): { mb: number; processes: number; started: number | null } | undefined => {
    const children = new Map<number, Row[]>()
    const first = rows.find((row) => row.pid === root)
    if (first === undefined) return undefined
    for (const row of rows) {
        const group = children.get(row.ppid) ?? []
        group.push(row)
        children.set(row.ppid, group)
    }
    const seen = new Set<number>()
    let total = 0
    const queue = [first]
    for (const parent of queue) {
        if (seen.has(parent.pid)) continue
        seen.add(parent.pid)
        total += parent.workingSetMb
        for (const child of children.get(parent.pid) ?? []) {
            if (parent.startedMs !== null && child.startedMs !== null && child.startedMs < parent.startedMs) continue
            queue.push(child)
        }
    }
    return { mb: Math.ceil(total), processes: seen.size, started: first.startedMs }
}

// Keep PowerShell alive between samples. Query only numeric fields, never command lines.
const watchWindows = async (root: number, interval: number, observe: (rows: Row[]) => void): Promise<void> => {
    const shell = join(process.env.SystemRoot ?? "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe")
    const script = `
$ErrorActionPreference='Stop'
$target=[System.Diagnostics.Process]::GetProcessById(${String(root)})
$owner=[System.Diagnostics.Process]::GetProcessById(${String(process.pid)})
while (!$target.HasExited -and !$owner.HasExited) {
    $table=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,CreationDate
    $rows=foreach ($r in $table) {
        if ($r.CreationDate) { "$($r.ProcessId),$($r.ParentProcessId),$($r.WorkingSetSize),$($r.CreationDate.ToFileTimeUtc())" }
    }
    [Console]::WriteLine(($rows -join '|'))
    Start-Sleep -Milliseconds ${String(interval)}
}`
    let pending = ""
    await captureTool(shell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], process.cwd(), {
        streamOnly: true,
        onData: (chunk, stream) => {
            if (stream !== "stdout") return
            const lines = (pending + chunk.toString()).split("\n")
            pending = lines.pop() ?? ""
            for (const line of lines) {
                observe(line.trim().split("|").map((entry) => {
                    const fields = entry.split(",")
                    return { pid: Number(fields[0]), ppid: Number(fields[1]), workingSetMb: Number(fields[2]) / 1048576, startedMs: Number(fields[3]) / 10000 }
                }))
            }
        },
    })
}

/** A probe belongs to one governed run. No matching sample is an unknown peak. */
export const peakProbe = (interval = 250): { start: (root: number) => void; finish: () => { peak: number | undefined; samples: number; processes: number } } => {
    let samples = 0
    let peak: number | undefined
    let processes = 0
    let stopped = false
    let timer: NodeJS.Timeout | undefined
    const start = (root: number): void => {
        let identity: number | null = null
        const observe = (rows: Row[]): void => {
            if (stopped) return
            const sample = treeSample(root, rows)
            if (sample === undefined || !Number.isFinite(sample.mb) || sample.mb <= 0) return
            if (process.platform === "win32" && identity !== null && sample.started !== identity) return
            identity = sample.started
            samples++
            if (peak === undefined || sample.mb > peak) {
                peak = sample.mb
                processes = sample.processes
            }
        }
        if (process.platform === "win32") {
            void watchWindows(root, interval, observe).catch(() => undefined)
            return
        }
        const poll = async (): Promise<void> => {
            const rows = await listProcesses().catch(() => undefined)
            if (Array.isArray(rows)) observe(rows)
            if (!stopped) timer = setTimeout(() => { void poll() }, interval)
        }
        void poll()
    }
    return { start, finish: () => {
        stopped = true
        clearTimeout(timer)
        return { peak, samples, processes }
    } }
}
