import { chmodSync, cpSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { isAbsolute, join, relative, resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureNpm, captureTool } from "../../shared/exec.js"
import { withHeavySlot } from "../resources/heavy.js"
import { captureGit, mainCheckout, repositoryRoot } from "../../shared/git.js"

/**
 * The repository's own hooks folder, relative to the checkout, when `core.hooksPath` names one inside the repository
 * (a product that generates its hooks, such as husky's `.husky/_`, gitignored); undefined when none is set or it points outside.
 * The setting lives in the shared git config, so every worktree of the repository reads the same value.
 */
export const declaredHooksPath = async (checkout: string): Promise<string | undefined> => {
    const run = await captureGit(["config", "--get", "core.hooksPath"], checkout)
    const declared = run.exitCode === 0 ? run.stdout.trim() : ""
    if (declared === "") return undefined
    const inside = relative(checkout, resolve(checkout, declared))
    return inside === "" || inside.startsWith("..") || isAbsolute(inside) ? undefined : inside
}

/** True when the product's package.json declares a `prepare` script, the installer that generates its hooks. */
const declaresPrepare = (checkout: string): boolean => {
    try {
        const manifest = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }
        return typeof manifest.scripts?.prepare === "string"
    } catch {
        return false
    }
}

/** The file names git runs as hooks (githooks(5)); any other file of a hooks folder is a helper a hook sources. */
const GIT_HOOKS: ReadonlySet<string> = new Set([
    "applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg",
    "post-commit", "pre-rebase", "post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive",
    "post-update", "reference-transaction", "push-to-checkout", "pre-auto-gc", "post-rewrite", "sendemail-validate",
    "fsmonitor-watchman", "p4-changelist", "p4-prepare-changelist", "p4-post-changelist", "p4-pre-submit", "post-index-change",
])

/** The generated hooks folder husky installs into when nothing else names one. */
const HUSKY_FOLDER = ".husky/_"

/** True when the checkout declares husky: a tracked `.husky` folder holding a hook, or a `prepare` script that runs husky. */
export const declaresHusky = (checkout: string): boolean => {
    try {
        const manifest = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }
        const prepare = manifest.scripts?.prepare
        if (typeof prepare === "string" && /\bhusky\b/.test(prepare)) return true
    } catch {
        // No readable manifest: the hooks folder alone decides.
    }
    const folder = join(checkout, ".husky")
    return existsSync(folder) && readdirSync(folder).some((name) => GIT_HOOKS.has(name))
}

/**
 * The hooks folder a checkout must carry, relative to it: the one `core.hooksPath` names, else husky's generated folder when the
 * checkout declares husky. An unset setting would otherwise leave every commit of the worktree without its gate, and say nothing.
 */
export const requiredHooksPath = async (checkout: string): Promise<string | undefined> => (await declaredHooksPath(checkout)) ?? (declaresHusky(checkout) ? HUSKY_FOLDER : undefined)

/**
 * Installs husky into a worktree from the main checkout's own copy (`node <main>/node_modules/husky/bin.js`, run in the worktree: it
 * writes `.husky/_` there and sets `core.hooksPath`), for a worktree with no `node_modules` of its own where `npm run prepare` cannot
 * find husky. Returns false when the main checkout has no husky or the install failed.
 */
const installHuskyFromMain = async (root: string, worktree: string): Promise<boolean> => {
    try {
        const home = join(await mainCheckout(root), "node_modules", "husky")
        const manifest = JSON.parse(readFileSync(join(home, "package.json"), "utf8")) as { version?: string; bin?: string | Record<string, string> }
        const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.husky
        if (bin === undefined) return false
        const major = Number.parseInt(manifest.version ?? "0", 10)
        const run = await captureTool(process.execPath, [join(home, bin), ...(major >= 9 ? [] : ["install"])], worktree, { timeoutMs: 60_000 })
        return run.exitCode === 0
    } catch {
        return false
    }
}

/**
 * The hooks of a folder git skips on this host: a hook file without the owner's execute bit, which git on Linux and macOS
 * ignores with only a hint. Git for Windows runs a hook whatever its mode, so none is skipped there.
 */
const skippedHooks = (folder: string): string[] => {
    if (process.platform === "win32") return []
    return readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && GIT_HOOKS.has(entry.name) && (statSync(join(folder, entry.name)).mode & 0o100) === 0)
        .map((entry) => entry.name)
}

/**
 * Gives a fresh worktree the hooks its product declares, ready to run. A generated, gitignored hooks folder
 * (`core.hooksPath=.husky/_`) is not in a new `git worktree add`, so the product's commit gate would silently never run there.
 * A product that declares husky gets it installed even when `core.hooksPath` was never set: by husky of the main checkout, which needs
 * no `node_modules` in the worktree and no place in the memory queue; else by the product's own installer (its `prepare` script);
 * failing both the folder is copied from the main checkout (real files, never a junction or a symlink). A hook either way gets
 * the execute bit git needs to run it (a hook written by a script that set no mode is otherwise skipped). Returns the hooks folder,
 * or undefined when the repository declares none. Whether it now exists and runs is judged by assertWorktreeHooks, so a failed
 * install never passes as a gate.
 */
export const materialiseHooks = async (root: string, worktree: string): Promise<string | undefined> => {
    const hooks = (await declaredHooksPath(root)) ?? (declaresHusky(worktree) ? HUSKY_FOLDER : undefined)
    if (hooks === undefined) return hooks
    const folder = join(worktree, hooks)
    const hooksPathSet = async (): Promise<boolean> => (await declaredHooksPath(worktree)) !== undefined
    if ((!existsSync(folder) || !(await hooksPathSet())) && declaresHusky(worktree)) await installHuskyFromMain(root, worktree)
    if (!existsSync(folder) && declaresPrepare(worktree)) await withHeavySlot("build", "npm run prepare", worktree, { timeoutMs: 120_000, restartable: false }, (held) => captureNpm(["run", "--silent", "prepare"], worktree, held.options)).catch(() => undefined)
    if (!existsSync(folder)) {
        const source = join(await mainCheckout(root), hooks)
        if (existsSync(source)) cpSync(source, folder, { recursive: true, dereference: true })
    }
    if (existsSync(folder)) for (const hook of skippedHooks(folder)) chmodSync(join(folder, hook), statSync(join(folder, hook)).mode | 0o111)
    return hooks
}

/** The seat start's step on the worker's checkout: heal its generated hooks (materialiseHooks), then refuse a checkout that still would skip the product's gate (assertWorktreeHooks). */
export const healWorktreeHooks = async (root: string, checkout: string): Promise<void> => {
    await materialiseHooks(root, checkout)
    await assertWorktreeHooks(checkout)
}

/** The hooks folder the checkout must carry and why git would skip its hooks; undefined when the repository declares none or they run. */
const missingHooks = async (worktree: string): Promise<{ readonly hooks: string; readonly missing: readonly string[] } | undefined> => {
    const declared = await declaredHooksPath(worktree)
    const hooks = declared ?? (declaresHusky(worktree) ? HUSKY_FOLDER : undefined)
    if (hooks === undefined) return undefined
    const folder = join(worktree, hooks)
    const missing = existsSync(folder) ? skippedHooks(folder).map((hook) => `${join(folder, hook)} is not executable`) : [`${folder} does not exist`]
    if (declared === undefined) missing.push("core.hooksPath is not set, so git never looks there")
    return missing.length === 0 ? undefined : { hooks, missing }
}

/** The command that writes the hooks folder of a checkout. */
export const HOOKS_COMMAND = "starci lane hooks"

/** Set for the commands a reminded command starts, so one run says it once: the checkout it was said for. */
const REMINDED_ENV = "STARCI_HOOKS_REMINDED"

/**
 * The one line that says commits in the checkout of `cwd` are not judged, or undefined: git skips every hook of a missing hooks folder without a word.
 * A reminder, never a refusal, and never a failure of the command that asks. A CI runner commits nothing, so nothing is said there.
 */
export const hooksReminder = async (cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> => {
    if (env.CI === "true" || env.CI === "1") return undefined
    try {
        const root = await repositoryRoot(cwd)
        if (env[REMINDED_ENV] === root) return undefined
        const found = await missingHooks(root)
        if (found === undefined) return undefined
        env[REMINDED_ENV] = root
        return `starci: commits in ${root} are NOT judged: ${found.missing.join(", ")}, so git skips the hooks without a word; run ${HOOKS_COMMAND} there`
    } catch {
        return undefined
    }
}

/**
 * Refuses WORKTREE_HOOKS_MISSING when the repository declares a hooks folder the worktree lacks, declares husky without setting
 * `core.hooksPath` to it, or holds a hook git would skip there: either way its commits would skip the product's own gate.
 */
export const assertWorktreeHooks = async (worktree: string): Promise<void> => {
    const found = await missingHooks(worktree)
    if (found === undefined) return
    const { hooks, missing } = found
    throw new Refusal(
        "WORKTREE_HOOKS_MISSING",
        `the product's hooks are ${hooks} but ${missing.join(", ")}, so commits in ${worktree} would skip the product's pre-commit gate; run the product's installer (its prepare script, or husky of the main checkout) there, or copy ${hooks} from the main checkout with its modes, then retry`,
    )
}
