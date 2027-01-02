import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { captureGit, git, isAncestor, mainCheckout, refExists, samePath } from "../../shared/git.js"
import { LANDED_TRAILER } from "../../shared/lane/lane-state.js"
import { atOnce } from "../../shared/sequential.js"
import type { HostProcess } from "../../shared/process-table.js"
import { stagingPath } from "./pull-stage.js"
import { processBlockReason } from "./worktree-reap.js"

/** How long a worktree must have been left alone: an agent that thinks or waits between two commands runs no process in it. */
export const LANDED_QUIET_MS = 2 * 3_600_000

/** What the collector finds of one linked worktree: whether it may go, and why it may or stays. */
export interface Landed {
    readonly path: string
    readonly branch: string | null
    readonly due: boolean
    readonly reason: string
}

/** One linked worktree as git lists it. */
interface Linked {
    readonly path: string
    readonly branch: string | null
    readonly head: string
    readonly locked: boolean
}

/** What every worktree of one repository is judged against, read once. */
interface Ground {
    readonly root: string
    /** The branch the work lands on. */
    readonly trunk: string
    readonly tree: string
    /** The commits a landing named as the head of its lane. */
    readonly heads: ReadonlySet<string>
    readonly linked: readonly Linked[]
    /** The worktree whose folder holds a linked `node_modules`, by the real folder that link names. */
    readonly borrowed: readonly { readonly by: string; readonly target: string }[]
    readonly callers: readonly string[]
    readonly processes: readonly HostProcess[]
    readonly now: number
}

const listLinked = async (root: string): Promise<Linked[]> => {
    const main = await mainCheckout(root)
    return (await git(root, ["worktree", "list", "--porcelain"]))
        .split(/\r?\n\r?\n/u)
        .map((block) => ({
            path: /^worktree (.+)$/mu.exec(block)?.[1]?.trim() ?? "",
            branch: /^branch refs\/heads\/(.+)$/mu.exec(block)?.[1]?.trim() ?? null,
            head: /^HEAD (\S+)$/mu.exec(block)?.[1] ?? "",
            locked: /^locked\b/mu.test(block),
        }))
        .filter(({ path, head }) => path !== "" && head !== "" && !samePath(path, main) && !samePath(path, stagingPath(main)) && statSync(path, { throwIfNoEntry: false })?.isDirectory() === true)
}

/** The installs a worktree takes from elsewhere by a link: its own `node_modules` and that of each folder at its top. */
const linksOf = (path: string): string[] => {
    const tops = readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git").map((entry) => join(path, entry.name))
    return [path, ...tops].map((folder) => join(folder, "node_modules")).flatMap((link) => {
        if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() !== true) return []
        try {
            return [realpathSync(link)]
        } catch {
            return [resolve(link, "..", readlinkSync(link))]
        }
    })
}

const within = (folder: string, path: string): boolean => {
    const rel = relative(folder, path)
    return rel === "" || (!rel.startsWith("..") && !rel.includes(":"))
}

/** Whether everything a commit holds is in the trunk: as its ancestor, as the head a landing names, or because merging it would change nothing. */
const isIn = async ({ root, trunk, tree, heads }: Ground, head: string): Promise<boolean> => {
    if (heads.has(head) || (await isAncestor(root, head, trunk))) return true
    const merged = await captureGit(["merge-tree", "--write-tree", "--no-messages", trunk, head], root)
    return merged.exitCode === 0 && merged.stdout.trim() === tree
}

/** When git last wrote for this worktree: a commit, a checkout, an add. */
const lastUsed = async (path: string): Promise<number> => {
    const folder = await git(path, ["rev-parse", "--path-format=absolute", "--git-dir"])
    return Math.max(...["HEAD", "index", "logs/HEAD"].map((name) => statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? 0))
}

/** Work the trunk does not have: what landing it would change and how far the trunk went on without it, so the coordinator sees which branch to land next. */
const unlanded = async ({ root, trunk }: Ground, one: Linked, changed: number): Promise<string> => {
    const merged = await captureGit(["merge-tree", "--write-tree", "--no-messages", "--name-only", trunk, one.head], root)
    const [tree = "", ...conflicts] = merged.stdout.split(/\r?\n/u).filter((line) => line !== "")
    const files = (await git(root, ["diff", "--name-only", trunk, tree])).split("\n").filter((line) => line !== "").length
    const behind = (await git(root, ["rev-list", "--count", `${one.head}..${trunk}`])).trim()
    const state = changed > 0 ? `half done, ${String(changed)} files not committed` : "committed, ready to land"
    return `${state}: ${String(files)} files for ${trunk}, ${String(conflicts.length)} of them in conflict, ${behind} commits behind`
}

/** Why a worktree stays; undefined when it may go. The cheap questions come first. */
const keptFor = async (ground: Ground, one: Linked): Promise<string | undefined> => {
    // A removal by hand leaves such a folder; git answers no question in it, and one of them must not stop the judging of the others.
    if (!existsSync(join(one.path, ".git"))) return "its .git is gone: look at what it still holds, then name it with --path"
    if (one.locked) return "locked in git by the one who made it"
    if (one.branch === "main" || one.branch === "dev") return `the checkout of ${one.branch}`
    if (ground.callers.some((caller) => within(one.path, caller))) return "this command runs in it"
    const held = processBlockReason(realpathSync(one.path), ground.processes)
    if (held !== undefined) return held
    const quiet = ground.now - (await lastUsed(one.path))
    if (quiet < LANDED_QUIET_MS) return `used ${String(Math.round(quiet / 60_000))} minutes ago`
    const changed = (await git(one.path, ["--no-optional-locks", "status", "--porcelain"])).split("\n").filter((line) => line !== "").length
    if (!(await isIn(ground, one.head))) return unlanded(ground, one, changed)
    if (changed > 0) return `${String(changed)} files of it are not committed`
    const borrower = ground.borrowed.find(({ by, target }) => !samePath(by, one.path) && within(realpathSync(one.path), target))
    return borrower === undefined ? undefined : `${borrower.by} uses its node_modules`
}

/** Every linked worktree of a repository and whether it may go: its work is in the trunk, nothing in it is uncommitted, and nobody uses it. Nothing when there is no trunk. */
export const landedWorktrees = async (root: string, given: { readonly processes: readonly HostProcess[]; readonly callers: readonly string[]; readonly now?: number; readonly only?: string }): Promise<Landed[]> => {
    const linked = await listLinked(root)
    const trunk = (await refExists(root, "origin/dev")) ? "origin/dev" : "origin/main"
    if (linked.length === 0 || !(await refExists(root, trunk))) return []
    const named = await git(root, ["log", trunk, `--format=%(trailers:key=${LANDED_TRAILER},valueonly)`, "--since=90.days"])
    const ground: Ground = {
        root, trunk, linked,
        tree: await git(root, ["rev-parse", `${trunk}^{tree}`]),
        heads: new Set([...named.matchAll(/\b[0-9a-f]{40}\b/gu)].map(([sha]) => sha)),
        borrowed: linked.flatMap(({ path }) => linksOf(path).map((target) => ({ by: path, target }))),
        callers: given.callers, processes: given.processes, now: given.now ?? Date.now(),
    }
    const judged = linked.filter(({ path }) => given.only === undefined || samePath(path, given.only))
    return atOnce(judged, async (one) => {
        const kept = await keptFor(ground, one)
        return { path: one.path, branch: one.branch, due: kept === undefined, reason: kept ?? `everything in it is in ${trunk}` }
    }, 4)
}
