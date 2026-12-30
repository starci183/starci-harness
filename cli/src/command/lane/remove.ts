import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { liveContext, processReasons } from "./install-janitor.js"
import { clearMarkersOf } from "./land-cleanup.js"
import { loadLaneRules } from "../../shared/config/lanes.js"
import { Refusal } from "../../shared/errors.js"
import { removeLockOf } from "../../shared/worktree/remove-lock.js"
import { heldLocks, releaseLaneLocks } from "../../shared/state/locks.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { planRemoval, removalLane, removeWorktree } from "../../shared/worktree/worktree-remove.js"

/** The json data of a removal, dry or done. */
interface RemoveData {
    readonly dryRun: boolean
    readonly worktree: string
    readonly branch: string | undefined
    readonly dirty: readonly string[]
    readonly links: readonly { readonly path: string; readonly target: string; readonly directory: boolean; readonly targetExists: boolean }[]
    readonly lockHeld: string | null
    /** The processes that work in the worktree, or that their table could not be read: a removal is refused while one does. */
    readonly inUse: readonly string[]
    readonly branchKept: boolean
    readonly unlinked: readonly { readonly path: string; readonly target: string; readonly targetSurvived: boolean }[]
    readonly leftover: number
    /** The locks the lane holds (a dry run) or held (let go with the removal). */
    readonly locks: readonly string[]
}

/**
 * `starci lane remove <worktree-path> [--execute]`: the only sanctioned removal of a lane worktree. It unlinks every directory
 * junction and symlink in the tree as a link, never through it, so a removal can no longer empty another lane's node_modules.
 */
export const laneRemoveVerb = defineVerb({
    path: ["lane", "remove"],
    summary: "remove a lane worktree safely, the only sanctioned way: refuse a main or unregistered checkout, tracked changes or a process that works in the worktree, hold a removal lock the install paths respect, unlink every junction and symlink as a link (never its target), check none remains, then git worktree remove and prune; the branch is kept (dry until --execute)",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-remove",
    flags: {
        worktree: { kind: "string", summary: "the worktree folder to remove (a registered git worktree, not the main checkout)", required: true, positional: true },
        "keep-branch": { kind: "boolean", summary: "keep the lane's branch (the default and the only mode: the branch is never deleted)" },
        discard: { kind: "boolean", summary: "remove although tracked changes stand, throwing them away" },
        lane: { kind: "string", summary: "the lane named in the removal lock (default: STARCI_LANE, else the worktree's lane/<lane> branch)" },
        dir: { kind: "string", summary: "the lanes folder, where a land cleanup leaves its marker (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml, else <harness state>/lanes)" },
        execute: { kind: "boolean", summary: "remove the worktree (default: a dry run that prints the plan and changes nothing)" },
    },
    run: async (context, flags): Promise<VerbResult<RemoveData>> => {
        const plan = await planRemoval(flags.worktree, context.cwd, flags.discard)
        const lane = removalLane(flags.lane, plan)
        const held = removeLockOf(plan.worktree)
        const locks = heldLocks().filter((row) => row.lane === lane).map((row) => `${row.id} (pid ${String(row.pid)}, ${row.command})`)
        const inUse = processReasons(plan.worktree, await liveContext(lanesRoot(flags.dir), loadLaneRules()))
        const links = plan.links.map((link) => `  ${link.directory ? "junction" : "link"} ${link.relative} -> ${link.target}${link.targetExists ? "" : " (dangling)"}`)
        const head = [`worktree ${plan.worktree}`, `branch   ${plan.branch ?? "(detached)"} (kept)`, `tracked changes: ${String(plan.dirty.length)}${plan.dirty.length > 0 ? " (discarded)" : ""}`, ...(inUse.length === 0 ? [] : [`in use, so --execute refuses: ${inUse.join("; ")}`]), `links to unlink, link only: ${String(plan.links.length)}`, ...links]
        if (!flags.execute) {
            const heldBy = held === undefined ? "" : `: HELD by ${held.lane}`
            const steps = [`1. take the removal lock (install paths refuse to run in the worktree)${heldBy}`, "2. unlink each link itself, verify it is gone and its target survives", "3. refuse if any link remains", "4. git worktree remove --force, git worktree prune, delete what is left with lstat", "5. keep the branch, release the lock", `6. let go of every lock lane ${lane} holds: ${locks.length === 0 ? "none held" : String(locks.length)}`, ...locks.map((line) => `   ${line}`)]
            return { data: { dryRun: true, worktree: plan.worktree, branch: plan.branch, dirty: plan.dirty, links: plan.links.map((link) => ({ path: link.relative, target: link.target, directory: link.directory, targetExists: link.targetExists })), lockHeld: held?.lane ?? null, inUse, branchKept: true, unlinked: [], leftover: 0, locks }, message: [...head, "plan:", ...steps, "dry run: nothing changed; pass --execute"].join("\n") }
        }
        if (inUse.length > 0) throw new Refusal("WORKTREE_IN_USE", `${plan.worktree} is in use: ${inUse.join("; ")}. Wait for it to end, or end a process you started, then run this again; nothing was removed`)
        const done = await removeWorktree(plan, lane, context.progress)
        // After the worktree is gone: a failed removal throws before this, so a lane that still has its worktree keeps its locks.
        // A land cleanup that found the worktree busy left a marker for this removal to clear.
        clearMarkersOf(lanesRoot(flags.dir), plan.worktree)
        const freed = releaseLaneLocks(lane, `lane remove (pid ${String(process.pid)})`)
        const freedList = freed.length === 0 ? "" : `: ${freed.join(", ")}`
        const summary = [...head, `unlinked ${String(done.unlinked.length)} link(s); every target survived`, `removed ${plan.worktree} (${String(done.leftover)} leftover entr${done.leftover === 1 ? "y" : "ies"} deleted by hand)`, `branch ${plan.branch ?? "(detached)"} ${done.branchKept ? "kept" : "NOT FOUND after the removal"}`, "removal lock released", `let go of ${String(freed.length)} lock(s) of lane ${lane}${freedList}`]
        return { data: { dryRun: false, worktree: plan.worktree, branch: plan.branch, dirty: plan.dirty, links: [], lockHeld: null, inUse, branchKept: done.branchKept, unlinked: done.unlinked.map((entry) => ({ path: entry.link.relative, target: entry.link.target, targetSurvived: entry.targetSurvived })), leftover: done.leftover, locks: freed }, message: summary.join("\n"), exitCode: done.branchKept ? 0 : 1 }
    },
})
