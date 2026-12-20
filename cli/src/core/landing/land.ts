import { existsSync, realpathSync, symlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { gitCommonDir, samePath } from "../../shared/git.js"
import { linkCachedInstall, lockfileFolders, modulesFolders } from "../dependencies/install-cache.js"
import { listProcesses } from "../../shared/process-table.js"
import { processBlockReason } from "../worktree/reap.js"
import { isBusyFailure } from "../worktree/worktree-busy.js"
import { planRemoval, removeWorktree } from "../worktree/worktree-remove.js"

/**
 * Gives a worktree an install without running npm, for each node_modules folder of the target and each lockfile folder of
 * the worktree: from the shared install cache when it holds the key of that folder's lockfile (core/dependencies/install-cache.ts
 * linkCachedInstall, as a clean verify gets it), else linked to the target's own folder when it has one (a junction on Windows,
 * a symlink elsewhere). Returns the folders made, relative to the worktree.
 */
export const linkInstall = (target: string, worktree: string): string[] => {
    const folders = new Set([...modulesFolders(target), ...lockfileFolders(worktree).map((folder) => (folder === "." ? "node_modules" : `${folder}/node_modules`))])
    return [...folders].flatMap((folder) => {
        const path = join(worktree, folder)
        if (!existsSync(dirname(path)) || existsSync(path)) return []
        if (linkCachedInstall(dirname(path))) return [folder]
        if (!existsSync(join(target, folder))) return []
        symlinkSync(join(target, folder), path, process.platform === "win32" ? "junction" : "dir")
        return [folder]
    })
}

/** Remove a registered checkout only after proving its repository and checking for live holders. */
export const removeWorktreeFolder = async (repo: string, path: string, verify?: () => Promise<void>): Promise<{ readonly removed: boolean; readonly busy: boolean; readonly detail: string }> => {
    try {
        const plan = await planRemoval(path, process.cwd(), true)
        const common = realpathSync(await gitCommonDir(repo))
        if (!samePath(common, realpathSync(await gitCommonDir(plan.worktree)))) return { removed: false, busy: false, detail: "foreign repository" }
        const processes = await listProcesses(true)
        const holder = typeof processes === "string" ? "process inventory unavailable" : processBlockReason(realpathSync(path), processes)
        if (holder !== undefined) return { removed: false, busy: true, detail: holder }
        await verify?.()
        await removeWorktree(plan, "cleanup", () => undefined)
        return { removed: true, busy: false, detail: "removed, branch retained" }
    } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : String(error)
        return { removed: false, busy: isBusyFailure(detail), detail }
    }
}
