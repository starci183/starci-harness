import { listProcesses } from "../../shared/process-table.js"
import { join } from "node:path"
import { memorySamples } from "../../shared/heavy/figure.js"
import { gb, heavyFloors, heavyRules } from "../../shared/heavy/host.js"
import { headOf, heavySlots, hostLoad } from "../../shared/heavy/pool.js"
import type { HeavySlot, HostLoad } from "../../shared/heavy/pool.js"
import { plannedMb } from "../../shared/heavy/rules.js"
import type { HeavyRules } from "../../shared/heavy/rules.js"
import { RUN_KINDS } from "../../shared/heavy/types.js"
import type { Kind } from "../../shared/heavy/types.js"
import { memoryHolders } from "../services/host-holders.js"
import type { Holders } from "../services/host-holders.js"
import { openExistingLedger, stateBase } from "../../shared/state/ledger.js"
import { openBusyRecords } from "../worktree/worktree-busy.js"
import { registeredRepositories } from "../state/registry.js"
import { captureTool } from "../../shared/exec.js"
import { formatTable } from "../../shared/output.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { treeSample } from "../../shared/peak-rss.js"

/** One heavy command as `host load` shows it: its slot row and the summed RSS of its child process tree. */
interface LoadRow extends HeavySlot {
    readonly rssMb: number | null
    /** How long a queued command has waited, in seconds; null for a running one. */
    readonly waitedSeconds: number | null
    /** Why a queued command is not admitted now ("free RAM 2.6 GB below reserve 4 GB"); null for a running one. */
    readonly why: string | null
}

interface LoadData {
    readonly memory: ReturnType<typeof memorySamples>
    readonly load: HostLoad
    /** Total host capacity in MiB. */
    readonly capacityMb: number
    /** What a command nothing measured is planned at, by kind, lightest first. */
    readonly weights: readonly { readonly kind: Kind; readonly weight: number }[]
    readonly running: readonly LoadRow[]
    readonly queue: readonly LoadRow[]
    /** Who holds the memory: the top processes by working set, managed (the harness's) or not, command lines clipped and redacted. */
    readonly holders: Holders
    /** On Windows, the CPU Defender's real-time scan burns and, past scannerCpuPercent of .config/heavy.yaml, the owner's exclusion command. */
    readonly scanner: Scanner | null
    /** The harness worktrees left held after their reap (core/worktree/worktree-busy.ts), each with who holds it and when gc retries. */
    readonly heldWorktrees: readonly HeldWorktree[]
}

/** One worktree whose removal stays busy: its repository, folder, attempt, next retry and holder. */
interface HeldWorktree {
    readonly repo: string
    readonly path: string
    readonly attempt: number
    readonly nextAt: string
    readonly holders: string
}

/** The open busy records of every registered project's ledger; a ledger that cannot be opened is skipped. */
const heldWorktrees = (): HeldWorktree[] =>
    registeredRepositories().flatMap((repo) => {
        try {
            const db = openExistingLedger(repo)
            if (db === undefined) return []
            try {
                return openBusyRecords(db).map((record) => ({ repo, path: record.path, attempt: record.attempt, nextAt: record.nextAt, holders: record.holders === "" ? record.detail : record.holders }))
            } finally {
                db.close()
            }
        } catch {
            return []
        }
    })

/**
 * Windows Defender's real-time scan as `host load` reads it: the CPU its engine (MsMpEng) burns, in percent of one core (300 is
 * three cores), and, past scannerCpuPercent of .config/heavy.yaml, the exact command the owner runs to exclude the harness's state and every
 * registered repository. The harness never runs it: security settings are the owner's.
 */
interface Scanner {
    readonly process: string
    readonly cpuPercent: number
    readonly burning: boolean
    readonly ownerCommand: string | null
}

const SCANNER = "MsMpEng"

/** The quoted single-string form PowerShell reads for a path. */
const psQuoted = (path: string): string => `'${path.replaceAll("'", "''")}'`

/** Reads Defender's engine CPU (two typeperf samples a second apart, the last one counts); null off Windows or when the counter cannot be read. */
const scannerLoad = async (rules: HeavyRules): Promise<Scanner | null> => {
    if (process.platform !== "win32") return null
    const typeperf = join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "typeperf.exe")
    const run = await captureTool(typeperf, [String.raw`\Process(${SCANNER})\% Processor Time`, "-si", "1", "-sc", "2"], process.cwd(), { timeoutMs: 15_000 }).catch(() => null)
    const samples = (run?.stdout ?? "").split("\n").flatMap((line) => {
        const value = /^"[^"]*","([\d.]+)"/.exec(line.trim())?.[1]
        return value === undefined ? [] : [Number(value)]
    })
    const last = samples.at(-1)
    if (last === undefined) return null
    const cpuPercent = Math.round(last)
    const burning = cpuPercent >= rules.scannerCpuPercent
    const paths = [stateBase(), ...registeredRepositories()]
    const ownerCommand = burning ? `Add-MpPreference -ExclusionPath ${[...new Set(paths)].map(psQuoted).join(",")}` : null
    return { process: SCANNER, cpuPercent, burning, ownerCommand }
}

/** A wait in seconds as minutes and hours ("1h45m", "12m", "40s"). */
const waited = (seconds: number): string => {
    if (seconds < 60) return `${String(seconds)}s`
    const minutes = Math.floor(seconds / 60)
    return minutes < 60 ? `${String(minutes)}m` : `${String(Math.floor(minutes / 60))}h${String(minutes % 60).padStart(2, "0")}m`
}

/** Why the head of the queue still waits: what admission says of it, or that nothing holds it. */
export const headTurn = (load: Pick<HostLoad, "admits" | "reason">): string => (!load.admits ? load.reason : "admitted at its next poll")

/** The line that names a server under a slot nobody has used for `idleMinutes`; undefined for one that works and for any other command. Pure. */
export const idleServer = (row: Pick<HeavySlot, "workedAt" | "label" | "pid" | "weight" | "cwd">, idleMinutes: number | undefined, nowMs: number): string | undefined => {
    if (row.workedAt === null || idleMinutes === undefined) return undefined
    const seconds = Math.round((nowMs - Date.parse(row.workedAt)) / 1000)
    if (seconds < idleMinutes * 60) return undefined
    return `idle server: ${row.label} (pid ${String(row.pid)}, ${row.cwd}) served nothing for ${waited(seconds)} and holds ${String(row.weight)} MiB and its slot; its lane can stop it`
}

/**
 * `starci host load`: the host's heavy-command semaphore as it stands: the load that admits, the slots in use, the queue with how
 * long each waited and why, each heavy child's memory, and who holds the host's memory (core/services/host-holders.ts).
 */
export const hostLoadVerb = defineVerb({
    path: ["host", "load"],
    summary: "show the host's heavy-command governor: the MiB budget, usage and initial demand of each kind, the disk floor when it holds, every running one with its child's pid and RSS, the queue with each wait and why, the harness worktrees left held after their reap with who holds each, who holds the memory (managed or not), and on Windows a Defender scan burning CPU with the owner's exclusion command",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/host-load",
    flags: {},
    run: async () => {
        const rules = heavyRules()
        const load = hostLoad(rules)
        const slots = heavySlots(rules)
        const listed = await listProcesses()
        const holders = await memoryHolders(slots, 12, listed)
        const nowMs = Date.now()
        const head = headOf(slots)
        const rows = slots.map((slot): LoadRow => {
            const queued = slot.state === "waiting"
            // `load` is judged for the head with the memory that is free now; the caps and floors alone do not say whether it starts.
            const turn = slot === head ? headTurn(load) : `waits its turn behind ${head?.label ?? "the head of the queue"}`
            return {
                ...slot,
                rssMb: slot.childPid === null || typeof listed === "string" ? null : (treeSample(slot.childPid, listed)?.mb ?? null),
                waitedSeconds: queued ? Math.max(0, Math.round((nowMs - Date.parse(slot.at)) / 1000)) : null,
                why: queued ? (slot === head ? turn : [...heavyFloors(rules, slot.cwd), turn].join("; ")) : null,
            }
        })
        const scanner = await scannerLoad(rules)
        const held = heldWorktrees()
        const weights = RUN_KINDS.map((kind) => ({ kind, weight: plannedMb(rules, kind) })).toSorted((left, right) => left.weight - right.weight)
        const data: LoadData = { memory: memorySamples(), load, capacityMb: load.cap, weights, running: rows.filter((row) => row.state === "running"), queue: rows.filter((row) => row.state === "waiting"), holders, scanner, heldWorktrees: held }
        const heldTable = held.length === 0 ? [] : [`held worktrees (${String(held.length)}), retried by worktree gc:`, formatTable([["WORKTREE", "ATTEMPT", "RETRY", "HELD BY"], ...held.map((one) => [one.path, String(one.attempt), one.nextAt, one.holders])])]
        const runningTable = data.running.length === 0 ? [`running (0): none`] : [`running (${String(data.running.length)}):`, formatTable([["KIND", "MiB", "LABEL", "PID", "CHILD", "TREE MiB", "SINCE"], ...data.running.map((row) => [row.smoke ? `${row.kind} smoke` : row.kind, String(row.weight), row.label, String(row.pid), row.childPid === null ? "-" : String(row.childPid), row.rssMb === null ? "-" : String(row.rssMb), row.at])])]
        const idleTable = data.running.flatMap((row) => idleServer(row, rules.server.idleMinutes, nowMs) ?? [])
        const queueTable = data.queue.length === 0 ? [`queue (0): none`] : [`queue (${String(data.queue.length)}):`, formatTable([["KIND", "MiB", "LABEL", "PID", "WAITED", "WHY"], ...data.queue.map((row) => [row.kind, String(row.weight), row.label, String(row.pid), waited(row.waitedSeconds ?? 0), row.why ?? "-"])])]
        const groupsSuffix = holders.unmanagedGroups === "" ? "" : ` (${holders.unmanagedGroups})`
        const holderLines =
            holders.unreadable === null
                ? [
                      `who holds memory (${String(holders.processes)} processes): managed ${gb(holders.managedMb)}, unmanaged ${gb(holders.unmanagedMb)}${groupsSuffix}`,
                      formatTable([["PID", "NAME", "WS MB", "MANAGED", "GROUP", "COMMAND"], ...holders.top.map((item) => [String(item.pid), item.name, String(item.workingSetMb), item.managed ? "managed" : "unmanaged", item.group, item.command])]),
                  ]
                : [`who holds memory: unknown, the process table could not be read (${holders.unreadable})`]
        const message = [
            `heavy commands: ${String(load.running)} running, ${load.reason}, ${String(load.free)} MiB free now; ${String(load.cores.used)} of ${String(load.cores.cap)} cores booked; free RAM ${String(load.freeMb)} MB`,
            `default MiB for commands in this folder: ${weights.map((one) => `${one.kind} ${String(one.weight)}`).join(", ")}`,
            ...runningTable,
            ...idleTable,
            ...queueTable,
            ...(data.memory.length === 0 ? [] : ["Recent memory estimates and process tree and container peaks (MiB)", formatTable([["KIND", "FOLDER", "EST", "RESERVED", "NEXT", "PEAK", "DELTA %", "SOURCE", "SCOPE", "HOST TREE", "HOST SAMPLES", "PIDS AT HOST PEAK", "EXIT"], ...data.memory.map((row) => [row.kind, row.folder, String(row.estimateMb), String(row.reservedMb), String(row.nextMb ?? "-"), String(row.peakMb ?? "-"), String(row.deltaPercent ?? "-"), row.measurement ?? "-", row.scope ?? "-", String(row.hostTreeMb ?? "-"), String(row.samples ?? "-"), String(row.processesAtPeak ?? "-"), String(row.exitCode ?? "-")])])]),
            ...heldTable,
            ...holderLines,
            ...(scanner?.ownerCommand == null
                ? []
                : [
                      `Windows Defender real-time scanning (${scanner.process}) burns ${String(scanner.cpuPercent)}% CPU (of one core; scannerCpuPercent ${String(rules.scannerCpuPercent)}). Security settings are the owner's, so starci never changes them; the owner may exclude the harness state and the repositories, in an elevated PowerShell:`,
                      `  ${scanner.ownerCommand}`,
                  ]),
        ]
        return { data, message: message.join("\n") }
    },
})
