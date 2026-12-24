import { Refusal } from "../../shared/errors.js"
import { killHeavySlot } from "../../shared/heavy/pool.js"
import type { HeavyKill } from "../../shared/heavy/pool.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { killLock, tableProbe } from "../../core/resources/locks.js"

const messageOf = (done: HeavyKill): string => {
    const child = done.childPid === null ? "" : ` child ${String(done.childPid)}`
    const what = `${done.id} (${done.label}): pid ${String(done.pid)}${child}; ${done.evidence}`
    if (done.reclaimedOnly) return `${what}: nothing alive to kill; the row is dropped`
    return done.killed ? `killed the process tree of pid ${String(done.target)} and dropped ${what}` : `would kill the process tree of pid ${String(done.target)} of ${what}; pass --execute`
}

/**
 * `starci lane kill <id>`: the last resort on work that must stop. The id is that of a row of the pool (`heavy_slots`) or of a lock (`lane_locks`), as a waiting
 * command names it. Its process tree is ended and the row dropped, which `slot_events` records. A pid that runs another process now, or whose start cannot be
 * matched, is never killed; a row whose process is gone is only dropped.
 */
export const laneKillVerb = defineVerb({
    path: ["lane", "kill"],
    summary: "the last resort: end the process tree of one row, a heavy command (the command itself, else the process that waits for it) or the holder of a lock, and drop the row, logged in slot_events; the id is the one a waiting command names; refuses a pid that now runs another process (LANE_KILL_REUSED) or whose start cannot be matched (LANE_KILL_UNPROVEN); a row whose process is gone is only dropped; dry until --execute",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-kill",
    flags: {
        id: { kind: "string", summary: "the id of the row: a heavy command's, or a lock's name (stack, gate:<lane>, install:<folder>)", required: true, positional: true },
        execute: { kind: "boolean", summary: "kill and drop; without it, print what would be killed" },
    },
    run: async (_context, flags): Promise<VerbResult<HeavyKill>> => {
        const probe = await tableProbe()
        const given = { execute: flags.execute, by: `lane kill (pid ${String(process.pid)})` }
        const done = killLock(flags.id, { ...given, probe }) ?? killHeavySlot(flags.id, { ...given, startOf: probe.startMs })
        if (done === undefined) throw new Refusal("LANE_KILL_UNKNOWN", `no heavy command and no lock has the id ${flags.id} on this host; a waiting command names the id of each it waits for`)
        return { data: done, message: messageOf(done) }
    },
})
