import { resolve } from "node:path"
import { Refusal } from "./errors.js"
import { captureTool, captureToolSync, runTool } from "./exec.js"
import type { RunOptions, ToolRun } from "./exec.js"
import { inOrder } from "./sequential.js"

/**
 * The configuration every harness git call runs under, whatever the user's config says: paths are printed as they are, never
 * quoted or octal-escaped (core.quotePath), and Windows paths past 260 characters work (core.longpaths).
 */
const HARNESS_CONFIG = ["-c", "core.quotePath=false", "-c", "core.longpaths=true"] as const

/**
 * What git exports to a hook to name its own repository. A git call of the harness names its repository by the folder it runs in, so it inherits none of them: with
 * GIT_DIR set, git takes the folder of the call for the top of the checkout.
 */
const REPOSITORY_ENV: ReadonlySet<string> = new Set(["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX"])

const gitEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !REPOSITORY_ENV.has(name)))

/** The one git runner: runs git under HARNESS_CONFIG and returns its exit code and output instead of throwing on a non-zero exit. */
export const captureGit = (args: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolRun> => captureTool("git", [...HARNESS_CONFIG, ...args], cwd, { ...options, baseEnv: gitEnv(options.baseEnv) })

/** captureGit for code that cannot await (opening the ledger); never throws. */
export const captureGitSync = (args: readonly string[], cwd: string, input?: string): ToolRun => captureToolSync("git", [...HARNESS_CONFIG, ...args], cwd, undefined, gitEnv(), input)

/** The top folder and the common git dir of the checkout that holds a folder, as git says them. */
export interface Checkout {
    readonly top: string
    readonly common: string
}

const CHECKOUT = ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"] as const
// Asked once a process and a folder, and kept only when git answered: a folder that is no checkout yet may become one.
const checkouts = new Map<string, Checkout>()
const coming = new Map<string, Promise<Checkout | undefined>>()
const listings = new Map<string, string>()

const checkoutFrom = (folder: string, run: ToolRun): Checkout | undefined => {
    const [top, common] = run.stdout.trim().split(/\r?\n/u)
    if (run.exitCode !== 0 || !top || !common) return undefined
    const found = { top, common }
    checkouts.set(folder, found)
    return found
}

/** The checkout of `cwd`; undefined outside a work tree (no repository, a bare one, inside `.git`). */
export const checkoutOf = (cwd: string): Promise<Checkout | undefined> => {
    const folder = resolve(cwd)
    const known = checkouts.get(folder)
    if (known !== undefined) return Promise.resolve(known)
    let asked = coming.get(folder)
    if (asked === undefined) {
        asked = captureGit(CHECKOUT, folder).then((run) => checkoutFrom(folder, run)).finally(() => { coming.delete(folder) })
        coming.set(folder, asked)
    }
    return asked
}

/** `checkoutOf` for code that cannot await. */
export const checkoutOfSync = (cwd: string): Checkout | undefined => {
    const folder = resolve(cwd)
    return checkouts.get(folder) ?? checkoutFrom(folder, captureGitSync(CHECKOUT, folder))
}

const LISTING = ["worktree", "list", "--porcelain"] as const

/** Asks what a check asks of its checkout at once, ahead of those who cannot await: nothing waits for one git to end before the next starts. */
export const primeCheckout = async (cwd: string): Promise<void> => {
    const folder = resolve(cwd)
    const [, listing] = await Promise.all([checkoutOf(folder), captureGit(LISTING, folder)])
    if (listing.exitCode === 0) listings.set(folder, listing.stdout)
}

/** `git worktree list --porcelain` of the repository of `cwd`: the primed answer, else asked now. */
export const worktreeListingSync = (cwd: string): string => listings.get(resolve(cwd)) ?? captureGitSync(LISTING, cwd).stdout

/** Runs git in `cwd` and returns its trimmed stdout, refusing when git fails. */
export const git = async (cwd: string, args: readonly string[]): Promise<string> => (await runTool("git", [...HARNESS_CONFIG, ...args], cwd, { baseEnv: gitEnv() })).stdout

/** A git run read as a verdict: whether it exited 0, with its trimmed stdout and stderr. The one wrapper of captureGit the verbs share. */
export const gitOutcome = async (cwd: string, args: readonly string[]): Promise<{ readonly ok: boolean; readonly out: string; readonly err: string }> => {
    const run = await captureGit(args, cwd)
    return { ok: run.exitCode === 0, out: run.stdout.trim(), err: run.stderr.trim() }
}

/**
 * Merges `ref` into the branch checked out at `root` (`git merge --no-edit`); a conflict is aborted, never left behind, and answered with the
 * conflicting files. The one merge-or-abort of the lane gate, the dev landing and batch landing; `options` go before the ref (a batch merges each lane
 * `--no-ff -m <message>`), none for the lane gate and the dev landing.
 */
export const mergeOrAbort = async (root: string, ref: string, options: readonly string[] = [], config: readonly string[] = []): Promise<{ readonly ok: true } | { readonly ok: false; readonly files: readonly string[]; readonly err: string }> => {
    const merge = await gitOutcome(root, [...config, "merge", "--no-edit", ...options, ref])
    if (merge.ok) return { ok: true }
    const files = (await gitOutcome(root, ["diff", "--name-only", "--diff-filter=U"])).out.split("\n").filter((file) => file !== "")
    await gitOutcome(root, ["merge", "--abort"])
    return { ok: false, files, err: merge.err }
}

/** True when the git command exits 0; for yes/no questions such as ancestry. */
export const gitSucceeds = async (cwd: string, args: readonly string[]): Promise<boolean> => (await captureGit(args, cwd)).exitCode === 0

/** The paths of a `-z` listing (NUL-separated): a path is never quoted, trimmed or split on a newline it carries. */
export const nulPaths = (listing: string): string[] => listing.split("\0").filter((path) => path !== "")

/** The top directory of the repository that holds `cwd`. */
export const repositoryRoot = async (cwd: string): Promise<string> => {
    const root = await captureGit(["rev-parse", "--show-toplevel"], cwd)
    if (root.exitCode !== 0) throw new Refusal("GIT_NOT_A_REPOSITORY", `${cwd} is not inside a git repository`)
    return root.stdout
}

/** The repository's common git dir, absolute: the same for every linked worktree of one repository. */
export const gitCommonDir = async (cwd: string): Promise<string> => git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"])

/**
 * The main checkout of the repository a folder belongs to, the one registered as the repository: a linked worktree
 * (a workflow's) is listed under it instead of becoming a project of its own. A bare common dir answers the folder itself.
 */
export const mainCheckout = async (cwd: string): Promise<string> => {
    const common = (await gitCommonDir(cwd)).trim()
    return /[\\/]\.git$/.test(common) ? common.slice(0, -".git".length - 1) : cwd
}

/** True when two paths name the same folder, however they are spelled (slashes; case on Windows). */
export const samePath = (left: string, right: string): boolean => {
    const spell = (path: string): string => {
        let slashed = resolve(path).replaceAll("\\", "/")
        while (slashed.endsWith("/")) slashed = slashed.slice(0, -1)
        return process.platform === "win32" ? slashed.toLowerCase() : slashed
    }
    return spell(left) === spell(right)
}

/** The newest commit reachable from `head` (after `since`, when given) whose message is exactly `message`; undefined when none. */
export const commitWithMessage = async (cwd: string, head: string, message: string, since?: string): Promise<string | undefined> => {
    const range = since === undefined ? head : `${since}..${head}`
    const trailer = /^Starci-Task: .+$/m.exec(message)?.[0]
    const grep = trailer === undefined ? [] : ["--grep=^" + trailer.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`) + "$"]
    const log = await git(cwd, ["log", "--max-count=200", ...grep, "--format=%H%x1f%B%x1e", range])
    const wanted = message.trim()
    for (const entry of log.split("\x1e")) {
        const [sha = "", body = ""] = entry.split("\x1f")
        if (sha.trim() !== "" && body.trim() === wanted) return sha.trim()
    }
    return undefined
}

/** The full sha of a revision. */
export const resolveSha = async (cwd: string, revision: string): Promise<string> => git(cwd, ["rev-parse", `${revision}^{commit}`])

/** The checked-out branch, or undefined on a detached HEAD. */
export const currentBranch = async (cwd: string): Promise<string | undefined> => {
    const name = await git(cwd, ["branch", "--show-current"])
    return name === "" ? undefined : name
}

/** Tracked changes in the working tree (staged or not); untracked files are ignored. */
export const trackedChanges = async (cwd: string): Promise<string[]> => {
    const names = await git(cwd, ["diff", "--name-only", "HEAD"])
    return names === "" ? [] : names.split("\n")
}

/** The committed check cache of an app: the records a gate writes back when it judges (contexts/lane/cache/what.yaml); `app push` commits them, never a lane by hand. */
export const CHECK_CACHE_DIR = ".starcistacks/cache/"
/** The harness repository's own committed check cache (contexts/lane/cache/harness.yaml): the harness gate writes it, `lane gate --push` commits it. */
export const HARNESS_CACHE_DIR = ".cache/"

/** Whether a repository path is a gate's own cache record (an app's or the harness's), never a lane's work. */
export const isCacheRecordPath = (file: string): boolean => file.startsWith(CHECK_CACHE_DIR) || file.startsWith(HARNESS_CACHE_DIR)

/** Tracked changes that are work: `trackedChanges` without the gates' own cache records, which a gate rewrites and `lane gate --push` commits, and which no lane edits by hand. */
export const trackedWorkChanges = async (cwd: string): Promise<string[]> => (await trackedChanges(cwd)).filter((file) => !isCacheRecordPath(file))

/** True when the ref exists locally (a branch, a remote-tracking branch or a tag). */
export const refExists = async (cwd: string, ref: string): Promise<boolean> => gitSucceeds(cwd, ["rev-parse", "--verify", "--quiet", ref])

/** True when `ancestor` is reachable from `descendant`. */
export const isAncestor = async (cwd: string, ancestor: string, descendant: string): Promise<boolean> =>
    gitSucceeds(cwd, ["merge-base", "--is-ancestor", ancestor, descendant])

/**
 * The base a change check compares against when none is given: the branch base. On `main` or a detached HEAD it is `origin/main`
 * when that exists, else HEAD (the working tree's own changes). On any other branch it is the latest fork point of the branch
 * from `main` or `origin/main`, whichever merge-base is newer, so a lane cut from a local main that runs ahead of origin is
 * judged on its own work, never on main's unpushed commits; HEAD when neither exists.
 */
export const branchBase = async (cwd: string): Promise<string> => {
    const branch = await currentBranch(cwd)
    const remote = (await refExists(cwd, "origin/main")) ? "origin/main" : "HEAD"
    if (branch === undefined || branch === "main") return remote
    const forks: string[] = []
    await inOrder(["main", "origin/main"], async (trunk) => {
        if (!(await refExists(cwd, trunk))) return
        const run = await captureGit(["merge-base", "HEAD", trunk], cwd)
        if (run.exitCode === 0 && run.stdout.trim() !== "") forks.push(run.stdout.trim())
    })
    const newest = await forks.reduce<Promise<string | undefined>>(async (best, fork) => {
        const current = await best
        return current === undefined || (await isAncestor(cwd, current, fork)) ? fork : current
    }, Promise.resolve(undefined))
    return newest ?? "HEAD"
}

/** Files that differ between `base` and the working tree, plus untracked files, repository-relative with forward slashes. */
export const changedFiles = async (cwd: string, base: string): Promise<string[]> => {
    const committed = await git(cwd, ["diff", "--name-only", base])
    const untracked = await git(cwd, ["ls-files", "--others", "--exclude-standard"])
    const files = [...committed.split("\n"), ...untracked.split("\n")].map((file) => file.trim()).filter((file) => file !== "")
    return [...new Set(files)].sort((left, right) => left.localeCompare(right))
}
