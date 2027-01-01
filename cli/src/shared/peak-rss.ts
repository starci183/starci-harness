import { psTimeMs } from "./process-table.js"
import { captureTool } from "./exec.js"
import { readHost } from "./host-reader.js"

interface Row {
    readonly sampler?: boolean
    readonly pid: number
    readonly ppid: number
    readonly startedMs: number | null
    readonly workingSetMb: number
    /** The processor time it has used so far, in ms; absent where the table does not say. */
    readonly cpuMs?: number | null
}

/** The processes of the tree of `root`, itself first; empty when it is not in the table. */
export const treeOf = <R extends Row>(root: number, rows: readonly R[]): R[] => {
    const children = new Map<number, R[]>()
    const first = rows.find((row) => row.pid === root)
    if (first === undefined) return []
    for (const row of rows) {
        const group = children.get(row.ppid) ?? []
        group.push(row)
        children.set(row.ppid, group)
    }
    const seen = new Set<number>()
    const tree: R[] = []
    const queue = [first]
    for (const parent of queue) {
        if (parent.sampler || seen.has(parent.pid)) continue
        seen.add(parent.pid)
        tree.push(parent)
        for (const child of children.get(parent.pid) ?? []) {
            if (parent.startedMs !== null && child.startedMs !== null && child.startedMs < parent.startedMs) continue
            queue.push(child)
        }
    }
    return tree
}

/** Sum only contemporaneous RSS. Shared mappings may be counted in several processes. */
export const treeSample = (root: number, rows: readonly Row[]): { mb: number; processes: number; started: number | null } | undefined => {
    const tree = treeOf(root, rows)
    return tree[0] === undefined ? undefined : { mb: Math.ceil(tree.reduce((sum, row) => sum + row.workingSetMb, 0)), processes: tree.length, started: tree[0].startedMs }
}

type Rows = readonly Row[]
type Observer = (rows: Rows) => void

/** The table of a POSIX host; the `ps` that reads it is no part of what it measures. */
const readPosix = async (): Promise<Rows | undefined> => {
    let helper: number | undefined
    const result = await captureTool("ps", ["-eo", "pid=,ppid=,rss=,etime=,time="], process.cwd(), { onSpawn: (pid) => { helper = pid } })
    if (result.exitCode !== 0) return undefined
    const at = Date.now()
    return result.stdout.split("\n").map((line) => {
        const fields = line.trim().split(/\s+/u)
        const elapsed = psTimeMs(fields[3] ?? "")
        const pid = Number(fields[0])
        return { pid, ppid: Number(fields[1]), workingSetMb: Number(fields[2]) / 1024, startedMs: elapsed === null ? null : at - elapsed, cpuMs: psTimeMs(fields[4] ?? ""), sampler: pid === helper }
    })
}

/** When a command that just started is read besides, in ms: one that ends before the first interval is over is measured too. */
const EARLY_MS = [1000, 2500]

/** Readings of the process table, handed to all who watch at once: a watch is ended by what it returns. */
export interface SampleSource {
    (intervalMs: number, observe: Observer): () => void
    /** Takes a reading now; false when the host gave none. */
    readonly look: () => Promise<boolean>
}

/** One reading for all concurrent runs in this CLI, every `intervalMs` while anyone observes, and one more for whoever asks to `look`. The timers never hold the process. */
export const sampleSource = (read: () => Promise<Rows | undefined>): SampleSource => {
    const observers = new Set<Observer>()
    let timer: NodeJS.Timeout | undefined
    const look = async (): Promise<boolean> => {
        // A reading that fails is left out: the next one comes.
        const rows = await read().catch(() => undefined)
        if (rows === undefined) return false
        for (const observe of observers) observe(rows)
        return true
    }
    const take = (): void => { void look() }
    const watch = (intervalMs: number, observe: Observer): (() => void) => {
        observers.add(observe)
        take()
        const early = EARLY_MS.filter((ms) => ms < intervalMs).map((ms) => setTimeout(take, ms).unref())
        timer ??= setInterval(take, intervalMs).unref()
        return () => {
            for (const timeout of early) clearTimeout(timeout)
            observers.delete(observe)
            if (observers.size > 0) return
            clearInterval(timer)
            timer = undefined
        }
    }
    return Object.assign(watch, { look })
}

const subscribe = sampleSource(process.platform === "win32" ? async () => (await readHost())?.rows : readPosix)
const rootScopes = new Set<() => void>()

/** What a process counts as that was not in the last reading, in ms of processor time: to have started one is work, however little it used by then. */
const STARTED_MS = 100

/** Tree totals are simultaneous observations. Root-only RSS is a separate high-water mark. */
export const peakProbe = (intervalMs: number, source = subscribe): {
    start: (root: number) => void
    /** What the tree takes now; undefined before the first reading. */
    now: () => number | undefined
    /** The processor time the tree was seen to use so far, in ms, each process it started since counted as `STARTED_MS` at least. */
    work: () => number
    /** Takes a reading now, for one that cannot wait for the next; false when the host gave none. */
    look: () => Promise<boolean>
    finish: () => { peak: number | undefined; rootPeak?: number | undefined; samples: number; processes: number; shared?: boolean }
} => {
    let samples = 0
    let peak: number | undefined
    let last: number | undefined
    let rootPeak: number | undefined
    let processes = 0
    let work = 0
    let cpu = new Map<number, number>()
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
        unsubscribe = source(intervalMs, (rows) => {
            const tree = treeOf(root, rows)
            const sample = treeSample(root, tree)
            if (sample === undefined || !Number.isFinite(sample.mb) || sample.mb <= 0) return
            if (process.platform === "win32" && identity !== null && sample.started !== identity) return
            identity = sample.started
            samples++
            last = sample.mb
            const seen = new Map(tree.flatMap((row) => (typeof row.cpuMs === "number" ? [[row.pid, row.cpuMs] as const] : [])))
            for (const [pid, ms] of seen) {
                const before = cpu.get(pid)
                // Less than before is another process of the same pid.
                work += before === undefined || ms < before ? Math.max(STARTED_MS, ms) : ms - before
            }
            cpu = seen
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
    return { start, now: () => last, work: () => work, look: source.look, finish }
}
