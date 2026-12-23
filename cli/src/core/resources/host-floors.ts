import { readFileSync, statfsSync } from "node:fs"
import { join, posix } from "node:path"
import { captureTool, captureToolSync } from "../../shared/exec.js"

/**
 * The host's readings beside the heavy-command count (core/resources/heavy.ts): the free space of the drive a heavy command writes to, the one floor
 * admission keeps on disk (`heavy.diskFloorMb` of .config/liveness.yaml: npm installs onto a full drive died with ENOSPC and "disk I/O error"), and the free
 * commit, which the seat floor's free memory reads (`hostFreeMb`) and admission keeps a floor on (`commitFloorHeld`, `heavy.commitFloorMb`).
 */

/** How long one reading of the host's free commit serves, in ms: its CIM query takes about half a second. */
const COMMIT_READING_MS = 2000

let commitReading: { readonly atMs: number; readonly mb: number | null } | undefined

let allocatedPageMb = 0
/** Pagefile allocation from the latest successful Windows sample. */
export const pageFileMb = (): number => allocatedPageMb

/** A systemd user slice can throttle several runners together even when each service reports no limit. */
export const cgroupRoomMb = (roomMb: number, read: (file: string) => string = (file) => readFileSync(file, "utf8")): number => {
    const value = (file: string): string => {
        try {
            return read(file).trim()
        } catch {
            // A container may expose only part of the hierarchy. Keep checking the visible ancestors.
            return ""
        }
    }
    const group = /^0::(\/.*)$/mu.exec(value("/proc/self/cgroup"))?.[1]
    if (!group || group.split("/").includes("..")) return roomMb
    const root = "/sys/fs/cgroup"
    let room = roomMb
    for (let dir = posix.join(root, group); dir.startsWith(root) && room > 0; dir = posix.dirname(dir)) {
        const current = value(posix.join(dir, "memory.current"))
        if (/^\d+$/u.test(current)) {
            for (const limit of ["memory.high", "memory.max"]) {
                const bound = value(posix.join(dir, limit))
                if (/^\d+$/u.test(bound)) {
                    const remaining = Math.max(0, Number(bound) - Number(current))
                    room = Math.min(room, Math.floor(remaining / 1_048_576))
                }
            }
        }
    }
    return room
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
 * `freeCommitMb` without blocking: what a running command is watched with (a probe's commit floor, heavy.ts `governed`), since the query takes a third of a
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
    /** Where the floor is set, as the queue line names it (default: heavy.diskFloorMb of .config/liveness.yaml). */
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

const gbOf = (mb: number): string => `${(mb / 1024).toFixed(1).replace(/\.0$/, "")} GB`

const floorName = (rules: FloorRules): string => {
    const source = rules.source ?? "heavy.diskFloorMb (.config/liveness.yaml)"
    const split = source.indexOf(" ")
    return split < 0 ? `${source} ${gbOf(rules.diskFloorMb)}` : `${source.slice(0, split)} ${gbOf(rules.diskFloorMb)}${source.slice(split)}`
}

/** The floor a reading is under, as the clause a queue line names; empty when the drive has room or cannot be read. Pure. */
export const floorsHeld = (rules: FloorRules, reading: FloorReading): string[] =>
    reading.diskMb !== null && reading.diskMb < rules.diskFloorMb ? [`free disk ${gbOf(reading.diskMb)} on the drive of ${reading.disk} is under ${floorName(rules)}`] : []

/** The default of `heavy.commitFloorMb` (.config/liveness.yaml): the free commit a heavy command leaves the host. */
export const COMMIT_FLOOR_MB = 8192

/** The default of `heavy.commitRampSeconds`: how long a just-admitted command's planned memory counts against the free commit. */
export const COMMIT_RAMP_SECONDS = 60

/**
 * The commit floor (`heavy.commitFloorMb`), as the clause a queue line names; empty when the host has room or reports no free commit (null: not
 * Windows, or the query failed). A command of `needMb` planned memory is held while `commitMb - rampingMb - needMb` is under the floor, where
 * `rampingMb` is the planned memory of the commands admitted in the last `commitRampSeconds`, which the reading does not show yet: six npm installs
 * admitted at once on a host with 6 GB of free commit left the next process unable to start (STATUS_COMMITMENT_LIMIT, 0xC000012D). Pure.
 */
export const commitFloorHeld = (commitMb: number | null, floorMb: number, needMb: number, rampingMb = 0): string[] => {
    if (commitMb === null || floorMb <= 0) return []
    const left = commitMb - rampingMb - needMb
    if (left >= floorMb) return []
    const ramp = rampingMb > 0 ? `, ${gbOf(rampingMb)} promised to commands just admitted` : ""
    return [`free commit ${gbOf(commitMb)}${ramp}, less the ${gbOf(needMb)} this command plans, leaves ${gbOf(Math.max(0, left))}: under heavy.commitFloorMb ${gbOf(floorMb)} (.config/liveness.yaml)`]
}
