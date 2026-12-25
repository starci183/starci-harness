// supersede.ts - cancel the local runs a newer push makes stale. A lane runs one gate at a time: a new `lane gate` of the same lane (a new push of it) kills the
// process tree of the lane's running gate and drops its lock. Only a holder this host proves alive at the start the lock recorded is killed: the lock of a pid that
// is gone or reused is dropped by the next take, and nothing is killed for it.
import { killPidTree } from "../../shared/exec.js"
import { dropLock, gateLock, heldLocks, liveProbe } from "../../shared/state/locks.js"
import type { HostProbe } from "../../shared/state/locks.js"

/** Ends the running gate of `lane` that is not this process, and returns its pid; undefined when there was none. `kill` and `probe` are seams for the specs. */
export const cancelLaneGate = (lane: string, self = process.pid, kill: (pid: number) => boolean = killPidTree, probe: HostProbe = liveProbe()): number | undefined => {
    const held = heldLocks(probe).find((row) => row.id === gateLock(lane))
    if (held === undefined || held.pid === self || !held.judged.proven) return undefined
    kill(held.pid)
    dropLock(held, "killed", `lane gate ${lane} (pid ${String(self)}), superseding`, `cancelled: a newer gate of ${lane} killed the process tree of pid ${String(held.pid)}`)
    return held.pid
}
