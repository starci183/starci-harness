import { basename, join } from "node:path"
import { parse } from "yaml"
import { Refusal, asRefusal } from "../errors.js"
import { captureTool } from "../exec.js"
import type { ToolRun } from "../exec.js"
import { gitOutcome, mainCheckout } from "../git.js"
import { appCli } from "./land-profile.js"
import { holderLine, landPaths, releaseLockFile, writeJsonWhole } from "./lane-state.js"
import { takeLiveLock } from "../config/lanes.js"
import { trainStop } from "./owed-check.js"
import { isHarnessCheckout } from "../harness-checkout.js"
import { inAppWorktree } from "./app-worktree.js"

/**
 * An app's release with no human step (contexts/release/train/app-release.yaml). The dev CI
 * watcher (`lane ci-watch`, command/lane/dev-ci-watch.ts) runs it on this machine when the CI of the dev commit a landing pushed is green. The release is the one an
 * app session ran by hand, every gate kept: a clean worktree at dev's green tip, `starci app check --release --execute` there (the cache warm round, every row of
 * the release, the L4 record and the annotated tag) and `starci app release push --execute` (main and the tag in one atomic push through the app's own pre-push
 * hook, never forced). What is released is data, as on the harness, where a version npm does not serve publishes: dev's `package.json` version, once no
 * release tag names it. A dev whose version is released already releases nothing until a lane raises it.
 */

/** Where a release stopped: dev moved past the green commit, its version is released, a landing in it still owes its full check, another release of the app runs, or released. */
export type AutoReleaseState = "moved" | "released-already" | "owed" | "busy" | "would-release" | "released"

/** What one automatic release found and did. */
export interface AutoRelease {
    readonly state: AutoReleaseState
    readonly repo: string
    readonly dev: string
    readonly tag: string
    readonly lines: readonly string[]
}

/** The seams of an automatic release, real by default; a spec hands in its own. */
export interface AutoReleaseDeps {
    readonly git: (cwd: string, args: readonly string[]) => Promise<{ readonly ok: boolean; readonly out: string; readonly err: string }>
    /** Takes the app's release lock; false when another release of the app holds it. */
    readonly lock: (file: string) => boolean
    readonly unlock: (file: string) => void
    /** `app check --release --execute`, then `app release push --execute`, in a worktree at `sha`: the first failing step's run, or undefined when both are green. */
    readonly release: (repo: string, sha: string, lanes: string, say: (line: string) => void) => Promise<{ readonly step: string; readonly run: ToolRun } | undefined>
    /** Records a failed release where the owner's channel reads it (command/host/release-notices.ts). */
    readonly record: (file: string, failure: ReleaseFailure) => void
}

/** A failed automatic release, as recorded under `<lanes>/_land-status/_release/`. */
export interface ReleaseFailure {
    readonly schema: "starci/app-release-failure"
    readonly repo: string
    readonly sha: string
    readonly tag: string
    readonly step: string
    readonly reason: string
    readonly at: string
}

/** The release lock of one app in a lanes folder: one release of an app at a time. Pure. */
export const releaseLock = (lanes: string, repo: string): string => join(lanes, `_app-release-${basename(repo)}.lock`)

/** Where a failed release of `sha` is recorded. Pure. */
export const failureFile = (lanes: string, repo: string, sha: string): string => join(landPaths(lanes).status, "_release", `${basename(repo)}-${sha.slice(0, 12)}.json`)

/** The release tag of `version`: the declaration's `release.tagPrefix` (default `v`) and the version. Pure. */
export const releaseTag = (declaration: string, version: string): string => {
    const parsed: unknown = declaration === "" ? {} : parse(declaration)
    const release = typeof parsed === "object" && parsed !== null ? (parsed as { release?: { tagPrefix?: unknown } }).release : undefined
    const prefix = typeof release?.tagPrefix === "string" ? release.tagPrefix : "v"
    return `${prefix}${version}`
}

const tail = (run: ToolRun): string => `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-6).join(" ").slice(0, 700)

/**
 * Releases the app at `repo` when dev's tip is `sha` (the commit whose CI is green) and its version has no release tag yet. Refuses APP_RELEASE_AUTO_RED with
 * the failing step when the release check or the push is red: the failure is recorded for the owner's channel, and nothing past the red step is pushed (the
 * release check pushes at most the cache commit its warm round lands on dev, as by hand).
 */
export const autoRelease = async (given: { readonly repo: string; readonly lanes: string; readonly sha?: string | undefined; readonly execute: boolean; readonly say?: (line: string) => void }, deps: AutoReleaseDeps): Promise<AutoRelease> => {
    const { repo, lanes, execute } = given
    const say = given.say ?? (() => undefined)
    const fetched = await deps.git(repo, ["fetch", "--quiet", "--tags", "origin", "main", "dev"])
    if (!fetched.ok) throw new Refusal("APP_RELEASE_AUTO_FETCH", `git fetch origin main dev: ${fetched.err}`)
    const dev = (await deps.git(repo, ["rev-parse", "origin/dev"])).out
    if (dev === "") throw new Refusal("APP_RELEASE_AUTO_NO_DEV", `${repo} has no origin/dev`)
    const manifest = await deps.git(repo, ["show", `${dev}:package.json`])
    const version = manifest.ok ? (JSON.parse(manifest.out) as { version?: unknown }).version : undefined
    if (typeof version !== "string" || version === "") throw new Refusal("APP_RELEASE_AUTO_NO_VERSION", `package.json at dev ${dev.slice(0, 9)} names no version`)
    const tag = releaseTag((await deps.git(repo, ["show", `${dev}:.starcistacks/application-stacks.yaml`])).out, version)
    const at = { repo, dev, tag }
    if (given.sha !== undefined && given.sha !== dev) return { ...at, state: "moved", lines: [`dev moved past ${given.sha.slice(0, 9)} (now ${dev.slice(0, 9)}): the green CI of the newer tip releases it`] }
    if ((await deps.git(repo, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`])).ok) return { ...at, state: "released-already", lines: [`${tag} is released already: dev's version releases once a lane raises it`] }
    // A green CI is not the full check: a landing that owes one releases only once a full gate settled it.
    const stop = await trainStop(repo, dev, deps.git)
    if (stop !== undefined) return { ...at, state: "owed", lines: [stop] }
    if (!execute) return { ...at, state: "would-release", lines: [`would release ${tag} from dev ${dev.slice(0, 9)}: app check --release --execute, then app release push --execute, in a worktree at it (dry run; add --execute)`] }
    const lock = releaseLock(lanes, repo)
    if (!deps.lock(lock)) return { ...at, state: "busy", lines: [`another release of ${basename(repo)} holds ${lock}: it, or the next green dev, releases`] }
    try {
        say(`releasing ${tag} of ${basename(repo)} from dev ${dev.slice(0, 9)}`)
        const failed = await deps.release(repo, dev, lanes, say)
        if (failed !== undefined) {
            const reason = tail(failed.run)
            deps.record(failureFile(lanes, repo, dev), { schema: "starci/app-release-failure", repo, sha: dev, tag, step: failed.step, reason, at: new Date().toISOString() })
            throw new Refusal("APP_RELEASE_AUTO_RED", `${failed.step} is red for ${tag} at ${dev.slice(0, 9)}: nothing past it was pushed; fix it in a lane on dev and the next green dev releases: ${reason}`)
        }
        return { ...at, state: "released", lines: [`released ${tag}: main and the tag pushed; its tag CI builds the images and deploys every deploy.auto environment`] }
    } finally {
        deps.unlock(lock)
    }
}

/** The two release steps, in order, as an app session runs them by hand, each with the app's own pinned CLI. */
export const RELEASE_STEPS: readonly (readonly string[])[] = [
    ["app", "check", "--release", "--execute"],
    ["app", "release", "push", "--execute"],
]

export const realAutoReleaseDeps: AutoReleaseDeps = {
    git: gitOutcome,
    lock: (file) => takeLiveLock(file, holderLine(), () => undefined),
    unlock: (file) => { releaseLockFile(file, process.pid); },
    release: (repo, sha, lanes, say) =>
        inAppWorktree({ repo, sha, lanes, holder: `release-${basename(repo)}-${sha.slice(0, 9)}`, label: "APP_RELEASE_AUTO", say }, async (tree, spawned) => {
            for (const step of RELEASE_STEPS) {
                say(`starci ${step.join(" ")} in ${tree}`)
                const run = await captureTool(process.execPath, [appCli(tree), ...step], tree, { onSpawn: spawned })
                if (run.exitCode !== 0) return { step: `starci ${step.join(" ")}`, run }
            }
            return undefined
        }),
    record: (file, failure) => { writeJsonWhole(file, failure); },
}

/**
 * Runs the automatic release of the app at `root` after its dev CI turned green (the dev CI watcher's step). Said, never thrown: the watcher's verdict stands
 * whatever the release did, and a red release reached the owner's channel through its record.
 */
export const releaseAfterGreen = async (root: string, lanes: string, sha: string, say: (line: string) => void, deps: AutoReleaseDeps = realAutoReleaseDeps): Promise<void> => {
    try {
        if (isHarnessCheckout(root)) return
        const done = await autoRelease({ repo: await mainCheckout(root), lanes, sha, execute: true, say }, deps)
        for (const line of done.lines) say(`release: ${line}`)
    } catch (error) {
        const refusal = asRefusal(error)
        say(`release: ${refusal.code}: ${refusal.message}`)
    }
}
