import { Refusal } from "../errors.js"
import { killPidTree, pidAlive } from "../exec.js"
import type { RowKill } from "../state/locks.js"
import { logEvent } from "../state/slot-events.js"
import { withCore } from "../state/store.js"
import { KILLED } from "./types.js"

/** How far the start the host tells of a process may lie from the recorded one (rounding, and the moment between the spawn and its record). */
const START_MATCH_MS = 2000

/** The fewest characters of an id that name a run: as many as the console shows. */
const ID_CHARS = 8

/** What a kill reads and does besides the store; `alive` and `kill` are a spec's. */
export interface KillGiven {
    readonly execute: boolean
    readonly by: string
    readonly startOf: (pid: number) => number | null
    readonly alive?: (pid: number) => boolean
    readonly kill?: (pid: number) => boolean
}

/**
 * The last resort on a run (`starci lane kill <id>`, the first eight characters of the id do): ends the process tree of its command, or of the process that holds
 * it while no command runs, and its row ends `stopped`, which slot_events records; undefined when no unfinished run has the id. Refused LANE_KILL_UNPROVEN when
 * the host tells no start to match, and LANE_KILL_REUSED when the pid now runs a process started at another time. With both processes gone nothing is killed and
 * the row ends `lost`. Dry unless `execute`.
 */
export const killRun = (id: string, given: KillGiven): RowKill | undefined => {
    const { execute, by, startOf, alive = pidAlive, kill = killPidTree } = given
    if (id.length < ID_CHARS) return undefined
    const [row, other] = withCore((db) => db.prepare("SELECT id, label, pid, pid_start, child_pid, child_start FROM runs WHERE state IN ('queued', 'running') AND substr(id, 1, ?) = ?").all(id.length, id))
    if (row === undefined || other !== undefined) return undefined
    const run = String(row.id)
    const label = String(row.label)
    const pid = Number(row.pid)
    const childPid = row.child_pid === null ? null : Number(row.child_pid)
    const isChild = childPid !== null && alive(childPid)
    const target = isChild ? childPid : pid
    const recorded = String(isChild ? row.child_start : row.pid_start)
    const base = { id: run, label, pid, childPid, target }
    const end = (state: "stopped" | "lost", reason: string, evidence: string): void => {
        withCore((db) => {
            db.prepare("UPDATE runs SET state = ?, reason = ?, ended_at = ? WHERE id = ? AND state IN ('queued', 'running')").run(state, reason, new Date().toISOString(), run)
            logEvent(db, { action: state === "lost" ? "reclaimed" : "killed", slot: `run ${run}`, holder: label, pid, childPid, command: label, by, evidence })
        })
    }
    if (!isChild && !alive(pid)) {
        const evidence = `dead: pid ${String(pid)} is not alive`
        if (execute) end("lost", evidence, `${evidence}: nothing left to kill`)
        return { ...base, evidence, killed: false, reclaimedOnly: execute }
    }
    const started = startOf(target)
    if (started === null) throw new Refusal("LANE_KILL_UNPROVEN", `the host does not report the start of pid ${String(target)}: it cannot be proven to be the process of run ${run}`)
    if (Math.abs(started - Date.parse(recorded)) > START_MATCH_MS) {
        throw new Refusal("LANE_KILL_REUSED", `pid ${String(target)} now runs a process started ${new Date(started).toISOString()}, not the one run ${run} recorded (${recorded}): nothing is killed`)
    }
    const evidence = `pid ${String(target)} (${isChild ? "the command" : "its holder"}) alive since ${new Date(started).toISOString()}`
    if (!execute) return { ...base, evidence, killed: false, reclaimedOnly: false }
    // The row first: the holder reads it once its child is gone, and so tells a kill from a failure.
    end("stopped", KILLED, `killed the process tree of pid ${String(target)}: ${evidence}`)
    kill(target)
    return { ...base, evidence, killed: true, reclaimedOnly: false }
}
