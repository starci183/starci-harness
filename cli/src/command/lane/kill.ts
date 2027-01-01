import { Refusal } from "../../shared/errors.js"
import { killRun } from "../../shared/process/kill.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { killLock, tableProbe } from "../../shared/state/locks.js"
import type { RowKill } from "../../shared/state/locks.js"

const messageOf = (done: RowKill): string => {
    const child = done.childPid === null ? "" : ` child ${String(done.childPid)}`
    const what = `${done.id} (${done.label}): pid ${String(done.pid)}${child}; ${done.evidence}`
    if (done.reclaimedOnly) return `${what}: nothing alive to kill; the row is closed`
    return done.killed ? `killed the process tree of pid ${String(done.target)} and closed ${what}` : `would kill the process tree of pid ${String(done.target)} of ${what}; pass --execute`
}

/**
 * `starci lane kill <id>`: the last resort on work that must stop. The id is that of a run (`runs`), as the line of its start shows it, or of a lock (`lane_locks`),
 * as a waiting command names it. Its process tree is ended, a run's row ends `stopped` and a lock's goes, which `slot_events` records. A pid that runs another
 * process now, or whose start cannot be matched, is never killed; a row whose processes are gone is only closed.
 */
export const laneKillVerb = defineVerb({
    path: ["lane", "kill"],
    summary: "the last resort: end the process tree of one run (its command, else the process that holds it) or of the holder of a lock, and close the row, logged in slot_events; the id of a run is the one in the line of its start, that of a lock the one a waiting command names; refuses a pid that now runs another process (LANE_KILL_REUSED) or whose start cannot be matched (LANE_KILL_UNPROVEN); a row whose processes are gone is only closed; dry until --execute",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-kill",
    flags: {
        id: { kind: "string", summary: "the id of the row: a run's (its first eight characters do), or a lock's name (stack, gate:<lane>, install:<folder>)", required: true, positional: true },
        execute: { kind: "boolean", summary: "kill and close the row; without it, print what would be killed" },
    },
    run: async (_context, flags): Promise<VerbResult<RowKill>> => {
        const probe = await tableProbe()
        const given = { execute: flags.execute, by: `lane kill (pid ${String(process.pid)})` }
        const done = killLock(flags.id, { ...given, probe }) ?? killRun(flags.id, { ...given, startOf: probe.startMs })
        if (done === undefined) throw new Refusal("LANE_KILL_UNKNOWN", `no unfinished run and no lock has the id ${flags.id} on this host; the line of its start shows the id of a run, a waiting command that of a lock`)
        return { data: done, message: messageOf(done) }
    },
})
