import { existsSync } from "node:fs"
import { join } from "node:path"
import { Refusal } from "../errors.js"
import { appCli } from "../../core/landing/land-profile.js"
import { installWorktree } from "../../core/landing/lane-install.js"
import { devSyncForRepo, loadDevSettings } from "../../core/services/machines.js"
import { prepareTree } from "../../core/dependencies/prepare-tree.js"
import { gateLock, withLock } from "../../core/resources/locks.js"
import { lanesRoot } from "../../core/resources/lanes.js"
import { planRemoval, removeWorktree } from "../../core/worktree/worktree-remove.js"
import { worktreeGit } from "../../core/worktree/worktree-turn.js"

/**
 * Runs `work` in a detached worktree of the app `repo` at `sha` under the lanes folder (`_<holder>`), installed as a lane is (the shared install, else npm ci)
 * and prepared (codegen, build:modules), so the app's own CLI (`appCli`) and its pre-push hook judge that very tree; the worktree is
 * removed by the lane removal (links unlinked first) whatever happens. `label` names the refusals' step (`DEV_PROMOTE`, `APP_RELEASE_AUTO`).
 */
export const inAppWorktree = async <T>(given: { readonly repo: string; readonly sha: string; readonly lanes: string; readonly holder: string; readonly label: string; readonly say: (line: string) => void }, work: (tree: string, spawned: (pid: number) => void) => Promise<T>): Promise<T> => {
    const { repo, sha, lanes, holder, label, say } = given
    const slots = lanesRoot(lanes)
    const tree = join(lanes, `_${holder}`)
    const added = await worktreeGit(repo, ["add", "--detach", tree, sha])
    if (added.exitCode !== 0) throw new Refusal(`${label}_WORKTREE`, `git worktree add ${tree}: ${added.stderr.trim()}`)
    try {
        await installWorktree({ root: tree, holder, slots, wait: undefined, ref: "origin/dev", force: false, devSyncCheckout: devSyncForRepo(loadDevSettings().devSync, repo).checkout, say })
        const prepared = await prepareTree(tree, `${holder} ${sha.slice(0, 9)}`)
        if (prepared.failure !== undefined) throw new Refusal(`${label}_PREPARE`, `${prepared.failure.command} exited ${String(prepared.failure.exitCode)} at ${sha.slice(0, 10)}: ${prepared.failure.output.split("\n").slice(-3).join(" ")}`)
        if (!existsSync(appCli(tree))) throw new Refusal(`${label}_NO_APP_CLI`, `${appCli(tree)} is missing after the install: the app pins starci-harness`)
        return await withLock(slots, gateLock(holder), { lane: holder, say }, (held) => work(tree, held.spawned))
    } finally {
        try {
            await removeWorktree(await planRemoval(tree, repo, true), holder, () => undefined)
        } catch (error) {
            say(`the worktree ${tree} was kept (${error instanceof Error ? error.message : String(error)}): starci lane remove ${tree} --execute`)
        }
    }
}
