import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, isAbsolute, join, relative, resolve } from "node:path"
import { pidAlive } from "../../shared/exec.js"
import { captureGit, mainCheckout, samePath } from "../../shared/git.js"
import { unlinkCheckoutLinks } from "../dependencies/install-cache.js"
import { cleanCheckoutsPath } from "../../shared/state/ledger.js"
import { inOrder } from "../../shared/sequential.js"
import { worktreeGit } from "../worktree/worktree-turn.js"
import { Refusal } from "../../shared/errors.js"
const VERIFY_PREFIX = "starci-verify-"
export const VERIFY_INFRA = "VERIFY_INFRA"
const removeWorktree = async (root: string, dir: string): Promise<void> => {
    // Every link the checkout holds (the install's, and any a setup command made) is unlinked first, link only, so neither
    // git's removal nor the recursive delete below can reach the cache or any folder a link names.
    unlinkCheckoutLinks(dir)
    await worktreeGit(root, ["remove", "--force", dir])
    rmSync(dir, { recursive: true, force: true })
}

const verifierPid = (dir: string): number | undefined => {
    const pid = /-p(\d+)-[^-]*$/.exec(basename(dir))?.[1]
    return pid === undefined ? undefined : Number(pid)
}

/** Removes this repository's clean-verify checkouts whose verifier is gone (a killed verify leaves its worktree); returns them. */
export const pruneVerifyWorktrees = async (root: string, repositoryOnly = false): Promise<string[]> => {
    const listing = await captureGit(["worktree", "list", "--porcelain"], root)
    const main = await mainCheckout(root)
    const dirs = [...listing.stdout.matchAll(/^worktree (.+)$/gm)].map((match) => (match[1] ?? "").trim()).filter((dir) => {
        const caller = relative(dir, process.cwd())
        const containsCaller = caller === "" || (!caller.startsWith("..") && !isAbsolute(caller))
        return basename(dir).startsWith(VERIFY_PREFIX) && !samePath(dir, main) && !containsCaller
    })
    const gone = (dir: string): boolean => {
        const pid = verifierPid(dir)
        return pid === undefined || (pid !== process.pid && !pidAlive(pid))
    }
    const pruned = dirs.filter(gone)
    await inOrder(pruned, (dir) => removeWorktree(root, dir))
    await worktreeGit(root, ["prune"])
    // A repository-scoped collector cannot attribute unlisted host-wide temporary folders to this repository.
    if (repositoryOnly) return pruned
    // A folder git no longer lists (its removal failed half-way, EBUSY) is left behind in the checkouts folder, or in the system
    // temp folder where earlier builds made checkouts; once its verifier is gone it is removed too, every link in it unlinked first.
    const listed = new Set(dirs.map((dir) => resolve(dir).toLowerCase()))
    const strays = [cleanCheckoutsPath(), tmpdir()].flatMap((folder) =>
        existsSync(folder) ? readdirSync(folder).filter((name) => name.startsWith(VERIFY_PREFIX)).map((name) => join(folder, name)) : [],
    ).filter((dir) => !listed.has(resolve(dir).toLowerCase()) && gone(dir))
    for (const dir of strays) {
        try {
            unlinkCheckoutLinks(dir)
            rmSync(dir, { recursive: true, force: true })
        } catch {
            // A file Windows still holds: the next prune tries again.
        }
    }
    return [...pruned, ...strays.filter((dir) => !existsSync(dir))]
}
export const inCleanCheckout = async <T>(root: string, commit: string, name: string, work: (dir: string) => Promise<T>): Promise<T> => {
    const base = cleanCheckoutsPath()
    mkdirSync(base, { recursive: true })
    const dir = mkdtempSync(join(base, `${VERIFY_PREFIX}${name}-p${String(process.pid)}-`))
    try {
        const added = await worktreeGit(root, ["add", "--detach", dir, commit])
        if (added.exitCode !== 0) throw new Refusal("CLI_TOOL_FAILED", `git worktree add ${dir} ${commit.slice(0, 10)}: ${added.stderr.trim()}`)
        return await work(dir)
    } finally {
        // A cleanup that fails (a file Windows still holds: EBUSY) must not replace the verdict; the next verify's
        // pruneVerifyWorktrees removes the folder once this pid is gone.
        await removeWorktree(root, dir).catch(() => undefined)
        await worktreeGit(root, ["prune"]).catch(() => undefined)
    }
}
