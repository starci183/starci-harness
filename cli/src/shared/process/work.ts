import { captureTool } from "../exec.js"
import { readHost } from "../host-reader.js"
import { psTimeMs } from "../process-table.js"

/** The processor time of a process tree, by which the watch over a child (deadline.ts) tells work from waiting. Node cannot ask for another process's, so the table of the host is read. */

/** What a reading says of one process. */
interface Row {
    readonly pid: number
    readonly ppid: number
    readonly startedMs: number | null
    /** The processor time it has used so far, in ms; null where the table does not say. */
    readonly cpuMs: number | null
}

/** The processes of the tree of `root`, itself first; empty when it is not in the table. */
export const treeOf = <R extends Pick<Row, "pid" | "ppid" | "startedMs">>(root: number, rows: readonly R[]): R[] => {
    const first = rows.find((row) => row.pid === root)
    if (first === undefined) return []
    const children = Map.groupBy(rows, (row) => row.ppid)
    const seen = new Set<number>()
    const tree: R[] = []
    const queue = [first]
    for (const parent of queue) {
        if (seen.has(parent.pid)) continue
        seen.add(parent.pid)
        tree.push(parent)
        for (const child of children.get(parent.pid) ?? []) {
            // One that started before its parent belongs to an earlier process of the same pid.
            if (parent.startedMs !== null && child.startedMs !== null && child.startedMs < parent.startedMs) continue
            queue.push(child)
        }
    }
    return tree
}

const readPosix = async (): Promise<readonly Row[] | undefined> => {
    const result = await captureTool("ps", ["-eo", "pid=,ppid=,etime=,time="], process.cwd())
    if (result.exitCode !== 0) return undefined
    const at = Date.now()
    return result.stdout.split("\n").map((line) => {
        const fields = line.trim().split(/\s+/u)
        const elapsed = psTimeMs(fields[2] ?? "")
        return { pid: Number(fields[0]), ppid: Number(fields[1]), startedMs: elapsed === null ? null : at - elapsed, cpuMs: psTimeMs(fields[3] ?? "") }
    })
}

/** The process table now; undefined when the host gave none. */
export type ReadTable = () => Promise<readonly Row[] | undefined>

const readTable: ReadTable = process.platform === "win32" ? async () => (await readHost())?.rows : readPosix

/** What a process counts as that was not in the last reading, in ms of processor time: to have started one is work, however little it used by then. */
const STARTED_MS = 100

/** Reads the table and gives the processor time the tree of one process was seen to use so far, in ms; undefined when the host gave no reading. */
export type WorkMeter = () => Promise<number | undefined>

/** The meter of the tree of `root`, each process it started since the last reading counted as `STARTED_MS` at least. */
export const workMeter = (root: number, read: ReadTable = readTable): WorkMeter => {
    let work = 0
    let before = new Map<number, number>()
    return async () => {
        const rows = await read().catch(() => undefined)
        if (rows === undefined) return undefined
        const now = new Map(treeOf(root, rows).flatMap((row) => (row.cpuMs === null ? [] : [[row.pid, row.cpuMs] as const])))
        for (const [pid, ms] of now) {
            const last = before.get(pid)
            // Less than before is another process of the same pid.
            work += last === undefined || ms < last ? Math.max(STARTED_MS, ms) : ms - last
        }
        before = now
        return work
    }
}
