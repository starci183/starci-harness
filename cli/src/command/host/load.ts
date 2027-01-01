import { existsSync } from "node:fs"
import { availableParallelism, cpus, freemem, totalmem } from "node:os"
import { basename, dirname, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { Refusal } from "../../shared/errors.js"
import { freeDiskMb } from "../../shared/free-disk.js"
import { listProcesses } from "../../shared/process-table.js"
import type { HostProcess } from "../../shared/process-table.js"
import { readCore } from "../../shared/state/store.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"

/** An unfinished run of the table `runs`, with the two processes its row names. */
export interface OpenRun {
    readonly id: string
    readonly label: string
    readonly processes: readonly { readonly pid: number; readonly startedMs: number }[]
}

/** What one command in one worktree uses. */
export interface Load {
    /** The repository or worktree its processes work in; null outside of one. */
    readonly worktree: string | null
    /** The label of the run that owns it, else the program. */
    readonly command: string
    /** The run that owns it, for `starci lane kill`; null when none does. */
    readonly run: string | null
    readonly processes: number
    /** How many cores it kept busy between the two readings. */
    readonly cores: number
    readonly memoryMb: number
}

/** The whole computer: its first line. */
export interface HostLoad {
    readonly busyPercent: number
    readonly cores: number
    readonly freeMemoryMb: number
    readonly memoryMb: number
    readonly freeDiskMb: number | null
    /** What it has run short of; empty when a slow command has another cause. */
    readonly short: readonly ("processor" | "memory")[]
    readonly loads: readonly Load[]
}

/** How far the start a row recorded may lie from the one the host tells, and still name the same process. */
const SAME_START_MS = 2000
const MB = 1_048_576

/** The program a process runs: the script of a node, else its own name. Pure. */
export const programOf = ({ name, commandLine }: Pick<HostProcess, "name" | "commandLine">): string => {
    // Linux names a process after its main thread, which node calls MainThread.
    const own = basename(name.replaceAll("\\", "/")).replace(/\.exe$/iu, "").replace(/^(?:node-)?MainThread$/u, "node")
    if (own !== "node") return own === "" ? "unknown" : own
    const words = [...commandLine.matchAll(/"([^"]*)"|(\S+)/gu)].slice(1).map((word) => (word[1] ?? word[2] ?? "").replaceAll("\\", "/"))
    const script = words.find((word) => /\.[cm]?[jt]s$/u.test(word) && !word.startsWith("-"))
    if (script === undefined) return own
    const pack = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//u.exec(script)?.[1]
    return `node ${pack ?? script.split("/").slice(-2).join("/")}`
}

/** The unfinished run a process belongs to: that of the nearest process above it, itself first, a row names. Pure. */
const runOf = (process: HostProcess, table: ReadonlyMap<number, HostProcess>, runs: ReadonlyMap<number, { readonly run: OpenRun; readonly startedMs: number }>): OpenRun | undefined => {
    const seen = new Set<number>()
    for (let at: HostProcess | undefined = process; at !== undefined && !seen.has(at.pid); ) {
        seen.add(at.pid)
        const row = runs.get(at.pid)
        if (row !== undefined && at.startedMs !== null && Math.abs(at.startedMs - row.startedMs) <= SAME_START_MS) return row.run
        const parent = table.get(at.ppid)
        // A parent that started later is another process of the same pid.
        if (parent?.startedMs != null && at.startedMs !== null && parent.startedMs > at.startedMs) return undefined
        at = parent
    }
    return undefined
}

/**
 * What each command in each worktree used between two readings `elapsedMs` apart, the heaviest first: by processor, then by memory. A process that started in between
 * counts with all it used; one that ended in between is not seen. Pure.
 */
export const loadsOf = (before: readonly HostProcess[], after: readonly HostProcess[], given: { readonly elapsedMs: number; readonly runs: readonly OpenRun[]; readonly worktreeOf: (cwd: string) => string | null }): Load[] => {
    const earlier = new Map(before.map((row) => [row.pid, row]))
    const table = new Map(after.map((row) => [row.pid, row]))
    const runs = new Map(given.runs.flatMap((run) => run.processes.map(({ pid, startedMs }) => [pid, { run, startedMs }] as const)))
    const groups = new Map<string, Load>()
    for (const row of after) {
        // The idle process of Windows is the processor at rest.
        if (row.pid === 0) continue
        const last = earlier.get(row.pid)
        const used = (row.cpuMs ?? 0) - (last?.startedMs === row.startedMs ? (last.cpuMs ?? 0) : 0)
        const run = runOf(row, table, runs)
        const worktree = row.cwd === null ? null : given.worktreeOf(row.cwd)
        const command = run?.label ?? programOf(row)
        const key = JSON.stringify([worktree, command, run?.id])
        const sum = groups.get(key) ?? { worktree, command, run: run?.id ?? null, processes: 0, cores: 0, memoryMb: 0 }
        groups.set(key, { ...sum, processes: sum.processes + 1, cores: sum.cores + Math.max(0, used) / given.elapsedMs, memoryMb: sum.memoryMb + (row.memoryBytes ?? 0) / MB })
    }
    return [...groups.values()].sort((a, b) => Math.round(b.cores * 10) - Math.round(a.cores * 10) || b.memoryMb - a.memoryMb)
}

/** The nearest folder from `cwd` up that is a repository or a worktree, asked once for each folder. */
const worktreeFinder = (): ((cwd: string) => string | null) => {
    const known = new Map<string, string | null>()
    const find = (folder: string): string | null => {
        const told = known.get(folder)
        if (told !== undefined) return told
        const up = dirname(folder)
        const found = existsSync(join(folder, ".git")) ? folder.replaceAll("\\", "/").replace(/\/$/u, "") : up === folder ? null : find(up)
        known.set(folder, found)
        return found
    }
    return find
}

const openRuns = (): OpenRun[] =>
    readCore((db) => db.prepare("SELECT id, label, pid, pid_start, child_pid, child_start FROM runs WHERE state IN ('queued', 'running')").all(), []).map((row) => ({
        id: String(row.id),
        label: String(row.label),
        processes: [
            { pid: Number(row.pid), startedMs: Date.parse(String(row.pid_start)) },
            ...(row.child_pid === null ? [] : [{ pid: Number(row.child_pid), startedMs: Date.parse(String(row.child_start)) }]),
        ],
    }))

const ticks = (): { readonly idle: number; readonly all: number } =>
    cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, all: sum.all + times.user + times.nice + times.sys + times.irq + times.idle }), { idle: 0, all: 0 })

const read = async (withCwd: boolean): Promise<readonly HostProcess[]> => {
    const rows = await listProcesses(withCwd)
    if (typeof rows === "string") throw new Refusal("HOST_LOAD_UNREAD", `the processes of this computer could not be read: ${rows}`)
    return rows
}

const WATCH_MS = 3000
/** How many worktrees the message names, and how many commands of each; `--json` has them all. */
const SHOWN = 12
const SHOWN_COMMANDS = 3
/** A command that does nothing is named only when it holds this much. */
const IDLE_MB = 512
const LABEL_CHARS = 90

const gb = (mb: number): string => `${(mb / 1024).toFixed(1)} GB`

const amounts = ({ cores, memoryMb, processes }: Pick<Load, "cores" | "memoryMb" | "processes">): string =>
    `${cores.toFixed(1).padStart(5)} cores ${gb(memoryMb).padStart(8)} ${String(processes).padStart(4)} processes`

/** The commands of each worktree with what they use together, the heaviest worktree first; each keeps the order of its commands. Pure. */
const byWorktree = (loads: readonly Load[]): { readonly worktree: string | null; readonly cores: number; readonly memoryMb: number; readonly processes: number; readonly commands: readonly Load[] }[] => {
    const groups = new Map<string | null, Load[]>()
    for (const load of loads) groups.set(load.worktree, [...(groups.get(load.worktree) ?? []), load])
    const sum = (commands: readonly Load[], of: "cores" | "memoryMb" | "processes"): number => commands.reduce((all, load) => all + load[of], 0)
    return [...groups]
        .map(([worktree, commands]) => ({ worktree, commands, cores: sum(commands, "cores"), memoryMb: sum(commands, "memoryMb"), processes: sum(commands, "processes") }))
        .sort((a, b) => Math.round(b.cores * 10) - Math.round(a.cores * 10) || b.memoryMb - a.memoryMb)
}

/** From here on a command waits for the others: the processor is taken, or the memory goes to the disk. */
const FULL_PROCESSOR_PERCENT = 95
const FULL_MEMORY_SHARE = 0.05

/** What the computer has run short of. Pure. */
export const shortOf = ({ busyPercent, freeMemoryMb, memoryMb }: Pick<HostLoad, "busyPercent" | "freeMemoryMb" | "memoryMb">): HostLoad["short"] => [
    ...(busyPercent >= FULL_PROCESSOR_PERCENT ? (["processor"] as const) : []),
    ...(freeMemoryMb < memoryMb * FULL_MEMORY_SHARE ? (["memory"] as const) : []),
]

/** What the command prints. Pure. */
export const describeLoad = (load: HostLoad): string => {
    const disk = load.freeDiskMb === null ? "disk not read" : `disk ${gb(load.freeDiskMb)} free`
    const lines = byWorktree(load.loads).slice(0, SHOWN).flatMap((group) => [
        `${amounts(group)}  ${group.worktree ?? "outside a repository"}`,
        ...group.commands.filter(({ cores, memoryMb }) => cores >= 0.05 || memoryMb >= IDLE_MB).slice(0, SHOWN_COMMANDS).map((one) => {
            const label = one.command.length > LABEL_CHARS ? `${one.command.slice(0, LABEL_CHARS)}…` : one.command
            return `    ${amounts(one)}  ${label}${one.run === null ? "" : `  (run ${one.run.slice(0, 8)})`}`
        }),
    ])
    // What no process of the second reading has used went to short ones that started or ended in between.
    const gone = (load.busyPercent / 100) * load.cores - load.loads.reduce((all, { cores }) => all + cores, 0)
    if (gone >= 1) lines.push(`${gone.toFixed(1).padStart(5)} cores by processes that ended meanwhile: many short commands one after another`)
    return [`processor ${String(load.busyPercent)}% of ${String(load.cores)} cores, memory ${gb(load.freeMemoryMb)} free of ${gb(load.memoryMb)}, ${disk}`, ...lines, load.short.length === 0 ? "green: a slow command has another cause than this computer" : `red: this computer has no ${load.short.join(" and no ")} left; the first lines say who has it`].join("\n")
}

/** `starci host load`: what keeps this computer busy now. It reads twice, ends nothing and keeps nothing. */
export const hostLoadVerb = defineVerb({
    path: ["host", "load"],
    summary: "whether this computer is out of processor or memory now, and who has it: the cores and the memory of each command in each worktree, the heaviest first, with the run that owns it",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/host-load",
    flags: {},
    run: async (context): Promise<VerbResult<HostLoad>> => {
        const before = await read(false)
        const from = ticks()
        const start = performance.now()
        await sleep(WATCH_MS)
        const after = await read(true)
        const to = ticks()
        const loads = loadsOf(before, after, { elapsedMs: performance.now() - start, runs: openRuns(), worktreeOf: worktreeFinder() })
        const whole = {
            busyPercent: Math.round(100 * (1 - (to.idle - from.idle) / Math.max(1, to.all - from.all))),
            freeMemoryMb: Math.round(freemem() / MB),
            memoryMb: Math.round(totalmem() / MB),
        }
        const data: HostLoad = {
            ...whole,
            cores: availableParallelism(),
            short: shortOf(whole),
            freeDiskMb: freeDiskMb(context.cwd),
            loads,
        }
        return { data, message: describeLoad(data), exitCode: data.short.length === 0 ? 0 : 1 }
    },
})
