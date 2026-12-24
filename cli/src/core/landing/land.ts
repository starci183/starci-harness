import { realpathSync } from "node:fs"
import { gitCommonDir, samePath } from "../../shared/git.js"
import { listProcesses } from "../../shared/process-table.js"
import { processBlockReason } from "../worktree/reap.js"
import { isBusyFailure } from "../worktree/worktree-busy.js"
import { planRemoval, removeWorktree } from "../worktree/worktree-remove.js"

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
