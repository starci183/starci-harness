// The sole worker of a gate's file checks, in the process `starci app daemon serve` runs in: it books itself in the pool and serves until it retires.
import { totalmem, setPriority } from "node:os"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { coordinate } from "../heavy/coordinate.js"
import { parentsOf } from "../heavy/door.js"
import { heavyRules, hostFreeMb, lookAtHost } from "../heavy/host.js"
import { bookedOf, rebook } from "../heavy/pool.js"
import { HEAVY_PRIORITY, plannedMb, smokeFreeMb } from "../heavy/rules.js"
import { followServer, serverBooking } from "../heavy/server.js"
import { askElsewhereFirst, helperAsked, lendReading, readHost } from "../host-reader.js"
import { borrowFromSibling, heavyKind, serveChecks, workerChannel } from "./check-daemon.js"
import type { Engine } from "./check-daemon.js"

/** The tree of the worker is followed from the host table, which carries all its booking is read from; no listing with command lines is asked for. */
const tableRows = async () => (await readHost())?.rows.map((row) => ({ ...row, name: "", commandLine: "", cwd: null })) ?? "the host gave no process table"

/** Listens for the checks of `cwd` and returns; `retired` is called when the worker has closed. */
const serveEngine = async (cwd: string, gate: Engine, retired: () => void): Promise<void> => {
    setPriority(HEAVY_PRIORITY)
    const rules = heavyRules()
    // A short-lived caller may remove its temp directory on exit. Jest keeps its path between requests.
    const channel = workerChannel(cwd, gate)
    mkdirSync(dirname(channel), { recursive: true, mode: 0o700 })
    const scratch = mkdtempSync(join(dirname(channel), gate + "-"))
    process.once("exit", () => { rmSync(scratch, { recursive: true, force: true }) })
    Object.assign(process.env, { TEMP: scratch, TMP: scratch, TMPDIR: scratch, STARCI_TEMP_ROOT: scratch })
    const { main, residentCheck, residentInstall } = await import("@starci/hfs")
    if (typeof residentCheck !== "function") throw new Error("This HFS install has no resident engine")
    const floor = smokeFreeMb(rules, Math.floor(totalmem() / 1048576))
    await serveChecks(channel, gate, (files, tracked) => residentCheck(cwd, gate, files, tracked), rules.server.idleMinutes * 60_000,
        // The worker reads the host through the one helper it keeps, never a start of its own at each look.
        retired, async () => { await lookAtHost(); return !existsSync(cwd) || hostFreeMb() < floor },
        typeof residentInstall === "function" ? () => residentInstall(cwd) : undefined, { root: cwd, main },
        process.platform === "win32" ? held => held && !helperAsked() ? Promise.resolve(undefined) : lendReading() : undefined)
}

/**
 * Serves `gate` for `cwd` in this process until it retires: one row of the pool, held by this process, which follows what its tree takes as a server's
 * booking does. A worker that dies leaves a row of a dead pid, which the pool drops.
 */
export const serveWorker = async (cwd: string, gate: Engine): Promise<void> => {
    const rules = heavyRules()
    // Before anything here reads the host.
    if (process.platform === "win32") askElsewhereFirst(() => borrowFromSibling(cwd, gate))
    await coordinate({ kind: "check", label: "app check resident " + gate, cwd, ownMb: plannedMb(rules, heavyKind(gate), undefined, 1), tree: true }, async () => {
        const id = parentsOf().at(-1)
        let unfollow = (): void => undefined
        try {
            await new Promise<void>((retired, failed) => {
                serveEngine(cwd, gate, retired).then(() => {
                    if (id === undefined) return
                    const taken = bookedOf(id)
                    unfollow = followServer(process.pid, rules.server, ({ treeMb, worked }) => { rebook(id, serverBooking(taken, treeMb, rules.server.margin), worked) }, tableRows)
                }).catch(failed)
            })
        } finally {
            unfollow()
        }
    })
}
