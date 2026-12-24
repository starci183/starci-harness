import { Refusal } from "../../shared/errors.js"
import type { ToolRun } from "../../shared/exec.js"
import { captureGitSync } from "../../shared/git.js"
import { asToolRun, run as runHeavy } from "../../shared/heavy/index.js"
import { isOutOfMemory } from "./lane-state.js"
import { cacheLaneInstall, followsBase, sharedInstall } from "../dependencies/shared-install.js"
import { installLock, withLock } from "../resources/locks.js"
import { devSyncForRepo, loadDevSettings } from "../services/machines.js"
import { healWorktreeHooks } from "../worktree/worktree.js"

/**
 * The install of a worktree of an app before it is checked or pushed (contexts/authority/lanes.md "The install of a fresh lane is shared"): under the
 * lock of its folder, its node_modules by hard links from the repository's install cache when its lockfiles equal a reference install, else `npm ci` under the heavy
 * governor, whose result fills the cache for the next worktree when the lockfiles follow `ref`. `lane gate` and `dev promote` install through it.
 */

/** Where a worktree's node_modules came from. */
export type InstallSource = "shared" | "npm ci"

/** What an install needs: the lanes folder, the lane it is for, how long to wait for the folder's lock, the ref whose lockfiles a reusable install follows. */
export interface InstallWorktree {
    readonly root: string
    readonly holder: string
    readonly slots: string
    readonly wait: number | undefined
    /** The ref the tree's lockfiles must equal for its own `npm ci` to fill the install cache (origin/dev, or the integration branch). */
    readonly ref: string
    /** `npm ci` whatever the cache holds (`lane gate --install`). */
    readonly force: boolean
    /** False: no lifecycle script runs. Such an install neither comes from the cache nor fills it, since the cache holds what the scripts made too. */
    readonly scripts?: boolean | undefined
    /** The app's dev sync checkout, a fill source of the cache (never a link source). */
    readonly devSyncCheckout: string | undefined
    readonly say: (line: string) => void
    /** Runs one npm command of the install in `root` (default: under the heavy governor); `starci npm ci` hands its own, whose output and exit code reach the caller. */
    readonly npm?: ((args: readonly string[], label: string, spawned: (pid: number) => void) => Promise<ToolRun>) | undefined
}

/** The dev checkout this machine's local settings name for the repository of `root` (the dev sync's), when they name one. */
export const devSyncCheckoutOf = (root: string): string | undefined => {
    try {
        const main = captureGitSync(["worktree", "list", "--porcelain"], root).stdout.split(/\r?\n/).find((line) => line.startsWith("worktree "))?.slice("worktree ".length).trim()
        return devSyncForRepo(loadDevSettings().devSync, main ?? root).checkout
    } catch {
        return undefined
    }
}

/** Installs `root`; refuses LANE_GATE_INSTALL with the tail of a failed `npm ci`. */
export const installWorktree = async (given: InstallWorktree): Promise<InstallSource> => {
    const { root, holder, slots, wait, say } = given
    const npm = given.npm ?? ((args, label, spawned) => runHeavy({ kind: "install", label, cwd: root, argv: ["npm", ...args], onSpawn: spawned }).then(asToolRun))
    const source = await withLock(slots, installLock(root), { lane: holder, waitSeconds: wait, say }, async (held) => {
        const runScript = async (script: string): Promise<boolean> => (await npm(["run", script, "--ignore-scripts", "--silent"], `${holder}: npm run ${script}`, held.spawned)).exitCode === 0
        const own = given.force || given.scripts === false
        if (own) say(`${given.force ? "--install" : "--ignore-scripts"}: npm ci, no shared install`)
        else {
            const shared = await sharedInstall(root, { lanes: slots, say, runScript, devSyncCheckout: given.devSyncCheckout })
            if (shared.status === "linked") {
                say(`node_modules from the shared install ${shared.key} (${String(shared.files)} files, ${String(shared.copied)} copied, ${String(Math.round(shared.ms / 100) / 10)}s), no npm ci; lifecycle: ${shared.scripts.join(", ") || "none"}`)
                return "shared"
            }
            say(`shared install not used (${shared.reason}); npm ci`)
        }
        say("npm ci")
        const run = await npm(["ci", "--no-audit", "--no-fund", ...(given.scripts === false ? ["--ignore-scripts"] : [])], `${holder}: npm ci`, held.spawned)
        if (run.exitCode !== 0) throw new Refusal("LANE_GATE_INSTALL", `npm ci exited ${String(run.exitCode)}${isOutOfMemory(run.exitCode, run.stderr) ? " (out of memory: run it again once the host has RAM)" : ""}: ${run.stderr.split("\n").slice(-3).join(" ")}`)
        // A tree whose lockfiles equal the line's holds the install every next worktree wants: cache it once.
        if (!own && followsBase(root, given.ref)) say(await cacheLaneInstall(root, slots))
        return "npm ci"
    })
    // The install writes the hooks folder when the app has a prepare script; a tree still without it gets it here, since git would skip every hook in silence.
    await healWorktreeHooks(root, root).catch((error: unknown) => { say(`the hooks were not written: ${error instanceof Error ? error.message : String(error)}`) })
    return source
}
