import { join } from "node:path"
import { psTimeMs } from "./process-table.js"
import { captureTool } from "./exec.js"
import { setTimeout as sleep } from "node:timers/promises"

interface Row {
    readonly sampler?: boolean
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
        if (parent.sampler || seen.has(parent.pid)) continue
        seen.add(parent.pid)
        total += parent.workingSetMb
        for (const child of children.get(parent.pid) ?? []) {
            if (parent.startedMs !== null && child.startedMs !== null && child.startedMs < parent.startedMs) continue
            queue.push(child)
        }
    }
    return { mb: Math.ceil(total), processes: seen.size, started: first.startedMs }
}

// A named handle lets a parent observer exclude probes started by nested CLIs without reading command lines.
const watchWindows = async (signal: AbortSignal, interval: number, observe: Observer): Promise<void> => {
    const shell = join(process.env.SystemRoot ?? "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe")
    const script = `
$ErrorActionPreference='Stop'
$tag=[System.Threading.EventWaitHandle]::new($false, [System.Threading.EventResetMode]::ManualReset, "StarCi-Rss-$PID")
$owner=[System.Diagnostics.Process]::GetProcessById(${String(process.pid)})
while (!$owner.HasExited) {
    $table=Get-CimInstance Win32_Process -Property Name,ProcessId,ParentProcessId,WorkingSetSize,CreationDate
    $rows=foreach ($r in $table) {
        if ($r.ProcessId -eq $PID) { continue }
        if ($r.Name -eq 'powershell.exe') {
            $marker=$null
            if ([System.Threading.EventWaitHandle]::TryOpenExisting("StarCi-Rss-$($r.ProcessId)",[ref]$marker)) {
                $marker.Dispose()
                continue
            }
        }
        if ($r.CreationDate) { "$($r.ProcessId),$($r.ParentProcessId),$($r.WorkingSetSize),$($r.CreationDate.ToFileTimeUtc())" }
    }
    [Console]::WriteLine(($rows -join '|'))
    Start-Sleep -Milliseconds ${String(interval)}
}`
    let pending = ""
    await captureTool(shell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], process.cwd(), {
        streamOnly: true, helperSignal: signal,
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

type Observer = (rows: Row[]) => void

const watchPosix = async (signal: AbortSignal, interval: number, observe: Observer): Promise<void> => {
    while (!signal.aborted) {
        let helper: number | undefined
        const result = await captureTool("ps", ["-eo", "pid=,ppid=,rss=,etime="], process.cwd(), {
            helperSignal: signal, onSpawn: (pid) => { helper = pid },
        })
        if (result.exitCode !== 0) return
        const at = Date.now()
        observe(result.stdout.split("\n").map((line) => {
            const fields = line.trim().split(/\s+/u)
            const elapsed = psTimeMs(fields[3] ?? "")
            const pid = Number(fields[0])
            return { pid, ppid: Number(fields[1]), workingSetMb: Number(fields[2]) / 1024, startedMs: elapsed === null ? null : at - elapsed, sampler: pid === helper }
        }))
        await sleep(interval, undefined, { signal })
    }
}

type Watch = typeof watchWindows

/** Share one process table across all concurrent runs in this CLI. The last subscriber owns shutdown. */
export const sampleSource = (watch: Watch) => {
    const listeners = new Set<Observer>()
    let controller: AbortController | undefined
    return (interval: number, observe: Observer): (() => void) => {
        listeners.add(observe)
        if (!controller) {
            controller = new AbortController()
            const current = controller
            void watch(current.signal, interval, (rows) => {
                if (!current.signal.aborted) for (const listener of listeners) listener(rows)
            }).catch(() => undefined).finally(() => {
                if (controller === current) controller = undefined
            })
        }
        return () => {
            if (listeners.delete(observe) && !listeners.size) {
                controller?.abort()
                controller = undefined
            }
        }
    }
}

const subscribe = sampleSource(process.platform === "win32" ? watchWindows : watchPosix)
const rootScopes = new Set<() => void>()

/** Tree totals are simultaneous observations. Root-only RSS is a separate high-water mark. */
export const peakProbe = (interval = 250, source = subscribe): {
    start: (root: number) => void
    /** What the tree takes now; undefined before the first reading. */
    now: () => number | undefined
    finish: () => { peak: number | undefined; rootPeak?: number | undefined; samples: number; processes: number; shared?: boolean }
} => {
    let samples = 0
    let peak: number | undefined
    let last: number | undefined
    let rootPeak: number | undefined
    let processes = 0
    let unsubscribe: (() => void) | undefined
    let shared = false
    const overlap = (): void => { shared = true }
    const start = (root: number): void => {
        if (unsubscribe) return
        if (root === process.pid) {
            rootPeak = Math.ceil(process.memoryUsage.rss() / 1048576)
            rootScopes.add(overlap)
            if (rootScopes.size > 1) for (const mark of rootScopes) mark()
        }
        let identity: number | null = null
        unsubscribe = source(interval, (rows) => {
            const sample = treeSample(root, rows)
            if (sample === undefined || !Number.isFinite(sample.mb) || sample.mb <= 0) return
            if (process.platform === "win32" && identity !== null && sample.started !== identity) return
            identity = sample.started
            samples++
            last = sample.mb
            if (root === process.pid) {
                const rss = rows.find((row) => row.pid === root)?.workingSetMb
                if (rss !== undefined && rss > 0) rootPeak = Math.max(rootPeak ?? 0, Math.ceil(rss))
            }
            if (peak === undefined || sample.mb > peak) {
                peak = sample.mb
                processes = sample.processes
            }
        })
    }
    const finish = () => {
        unsubscribe?.()
        if (rootScopes.delete(overlap)) rootPeak = Math.max(rootPeak ?? 0, Math.ceil(process.memoryUsage.rss() / 1048576))
        if (shared) return { peak: undefined, samples: 0, processes: 0, shared, rootPeak: undefined }
        return { peak, samples, processes, ...(rootPeak === undefined ? {} : { rootPeak }) }
    }
    return { start, now: () => last, finish }
}
