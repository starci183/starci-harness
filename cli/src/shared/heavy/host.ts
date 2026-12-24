import { readFileSync, statfsSync } from "node:fs"
import { availableParallelism, freemem, totalmem } from "node:os"
import { dirname, join, posix } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { captureTool, captureToolSync } from "../exec.js"
import { bootMs, selfStartMs } from "../process-start.js"
import { processStarts } from "../process-table.js"
import { corePath, projectIdFor } from "../state/ledger.js"
import { withCore } from "../state/store.js"
import type { LedgerHost } from "./ledger.js"
import { heavyDefaults, parseHeavyRules } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import type { Kind, RunProcess } from "./types.js"

/**
 * What heavy work reads of the host it runs on: its free RAM, its cgroup, the free commit of Windows and the free disk; and the two things only the CLI can
 * hand in, the merged rules and the guard of a worktree being removed (`connectHeavy`). Nothing of shared/ imports core/.
 */

/** How long one reading of the host's free commit serves, in ms: its CIM query takes about half a second. */
const COMMIT_READING_MS = 2000

let commitReading: { readonly atMs: number; readonly mb: number | null } | undefined

let allocatedPageMb = 0
/** Pagefile allocation from the latest successful Windows sample. */
export const pageFileMb = (): number => allocatedPageMb

/** What the cgroups of this process leave it, in MiB. */
export interface CgroupMemory {
    /** The least limit of its own and every visible ancestor's group. */
    readonly limitMb: number
    /** What is left under the tightest of them now, the file cache the kernel gives back on demand counted as free. */
    readonly roomMb: number
}

/**
 * The memory limits of the cgroups this process runs in (v2), null where none is set or readable. A pod or a job container says its size here and nowhere else:
 * its `totalmem` is the node's. A systemd user slice can throttle several runners together even when each service reports no limit, so every ancestor counts.
 */
export const cgroupMemory = (read: (file: string) => string = (file) => readFileSync(file, "utf8")): CgroupMemory | null => {
    const value = (file: string): string => {
        try {
            return read(file).trim()
        } catch {
            // A container may expose only part of the hierarchy. Keep checking the visible ancestors.
            return ""
        }
    }
    const group = /^0::(\/.*)$/mu.exec(value("/proc/self/cgroup"))?.[1]
    if (!group || group.split("/").includes("..")) return null
    const root = "/sys/fs/cgroup"
    let limitMb = Infinity
    let roomMb = Infinity
    for (let dir = posix.join(root, group); dir.startsWith(root); dir = posix.dirname(dir)) {
        const current = value(posix.join(dir, "memory.current"))
        if (!/^\d+$/u.test(current)) continue
        const cache = Number(/^inactive_file (\d+)$/mu.exec(value(posix.join(dir, "memory.stat")))?.[1] ?? 0)
        const taken = Math.max(0, Number(current) - cache)
        for (const name of ["memory.high", "memory.max"]) {
            const bound = value(posix.join(dir, name))
            if (!/^\d+$/u.test(bound)) continue
            limitMb = Math.min(limitMb, Math.floor(Number(bound) / 1_048_576))
            roomMb = Math.min(roomMb, Math.floor(Math.max(0, Number(bound) - taken) / 1_048_576))
        }
    }
    return limitMb === Infinity ? null : { limitMb, roomMb }
}

const commitShell = (): string => join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
const COMMIT_QUERY = ["-NoProfile", "-NonInteractive", "-Command", "$os = Get-CimInstance Win32_OperatingSystem -Property FreeVirtualMemory; $pages = (Get-CimInstance Win32_PageFileUsage | Measure-Object AllocatedBaseSize -Sum).Sum; [Console]::Out.Write(('{0},{1}' -f $os.FreeVirtualMemory,$pages))"]

/** Keeps one answer of the commit query as the reading of the next COMMIT_READING_MS. */
const keepReading = (run: { readonly exitCode: number; readonly stdout: string }): number | null => {
    const [free, pages] = run.stdout.trim().split(",")
    const kb = Number(free)
    allocatedPageMb = run.exitCode === 0 && Number.isSafeInteger(Number(pages)) && Number(pages) > 0 ? Number(pages) : 0
    commitReading = { atMs: Date.now(), mb: run.exitCode === 0 && Number.isFinite(kb) && kb > 0 ? Math.floor(kb / 1024) : null }
    return commitReading.mb
}

/**
 * The commit charge the host can still give, in MB, on Windows (Win32_OperatingSystem FreeVirtualMemory): a process that cannot commit its memory
 * fails to start (STATUS_COMMITMENT_LIMIT, exit 3221225773) or dies in its first fork however much RAM is free, and on a host whose processes commit
 * more than they touch the free commit runs gigabytes under the free RAM. Null elsewhere (the kernel overcommits) and when the query fails.
 */
export const freeCommitMb = (): number | null => {
    if (process.platform !== "win32") return null
    if (commitReading !== undefined && Date.now() - commitReading.atMs < COMMIT_READING_MS) return commitReading.mb
    return keepReading(captureToolSync(commitShell(), COMMIT_QUERY, process.cwd(), 10_000))
}

/**
 * `freeCommitMb` without blocking: what a running command is watched with (a smoke's commit floor, smoke.ts), since the query takes a third of a
 * second that a synchronous read would take from the output the CLI collects. Null where `freeCommitMb` is.
 */
export const readCommitMb = async (): Promise<number | null> => {
    if (process.platform !== "win32") return null
    if (commitReading !== undefined && Date.now() - commitReading.atMs < COMMIT_READING_MS) return commitReading.mb
    return keepReading(await captureTool(commitShell(), COMMIT_QUERY, process.cwd(), { timeoutMs: 10_000 }).catch(() => ({ exitCode: 1, stdout: "" })))
}

/** The free space of the drive holding `path`, in MB, as this user may use it; null when the drive cannot be read. */
export const freeDiskMb = (path: string): number | null => {
    try {
        const stats = statfsSync(path)
        return Math.floor((stats.bavail * stats.bsize) / 1_048_576)
    } catch {
        return null
    }
}

/** The floor as configured: the free space a heavy command's drive keeps. */
export interface FloorRules {
    readonly diskFloorMb: number
    /** Where the floor is set, as the queue line names it (default: diskFloorMb of .config/heavy.yaml). */
    readonly source?: string | undefined
}

/** One reading of the host the floor is judged on. */
export interface FloorReading {
    readonly diskMb: number | null
    /** The folder whose drive was read. */
    readonly disk: string
}

/** Reads the free space of `path`'s drive now. */
export const readFloors = (path: string): FloorReading => ({ diskMb: freeDiskMb(path), disk: path })

/** Megabytes as gigabytes with one decimal ("2.6 GB"), the unit every reason to hold speaks in. */
export const gb = (mb: number): string => `${(mb / 1024).toFixed(1).replace(/\.0$/, "")} GB`

const floorName = (rules: FloorRules): string => {
    const source = rules.source ?? "diskFloorMb (.config/heavy.yaml)"
    const split = source.indexOf(" ")
    return split < 0 ? `${source} ${gb(rules.diskFloorMb)}` : `${source.slice(0, split)} ${gb(rules.diskFloorMb)}${source.slice(split)}`
}

/** The floor a reading is under, as the clause a queue line names; empty when the drive has room or cannot be read. Pure. */
export const floorsHeld = (rules: FloorRules, reading: FloorReading): string[] =>
    reading.diskMb !== null && reading.diskMb < rules.diskFloorMb ? [`free disk ${gb(reading.diskMb)} on the drive of ${reading.disk} is under ${floorName(rules)}`] : []

/**
 * The commit floor (`commitFloorMb`), as the clause a queue line names; empty when the host has room or reports no free commit (null: not
 * Windows, or the query failed). A command of `needMb` planned memory is held while `commitMb - rampingMb - needMb` is under the floor, where
 * `rampingMb` is the planned memory of the commands admitted in the last `commitRampSeconds`, which the reading does not show yet: six npm installs
 * admitted at once on a host with 6 GB of free commit left the next process unable to start (STATUS_COMMITMENT_LIMIT, 0xC000012D). Pure.
 */
export const commitFloorHeld = (commitMb: number | null, floorMb: number, needMb: number, rampingMb = 0): string[] => {
    if (commitMb === null || floorMb <= 0) return []
    const left = commitMb - rampingMb - needMb
    if (left >= floorMb) return []
    const ramp = rampingMb > 0 ? `, ${gb(rampingMb)} promised to commands just admitted` : ""
    return [`free commit ${gb(commitMb)}${ramp}, less the ${gb(needMb)} this command plans, leaves ${gb(Math.max(0, left))}: under commitFloorMb ${gb(floorMb)} (.config/heavy.yaml)`]
}

/** The memory free for heavy commands, in MB: the free RAM, and on Windows never more than the free commit (`freeCommitMb`). */
export const hostFreeMb = (): number => {
    const ram = Math.floor(Math.min(freemem(), process.availableMemory()) / 1_048_576)
    const commit = freeCommitMb()
    return commit === null ? ram : Math.min(ram, commit)
}

/** What the CLI hands in once, at its start. */
export interface HeavyPorts {
    /** The merged rules, read again at every call: a limit the owner changes reaches a command already in the queue. */
    readonly rules: () => HeavyRules
    /** Refuses a command that must not start in `cwd` (a worktree `lane remove` is unlinking). */
    readonly guard: (kind: Kind, cwd: string) => void
    /** Under `--json` the console says nothing. */
    readonly silent: () => boolean
}

const shipped = parseHeavyRules(heavyDefaults)
let ports: HeavyPorts = { rules: () => shipped, guard: () => undefined, silent: () => false }

/** Hands in the CLI's rules and guard. Until then the defaults a machine of any size can run with stand. */
export const connectHeavy = (given: Partial<HeavyPorts>): void => {
    ports = { ...ports, ...given }
}

/** The ports in force. */
export const heavyPorts = (): HeavyPorts => ports

let last: HeavyRules | undefined
/** The rules as they stand now. A read that fails (the file mid-write) keeps the last ones; the first read of a process refuses. */
export const heavyRules = (): HeavyRules => {
    try {
        last = ports.rules()
    } catch (error: unknown) {
        if (last === undefined) throw error
    }
    return last
}

/** What a run is judged on: the rules, the readings of the host and its clock. The live host's, or a spec's. */
export interface Machine {
    readonly rules: () => HeavyRules
    readonly totalMb: number
    /** Its logical cores. */
    readonly cores: number
    readonly freeMb: () => number
    /** The free commit, null where the host reports none. */
    readonly commitMb: () => number | null
    /** The same without blocking, for a run being watched. */
    readonly watchCommitMb: () => Promise<number | null>
    readonly pageFileMb: () => number
    readonly cgroup: () => CgroupMemory | null
    /** The disk floor as held now for work in `cwd`. */
    readonly floors: (cwd: string, rules: HeavyRules) => string[]
    /** When the processes now running as `pids` started, epoch ms; undefined when the OS could not be asked. */
    readonly startsOf: (pids: readonly number[]) => ReadonlyMap<number, number> | undefined
    /** A CI job: no smoke, and nothing outside the pool to wait for. */
    readonly ci: boolean
    readonly nowMs: () => number
    readonly sleep: (ms: number) => Promise<void>
}

/** The disk floor held now for work in `cwd`. */
export const heavyFloors = (rules: HeavyRules, cwd: string): string[] => floorsHeld({ diskFloorMb: rules.diskFloorMb, source: rules.diskFloorSource }, readFloors(cwd))

/** The host this process runs on. */
export const liveMachine = (): Machine => ({
    rules: heavyRules,
    totalMb: Math.floor(totalmem() / 1_048_576),
    cores: availableParallelism(),
    freeMb: hostFreeMb,
    commitMb: freeCommitMb,
    watchCommitMb: readCommitMb,
    pageFileMb,
    cgroup: () => (process.platform === "linux" ? cgroupMemory() : null),
    floors: (cwd, rules) => heavyFloors(rules, cwd),
    startsOf: processStarts,
    ci: process.env.CI === "true" || process.env.CI === "1",
    nowMs: Date.now,
    sleep: (ms) => sleep(ms),
})

/** This process, as the holder of a row. */
export const thisProcess = (): RunProcess => ({ pid: process.pid, startedAt: new Date(selfStartMs()).toISOString(), bootedAt: new Date(bootMs()).toISOString() })

/** The facts the ledger and the logs take: the host store every CLI copy shares, and its folder. */
export const ledgerHost = (): LedgerHost => ({
    transact: <T>(work: (db: DatabaseSync) => T): T => withCore(work),
    runtimeDir: dirname(corePath()),
    projectOf: projectIdFor,
    self: thisProcess,
    bootMs,
})
