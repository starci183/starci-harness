import { hostname } from "node:os"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { realpathSync } from "node:fs"
import { Refusal } from "../../shared/errors.js"
import { killPidTree, pidAlive } from "../../shared/exec.js"
import { assertNotInterrupted, unwindsOnInterrupt } from "../../shared/interrupt.js"
import { bootMs, processStartMs, selfStartMs } from "../../shared/process-start.js"
import { listProcesses } from "../../shared/process-table.js"
import { logEvent } from "../../shared/state/slot-events.js"
import { withCore } from "../../shared/state/store.js"
import { registerRun } from "../state/runs.js"
import { deleteLock, insertLock, lockRows, recordLockChild } from "./lock-store.js"
import type { LockRow } from "./lock-store.js"

/**
 * The locks of a host: what two commands must not do at once. One install per folder, one gate per lane, one user of the shared stack. A lock excludes, it never
 * counts: twelve gates of twelve lanes hold twelve locks and run together, and how many heavy commands run is the pool's to say, by memory alone
 * (shared/heavy/pool.ts). One landing per repository is the dev push's lock file (landing/lane-state.ts).
 *
 * A lock lives exactly as long as the process that holds it: it goes when the work ends, fails or is signalled, and every take drops those whose process is proven
 * gone (its pid is not alive, runs a process started at another time, or is of another boot). No age ever takes one away, and `starci lane kill <id>` is the last
 * resort. Each take, release, reclaim and kill is logged in `slot_events`.
 */

/** The lock of the host's one shared stack. */
export const STACK_LOCK = "stack"

/** The lock of the gate of a lane: a newer gate of it ends the older one (landing/supersede.ts). */
export const gateLock = (lane: string): string => `gate:${lane}`

/** The lock of the install of the folder that holds the lockfile, whatever path names it. */
export const installLock = (folder: string): string => {
    let real = resolve(folder)
    try {
        real = realpathSync.native(real)
    } catch {
        // A folder that is not there yet is named by its path.
    }
    const path = real.replaceAll("\\", "/")
    return `install:${process.platform === "win32" ? path.toLowerCase() : path}`
}

/** How often a command that waits for a lock looks again. */
const POLL_MS = 2000

/** How far two readings of one boot time, or of one process start, may differ and still be the same (clock steps, rounding). */
const BOOT_TOLERANCE_MS = 300_000
const START_TOLERANCE_MS = 2000

/** What the judgement reads from the host. */
export interface HostProbe {
    readonly bootMs: number
    readonly hostname: string
    readonly alive: (pid: number) => boolean
    readonly startMs: (pid: number) => number | null
}

/** The live host. */
export const liveProbe = (): HostProbe => ({ bootMs: bootMs(), hostname: hostname(), alive: pidAlive, startMs: processStartMs })

/** The live host with every start read once from the process table, not one question per pid; the plain probe when the table cannot be read. */
export const tableProbe = async (): Promise<HostProbe> => {
    const table = await listProcesses(false)
    if (typeof table === "string") return liveProbe()
    const starts = new Map(table.map((item) => [item.pid, item.startedMs]))
    return { ...liveProbe(), startMs: (pid) => starts.get(pid) ?? null }
}

/** How the holder of a lock stands: `held`, or proven gone. `proven` says the start of a held one was read and is the recorded one. */
export interface Judged {
    readonly state: "held" | "dead" | "reused" | "rebooted"
    readonly evidence: string
    readonly proven: boolean
}

const isoOf = (ms: number): string => new Date(ms).toISOString()

/** Judges the holder of a row on evidence alone. A row of another host is held: a pid says nothing here. Where the host does not tell the start, the boot the row records decides. */
export const judgeHolder = (row: LockRow, probe: HostProbe): Judged => {
    if (row.host !== probe.hostname) return { state: "held", evidence: `held on host ${row.host}`, proven: false }
    const pid = `pid ${String(row.pid)}`
    if (!probe.alive(row.pid)) return { state: "dead", evidence: `${pid} is not alive`, proven: false }
    const started = probe.startMs(row.pid)
    if (started === null) {
        const rebooted = Date.parse(row.takenAt) < probe.bootMs - BOOT_TOLERANCE_MS || Math.abs(Date.parse(row.boot) - probe.bootMs) > BOOT_TOLERANCE_MS
        return rebooted
            ? { state: "rebooted", evidence: `taken ${row.takenAt} in the boot of ${row.boot}; this host booted ${isoOf(probe.bootMs)}`, proven: false }
            : { state: "held", evidence: `${pid} is alive, its start unknown`, proven: false }
    }
    return Math.abs(started - Date.parse(row.pidStart)) > START_TOLERANCE_MS
        ? { state: "reused", evidence: `${pid} now runs a process started ${isoOf(started)}, not the holder started ${row.pidStart}`, proven: false }
        : { state: "held", evidence: `${pid} alive since ${isoOf(started)}`, proven: true }
}

/** Every lock held, each with the judgement of its holder. */
export const heldLocks = (probe: HostProbe = liveProbe()): (LockRow & { readonly judged: Judged })[] => withCore(lockRows).map((row) => ({ ...row, judged: judgeHolder(row, probe) }))

/** Deletes the row as it was judged and logs why; true when it went. */
export const dropLock = (row: LockRow, action: "released" | "reclaimed" | "killed", by: string, evidence: string): boolean =>
    withCore((db) => {
        if (!deleteLock(db, row)) return false
        logEvent(db, { action, slot: row.id, holder: row.lane, pid: row.pid, childPid: row.childPid, command: row.command, by, evidence })
        return true
    })

/** Drops every lock whose holder is proven gone, and returns the lines that say so. */
const dropGone = (probe: HostProbe, by: string): string[] =>
    heldLocks(probe).flatMap((row) => (row.judged.state !== "held" && dropLock(row, "reclaimed", by, `${row.judged.state}: ${row.judged.evidence}`) ? [`took the lock ${row.id} back from a holder that is gone: ${row.judged.evidence}`] : []))

/** Whether `pid` is this process or one it runs under: the lock that one holds covers this process's work. */
const runsUnder = async (pid: number): Promise<boolean> => {
    if (pid === process.pid) return true
    const table = await listProcesses(false)
    if (typeof table === "string") return false
    const parents = new Map(table.map((item) => [item.pid, item.ppid]))
    let at: number | undefined = process.pid
    for (let depth = 0; depth < 32 && at !== undefined && at > 0; depth += 1) {
        at = parents.get(at)
        if (at === pid) return true
    }
    return false
}

/** Who holds a lock, and for whom it is asked. */
export interface LockOptions {
    /** The lane it is held for, undefined outside one. */
    readonly lane: string | undefined
    /** The command it is held for, as a waiting command names it (default: this process's own). */
    readonly command?: string | undefined
    /** Seconds to wait before LOCK_BUSY; undefined waits until it is free. */
    readonly waitSeconds?: number | undefined
    readonly say?: ((line: string) => void) | undefined
}

/** A lock handed to the work it is held for: the child that does the work, once spawned, is recorded on it. */
export interface HeldLock {
    readonly id: string
    /** Another take of this process, or of one it runs under, holds it already: it goes with that one. */
    readonly already: boolean
    readonly waitedSeconds: number
    readonly spawned: (child: number) => void
}

/** What is told of a lock another process holds, with the id `starci lane kill` takes. */
const heldBy = (row: LockRow): string => {
    const byLane = row.lane === null ? "" : ` by lane ${row.lane}`
    return `the lock ${row.id} is held${byLane} under pid ${String(row.pid)} since ${row.takenAt} (${row.command}); starci lane kill ${row.id} ends it`
}

/** One try for a lock: the row is inserted, or whoever holds it is named; the rows of holders that are gone are dropped first. */
const claim = (row: LockRow, by: string): { readonly holder: LockRow | undefined; readonly dead: readonly LockRow[] } =>
    withCore((db) => {
        const dead = lockRows(db).filter((one) => one.host === row.host && !pidAlive(one.pid) && deleteLock(db, one))
        for (const one of dead) logEvent(db, { action: "reclaimed", slot: one.id, holder: one.lane, pid: one.pid, childPid: one.childPid, command: one.command, by, evidence: `dead: pid ${String(one.pid)} is not alive` })
        if (!insertLock(db, row)) return { holder: lockRows(db).find((one) => one.id === row.id), dead }
        logEvent(db, { action: "taken", slot: row.id, holder: row.lane, pid: row.pid, command: row.command, by, evidence: `pid ${String(row.pid)} started ${row.pidStart}` })
        return { holder: undefined, dead }
    })

/** Drops the lock of a holder whose pid is another process by now, and says so. The answer is a reading of the whole table, so it is asked once for each holder. */
const droppedReused = async (by: string, say: LockOptions["say"]): Promise<boolean> => {
    const lines = dropGone(await tableProbe(), by)
    for (const line of lines) say?.(line)
    return lines.length > 0
}

const takeLock = async (id: string, options: LockOptions): Promise<Pick<HeldLock, "already" | "waitedSeconds"> & { readonly row: LockRow }> => {
    const by = `pid ${String(process.pid)}`
    const started = Date.now()
    const waitedSeconds = (): number => Math.round((Date.now() - started) / 1000)
    const mine: Omit<LockRow, "takenAt"> = {
        id, lane: options.lane ?? null, pid: process.pid, pidStart: isoOf(selfStartMs()), childPid: null,
        command: options.command ?? process.argv.slice(1).join(" ").slice(0, 300), cwd: process.cwd(), boot: isoOf(bootMs()), host: hostname(),
    }
    let told: string | undefined
    for (;;) {
        assertNotInterrupted()
        const row = { ...mine, takenAt: new Date().toISOString() }
        const { holder, dead } = claim(row, by)
        for (const one of dead) options.say?.(`took the lock ${one.id} back from a holder that is gone: pid ${String(one.pid)} is not alive`)
        if (holder === undefined) return { row, already: false, waitedSeconds: waitedSeconds() }
        if (await runsUnder(holder.pid)) return { row: holder, already: true, waitedSeconds: waitedSeconds() }
        const why = heldBy(holder)
        if (told !== why && (await droppedReused(by, options.say))) continue
        if (waitedSeconds() >= (options.waitSeconds ?? Infinity)) throw new Refusal("LOCK_BUSY", `${why}; waited ${String(waitedSeconds())} s`)
        if (told !== why) options.say?.(`waiting: ${why}`)
        told = why
        await sleep(POLL_MS)
    }
}

// Windows delivers SIGINT (Ctrl+C), SIGBREAK (Ctrl+Break) and SIGHUP (the console closed), and never SIGTERM.
const SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", ...(process.platform === "win32" ? (["SIGBREAK"] as const) : [])]

/**
 * Holds the lock `id` while `work` runs, and lets it go the moment that ends, fails or is signalled. A process killed outright runs nothing: its pid in the row
 * lets the next take drop it. The run is recorded under `root` with its launchers, so that the reaper (core/state/runs.ts) stops it once its caller is gone.
 */
export const withLock = async <T>(root: string, id: string, options: LockOptions, work: (held: HeldLock) => Promise<T>): Promise<T> => {
    const { row, already, waitedSeconds } = await takeLock(id, options)
    const run = await registerRun(root, `lock ${id}`, process.cwd())
    let done = false
    const release = (): void => {
        if (done) return
        done = true
        try {
            if (!already) dropLock(row, "released", `pid ${String(process.pid)}`, "its work ended")
        } finally {
            run.done()
        }
    }
    const onSignal = (): void => {
        // An orchestrator of this process ends its children first; the lock goes with the work (`finally`).
        if (unwindsOnInterrupt()) return
        release()
        process.exit(130)
    }
    for (const signal of SIGNALS) process.once(signal, onSignal)
    process.once("exit", release)
    const spawned = (child: number): void => {
        try {
            recordLockChild(id, row.pid, child)
        } catch {
            // The child is a record for those who wait; the work goes on without it.
        }
    }
    try {
        return await work({ id, already, waitedSeconds, spawned })
    } finally {
        for (const signal of SIGNALS) process.off(signal, onSignal)
        process.off("exit", release)
        release()
    }
}

/** Drops every lock held for a lane whose work is over (it landed, or its worktree is removed), and returns their ids. */
export const releaseLaneLocks = (lane: string, by: string): string[] => withCore(lockRows).filter((row) => row.lane === lane && dropLock(row, "released", by, "the lane is done")).map((row) => row.id)

/** What `starci lane kill` found or did, of a lock or of a row of the pool. */
export interface LockKill {
    readonly id: string
    readonly label: string
    readonly pid: number
    readonly childPid: number | null
    /** The process whose tree is (or would be) ended. */
    readonly target: number
    readonly evidence: string
    readonly killed: boolean
    /** The holder was gone already: the row was only dropped. */
    readonly reclaimedOnly: boolean
}

/**
 * Ends the process tree of the holder of the lock `id` and drops the lock; undefined when nothing holds it. Refused LANE_KILL_REUSED when its pid runs another
 * process now, and LANE_KILL_UNPROVEN when its start cannot be matched. Dry unless `execute`; `probe` and `kill` are seams.
 */
export const killLock = (id: string, given: { readonly execute: boolean; readonly by: string; readonly probe: HostProbe; readonly kill?: ((pid: number) => boolean) | undefined }): LockKill | undefined => {
    const row = heldLocks(given.probe).find((one) => one.id === id)
    if (row === undefined) return undefined
    const { state, evidence, proven } = row.judged
    const base = { id, label: row.command, pid: row.pid, childPid: row.childPid, target: row.pid, evidence }
    if (state === "dead") return { ...base, killed: false, reclaimedOnly: given.execute && dropLock(row, "reclaimed", given.by, `dead: ${evidence}`) }
    if (state !== "held") throw new Refusal("LANE_KILL_REUSED", `${id}: ${evidence}: nothing is killed, and the next take of the lock drops it`)
    if (!proven) throw new Refusal("LANE_KILL_UNPROVEN", `${id}: ${evidence}: pid ${String(row.pid)} is not proven to be the process that took the lock`)
    if (!given.execute) return { ...base, killed: false, reclaimedOnly: false }
    const kill = given.kill ?? killPidTree
    kill(row.pid)
    dropLock(row, "killed", given.by, `killed the process tree of pid ${String(row.pid)}: ${evidence}`)
    return { ...base, killed: true, reclaimedOnly: false }
}
