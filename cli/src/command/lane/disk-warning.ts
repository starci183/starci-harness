import { Refusal } from "../../shared/errors.js"
import { freeDiskMb } from "../../shared/free-disk.js"
import { readMachines } from "../../shared/config/machines.js"
import { laneTrees, liveContext, liveReasons } from "./install-janitor.js"
import type { LaneTree, LiveContext } from "./install-janitor.js"
import { readStatuses } from "../../shared/lane/lane-state.js"
import { loadLaneRules } from "../../shared/config/lanes.js"
import type { LaneRules } from "../../shared/config/lanes.js"

/**
 * The early disk warning of `lane gate` (contexts/work/lane.md): on a full drive every command of the host fails at once, and somebody has to find what to delete.
 * So a gate warns while the drive still has room, under `host.diskWarnMb` of settings.yaml, and lists the landed lanes whose worktrees can be removed. It only
 * lists: nothing is deleted here, `starci lane remove <worktree> --execute` is the owner's or the lane's call.
 */

/** The warning of a host whose settings.yaml names none, in MB. */
const DISK_WARN_MB = 51_200

/** How many removable worktrees one warning names before it counts the rest. */
const LISTED = 20

/** The seams of the warning, real by default; the specs hand in their own. */
export interface DiskWarningDeps {
    readonly freeMb: (path: string) => number | null
    readonly warnMb: () => number
    readonly trees: (dir: string) => LaneTree[]
    /** The lanes that landed, each with the lane's own sha at the landing. */
    readonly landed: (dir: string) => { readonly lane: string; readonly laneSha: string }[]
    readonly live: (dir: string, rules: LaneRules) => Promise<LiveContext>
    readonly rules: () => LaneRules
}

/** `host.diskWarnMb` of this machine's settings.yaml; a host without that file (a CI runner) has the default. */
const hostWarnMb = (): number => {
    try {
        return readMachines().doc.host?.diskWarnMb ?? DISK_WARN_MB
    } catch (error) {
        if (error instanceof Refusal && error.code === "HOST_STATE_NOT_FOUND") return DISK_WARN_MB
        throw error
    }
}

const gb = (mb: number): string => `${String(Math.round(mb / 102.4) / 10)} GB`

const realDeps: DiskWarningDeps = {
    freeMb: freeDiskMb,
    warnMb: hostWarnMb,
    trees: laneTrees,
    landed: (dir) => readStatuses(dir).map((status) => ({ lane: status.lane, laneSha: status.laneSha })),
    live: liveContext,
    rules: () => loadLaneRules(),
}

/**
 * The warning's lines for the lanes folder `dir`, empty when the drive has room (or cannot be read): the free space against the threshold, then
 * every landed lane whose worktree nothing holds (`liveReasons` of the install janitor, asked as after a landing), each with the command that removes it,
 * and a count of the landed worktrees still in use. `except` is the lane running this gate: its own worktree is never offered. Never throws.
 */
export const diskWarningLines = async (dir: string, except: string, deps: DiskWarningDeps = realDeps): Promise<string[]> => {
    try {
        const freeMb = deps.freeMb(dir)
        if (freeMb === null) return []
        const warnMb = deps.warnMb()
        if (freeMb >= warnMb) return []
        const lines = [`WARNING: ${gb(freeMb)} free on the drive of ${dir}, under the early warning of ${gb(warnMb)} (host.diskWarnMb of .config/settings.yaml).`]
        const landed = new Map(deps.landed(dir).map((status) => [status.lane, status.laneSha]))
        const trees = deps.trees(dir).filter((tree) => tree.lane !== except && landed.has(tree.lane))
        if (trees.length === 0) return [...lines, "  no landed lane worktree is left to remove; look at what else fills the drive (`starci lane prune-installs`, which also sweeps Docker's build cache and anonymous volumes; old _ folders)."]
        const context = await deps.live(dir, deps.rules())
        const removable: LaneTree[] = []
        let inUse = 0
        for (const tree of trees) {
            const sha = landed.get(tree.lane)
            if (liveReasons(tree, context, sha === undefined || sha === "" ? undefined : sha, Date.now(), true).length === 0) removable.push(tree)
            else inUse += 1
        }
        if (removable.length > 0) {
            lines.push(`  ${String(removable.length)} landed lane worktree(s) can be removed (landed, branch kept, no process or uncommitted work in them; this gate removes none): \`starci lane remove <worktree> --execute\``)
            for (const tree of removable.slice(0, LISTED)) lines.push(`    ${tree.lane}: ${tree.path}`)
            if (removable.length > LISTED) lines.push(`    ... and ${String(removable.length - LISTED)} more`)
        }
        if (inUse > 0) lines.push(`  ${String(inUse)} more landed worktree(s) are in use or hold uncommitted work and are not listed (\`starci lane prune-installs\` frees their installs once idle).`)
        return lines
    } catch {
        return []
    }
}
