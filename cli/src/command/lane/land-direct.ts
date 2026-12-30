import { changeList } from "../../shared/change-list.js"
import type { ChangeList } from "../../shared/change-list.js"
import { readFlowTree } from "../../shared/flow-tree.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { captureGit, mainCheckout, gitOutcome as gitOut, mergeOrAbort } from "../../shared/git.js"
import { Refusal } from "../../shared/errors.js"
import { asToolRun, run as runHeavy } from "../../shared/heavy/index.js"
import { intoLockScope, landPaths, releaseLockFile, squashMessage, takeDevLock, writeStatus } from "../../shared/lane/lane-state.js"
import { MIGRATIONS_FOLDER, appCli, lockScope } from "../../shared/lane/land-profile.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { devSyncForRepo, loadDevSettings } from "../../shared/config/machines.js"
import { publishDev } from "../../shared/release/dev-publish.js"
import type { DevPublishData } from "../../shared/release/dev-publish.js"
import { requestDevSync } from "./pull-runner.js"
import { startDevCiWatch } from "../../shared/lane/dev-ci-watch.js"
import { commitCacheRecords } from "./lane-generated.js"
import { skipCiOf, withSkipCi } from "../../shared/skip-ci.js"
import { assertLaneVersions } from "./version-gate.js"
import { withoutHooks } from "./unchecked.js"
import { OWED_TRAILER, owedAt, settledTrailer } from "../../shared/lane/owed-check.js"

/**
 * `lane gate --push --land`: the lane lands on dev itself, right after its own green gate, or before it when both switches say so (contexts/lane/land/unchecked.yaml). Under the repository's dev lock (the one a
 * hotfix and `release back-merge` take too, so no two push dev at once) it fetches and merges the newest
 * origin/dev into the lane, first committing the check cache records the gate's own runs left in the tree (an app's pre-push hook writes them while the push
 * runs, so no commit carried them yet: command/lane/lane-generated.ts commitCacheRecords), so the merge never stops on files the gate wrote; when dev moved since the gate's merge, it runs the fast re-check (the app's codegen and typecheck, the harness CLI's typecheck)
 * under the heavy governor, never the whole gate again, and none for a landing before its full check; it squashes the lane into ONE commit on dev (its message: the lane, its branch and
 * sha, its Landed-lane trailer) and pushes dev, never forced. A conflict stops with the files for the lane's agent to resolve. After the push: on the harness
 * the dev line is published (`starci npm publish-dev`) when the landing changed a published package, and the dev checkouts are marked for their debounced sync
 * (command/lane/pull-runner.ts), the app's own, or after a harness publish every app's.
 *
 * A repository whose lanes land into an integration branch (`landInto` of the local settings, or `lane gate --land --into <branch>`;
 * contexts/lane/branch/integration-branch.yaml) lands the same way on that branch, under that branch's own lock: it merges origin/<into>, squashes onto it
 * and pushes it, writes the status and starts the CI watch, but marks no lane pull and publishes no harness dev line: only dev runs the app's dev stack,
 * and dev moves to the integration branch only by `starci lane promote`.
 */

/** What a landing did. */
export interface LaneLanded {
    /** The branch it landed on: dev, or the repository's integration branch. */
    readonly into: string
    /** The commit of `into` the lane landed as. */
    readonly sha: string
    /** It landed before its full check, which is owed. */
    readonly unchecked: boolean
    /** The lane's own sha at the landing (its tree is what dev holds); the worktree cleanup keeps a branch that moved past it. */
    readonly laneSha: string
    /** The dev commit it landed on. */
    readonly base: string
    /** Dev had moved since the gate's merge, so the fast re-check ran (never for a landing before its full check). */
    readonly rechecked: boolean
    readonly migrations: readonly string[]
    readonly published: readonly string[]
    readonly publishNote?: string
    /** The dev checkouts marked for their sync. */
    readonly syncs: readonly string[]
}

/** The seams of a landing, real by default; the specs hand in their own. */
export interface LandDeps {
    /** The fast re-check of the merged tree, which holds the land branch's commit `base`: undefined when green, else what failed. */
    readonly recheck: (root: string, profile: LandProfileName, lane: string, base: string) => Promise<string | undefined>
    /** The push of `sha` to `into` (dev, or the integration branch); `unchecked` lands before its full check, so the push starts no hook. */
    readonly push: (root: string, profile: LandProfileName, sha: string, into: string, unchecked: boolean) => Promise<ToolRun>
    /** The dev publish of the landed commit: the dev builds published, and those that failed (the rest are published anyway). */
    readonly publish: (root: string, sha: string, say: (line: string) => void) => Promise<Pick<DevPublishData, "published" | "failed">>
    readonly requestSync: (checkout: string, reason: string, say: (line: string) => void) => Promise<unknown>
    /** Starts the detached watch of the pushed sha's GitHub CI (shared/lane/dev-ci-watch.ts); it never throws and never waits for the verdict. */
    readonly watchCi: (root: string, dir: string, sha: string, lanes: readonly string[], say: (line: string) => void) => Promise<void>
}


/** The most pushes one landing tries: a push refused because the land branch moved meanwhile is merged again, re-checked and pushed again, at most this often. */
export const LAND_PUSH_TRIES = 3

const tail = (run: ToolRun): string => `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-5).join(" ").slice(0, 600)

/** The re-check of an app's merged tree: the types family of its own `starci app check` (codegen, then the tsc programs), never a second typecheck of its own. */
export const APP_RECHECK_ARGS: readonly string[] = ["app", "check", "--gate", "types", "--env", "prod"]

/**
 * The fast re-check after dev moved: an app's `starci app check --gate types` (the one owner of checking, contexts/lane/lint/one-check.yaml),
 * or the harness's version comparison against the moved branch (assertLaneVersions, which refuses by itself: a lane that landed meanwhile may have taken
 * this lane's number) and the CLI's typecheck under the heavy governor.
 */
export const realRecheck = async (root: string, profile: LandProfileName, lane: string, base: string): Promise<string | undefined> => {
    if (profile === "harness") {
        await assertLaneVersions({ root, profile, onto: base })
        const run = asToolRun(await runHeavy({ kind: "tsc", label: `lane gate --land ${lane}: cli typecheck`, cwd: root, argv: ["npm", "run", "typecheck", "--prefix", "cli"] }))
        return run.exitCode === 0 ? undefined : `npm run typecheck (cli) exited ${String(run.exitCode)}: ${tail(run)}`
    }
    const run = await captureTool(process.execPath, [appCli(root), ...APP_RECHECK_ARGS], root)
    return run.exitCode === 0 ? undefined : `starci ${APP_RECHECK_ARGS.join(" ")} exited ${String(run.exitCode)}: ${tail(run)}`
}

export const realLandDeps: LandDeps = {
    recheck: realRecheck,
    // An app's checked landing goes through its own `app push`, whose pre-push hook judges it; git alone pushes the harness, and every landing before its full check.
    push: (root, profile, sha, into, unchecked) =>
        profile === "harness" || unchecked
            ? captureGit([...withoutHooks(unchecked), "push", "origin", `${sha}:refs/heads/${into}`], root)
            : captureTool(process.execPath, [appCli(root), "app", "push", "origin", `${sha}:refs/heads/${into}`], root),
    publish: (root, sha, say) => publishDev({ root, head: sha, execute: true, say }),
    requestSync: requestDevSync,
    watchCi: (root, dir, sha, lanes, say) => startDevCiWatch(root, dir, sha, lanes, say),
}

/**
 * The re-check of a merged tree after the land branch moved past what the gate judged, the one a lane landing and a batch landing (command/lane/batch.ts) both
 * run: `deps.recheck` (the fast re-check, never the whole gate again); red refuses LANE_LAND_RED naming `lane` and how to `fix` it; green commits the check
 * cache records the re-check wrote, which judge the merged tree that lands, so they land with it.
 */
export const recheckMoved = async (given: { readonly root: string; readonly profile: LandProfileName; readonly lane: string; readonly remote: string; readonly base: string; readonly fix: string; readonly say: (line: string) => void }, deps: Pick<LandDeps, "recheck">): Promise<void> => {
    const red = await deps.recheck(given.root, given.profile, given.lane, given.base)
    if (red !== undefined) throw new Refusal("LANE_LAND_RED", `the fast re-check of ${given.lane} after merging ${given.remote} ${given.base.slice(0, 10)} is red: ${red}; ${given.fix}`)
    await commitCacheRecords(given.root, given.profile, given.say)
}

/**
 * What `to` changes since it left `from`, by the flows of the harness (a harness lane: by its own); null where it cannot be told. It judges
 * nothing, so nothing that goes wrong in it stops a landing. The settings of git of whoever runs it change nothing in the form it reads.
 */
export const changesBetween = async (root: string, from: string, to: string, profile: LandProfileName): Promise<ChangeList | null> => {
    try {
        const diff = await captureGit(["-c", "core.quotePath=false", "diff", "-M", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", `${from}...${to}`], root)
        return diff.exitCode === 0 ? changeList(diff.stdout, readFlowTree(profile === "harness" ? root : runtimeRoot()).flows, profile === "app") : null
    } catch {
        return null
    }
}

/**
 * Lands the gated lane at `root` on `into` (default dev). `gatedBase` is the origin/<into> commit the gate merged (undefined when it merged nothing).
 * Refuses LANE_LAND_NO_BRANCH (origin lacks `into`), LANE_LAND_CONFLICT (the files), LANE_LAND_RED (the re-check after the branch moved) and LANE_LAND_PUSH;
 * the lock is released in every case.
 */
export const landLane = async (given: { readonly root: string; readonly lane: string; readonly branch: string; readonly profile: LandProfileName; readonly dir: string; readonly gatedBase: string | undefined; readonly into?: string | undefined; readonly changes?: ChangeList | null; readonly unchecked?: boolean; readonly say: (line: string) => void }, deps: LandDeps = realLandDeps): Promise<LaneLanded> => {
    const { root, lane, branch, profile, dir, say } = given
    const into = given.into ?? "dev"
    const onDev = into === "dev"
    const unchecked = given.unchecked === true
    // The debts the tree the gate judged holds: its green verdict settles those, never one that reached dev while it ran.
    const judgedOwed = unchecked || !onDev ? new Set<string>() : new Set((await owedAt(root, "HEAD")).map((each) => each.sha))
    const remote = `origin/${into}`
    const scope = intoLockScope(lockScope(profile), into)
    await takeDevLock(dir, say, scope)
    const landed = await (async (): Promise<{ readonly sha: string; readonly base: string; readonly rechecked: boolean; readonly migrations: readonly string[]; readonly laneSha: string }> => {
        try {
            // A push dev refused because it moved meanwhile (a push that holds no lock of this machine: CI's back-merge, contexts/lane/branch/harness-branches.yaml)
            // goes round once more: the newest dev merged again and re-checked, LAND_PUSH_TRIES pushes at most, never forced.
            let judged = given.gatedBase
            let rechecked = false
            for (let attempt = 1; ; attempt += 1) {
                const fetched = await gitOut(root, ["fetch", "-q", "origin"])
                if (!fetched.ok) throw new Refusal("LANE_LAND_FETCH", `git fetch origin: ${fetched.err}`)
                const based = await gitOut(root, ["rev-parse", "--verify", "-q", `${remote}^{commit}`])
                if (!based.ok || based.out === "") throw new Refusal("LANE_LAND_NO_BRANCH", `origin has no branch ${into}: create it from dev first (git push origin origin/dev:refs/heads/${into})`)
                const base = based.out
                // The records the gate wrote are the lane's (contexts/lane/cache/what.yaml): committed with its code, never left to block the merge.
                await commitCacheRecords(root, profile, say, withoutHooks(unchecked))
                const merge = await mergeOrAbort(root, remote, [], withoutHooks(unchecked))
                if (!merge.ok) throw new Refusal("LANE_LAND_CONFLICT", merge.files.length > 0 ? `${remote} (${base.slice(0, 10)}) conflicts with ${lane} in ${merge.files.join(", ")}: merge ${remote} in the lane, resolve, commit, then run lane gate --push --land again` : `git merge ${remote}: ${merge.err}`)
                if (judged === base) say(`${into} is where the gate merged it (${base.slice(0, 10)}): no re-check`)
                else if (unchecked) say(`${into} moved (${judged?.slice(0, 10) ?? "no merge"} -> ${base.slice(0, 10)}): merged, not re-checked: the full check is owed`)
                else {
                    say(`${into} moved since the ${attempt === 1 ? "gate" : "refused push"} (${judged?.slice(0, 10) ?? "no merge"} -> ${base.slice(0, 10)}): fast re-check of the merged tree`)
                    await recheckMoved({ root, profile, lane, remote, base, fix: "fix it in the lane and run lane gate --push --land again", say }, deps)
                    rechecked = true
                }
                judged = base
                const laneSha = (await gitOut(root, ["rev-parse", "HEAD"])).out
                const tree = (await gitOut(root, ["rev-parse", "HEAD^{tree}"])).out
                const baseTree = (await gitOut(root, ["rev-parse", `${base}^{tree}`])).out
                const owed = unchecked || !onDev ? [] : await owedAt(root, "HEAD")
                const settles = owed.length > 0 && owed.every((each) => judgedOwed.has(each.sha))
                // A full gate of dev as it stands adds no file and settles what dev owes: its commit says so.
                if (tree === baseTree && !settles) throw new Refusal("LANE_LAND_EMPTY", `${lane} adds nothing to ${remote} ${base.slice(0, 10)}: it is already on ${into}`)
                const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "")
                const trailers = [squashMessage(stamp, { lane, branch, sha: laneSha }, into), ...(unchecked ? [OWED_TRAILER] : []), ...(settles ? [settledTrailer(tree)] : [])]
                const message = withSkipCi(trailers.join("\n"), await skipCiOf(root, tree, say))
                const committed = await captureGit(["-c", "commit.gpgsign=false", "commit-tree", tree, "-p", base, "-m", message], root)
                if (committed.exitCode !== 0) throw new Refusal("LANE_LAND_SQUASH", `git commit-tree: ${committed.stderr.trim()}`)
                const sha = committed.stdout.trim()
                say(`squashed ${lane} into ${sha.slice(0, 10)} on ${remote} ${base.slice(0, 10)}; pushing ${into} (push ${String(attempt)} of ${String(LAND_PUSH_TRIES)})`)
                const pushed = await deps.push(root, profile, sha, into, unchecked)
                if (pushed.exitCode === 0) {
                    const migrations = (await gitOut(root, ["diff", "--name-only", "--diff-filter=A", base, sha, "--", MIGRATIONS_FOLDER])).out.split("\n").filter((file) => file !== "")
                    return { sha, base, rechecked, migrations, laneSha }
                }
                const again = await gitOut(root, ["fetch", "-q", "origin"])
                const now = again.ok ? (await gitOut(root, ["rev-parse", "--verify", "-q", `${remote}^{commit}`])).out : ""
                const movedAgain = now !== "" && now !== base
                if (!movedAgain || attempt >= LAND_PUSH_TRIES) {
                    const why = movedAgain ? `${into} kept moving (${String(LAND_PUSH_TRIES)} pushes tried)` : `${into} did not move`
                    throw new Refusal("LANE_LAND_PUSH", `the push of ${sha.slice(0, 10)} to ${into} failed and ${why} (nothing forced; run lane gate --push --land again): ${tail(pushed)}`)
                }
                say(`the push of ${lane} was refused: ${into} moved meanwhile (${base.slice(0, 10)} -> ${now.slice(0, 10)}); merging it again`)
            }
        } finally {
            releaseLockFile(landPaths(dir, scope).devLock, process.pid)
        }
    })()
    // The landing stands from here: what follows is said, never thrown.
    writeStatus(dir, { lane, state: "landed", sha: landed.sha, laneSha: landed.laneSha, branch, ...(onDev ? {} : { into }), migrations: landed.migrations, ...(given.changes ? { changes: given.changes } : {}), reason: unchecked ? "landed by lane gate --land before its full check, which is owed" : `landed by lane gate --land${onDev ? "" : ` --into ${into}`}` })
    const repo = await mainCheckout(root)
    if (!onDev) {
        // Only dev runs the app's dev stack and feeds the harness dev line: a landing on the integration branch marks no sync and publishes nothing.
        say(`landed on ${into}, not on dev: no lane pull marked${profile === "harness" ? " and no dev publish" : ""}; dev takes it with starci lane promote --dir ${repo} --from ${into} --execute`)
        await deps.watchCi(repo, dir, landed.sha, [lane], say)
        return { into, unchecked, sha: landed.sha, laneSha: landed.laneSha, base: landed.base, rechecked: landed.rechecked, migrations: landed.migrations, published: [], syncs: [] }
    }
    let published: readonly string[] = []
    let publishNote: string | undefined
    if (profile === "harness") {
        try {
            const done = await deps.publish(root, landed.sha, say)
            published = done.published
            const failed = done.failed.map((failure) => `${failure.package}@${failure.version} (${failure.reason})`)
            publishNote = [
                published.length === 0 && failed.length === 0 ? "the landing changed no published package" : published.length === 0 ? "" : `published ${published.join(", ")} to the local registry`,
                failed.length === 0 ? "" : `FAILED ${failed.join("; ")}: run starci npm publish-dev --execute in the harness checkout once fixed`,
            ].filter((part) => part !== "").join("; ")
        } catch (error) {
            publishNote = `starci npm publish-dev failed (${(error instanceof Error ? error.message : String(error)).split("\n")[0] ?? ""}): run starci npm publish-dev --execute in the harness checkout`
        }
        say(`dev publish: ${publishNote}`)
    }
    const settings = loadDevSettings().devSync
    const own = devSyncForRepo(settings, repo)
    const checkouts = profile === "harness"
        ? published.length === 0 ? [] : Object.entries(settings.repos).filter(([, entry]) => entry.afterLand).map(([key, entry]) => entry.checkout ?? key)
        : own.afterLand ? [own.checkout ?? repo] : []
    if (profile === "app" && checkouts.length === 0) say(`lane pull: off for ${repo} (devSync.afterLand / devSync.repos of the local settings): the dev checkout is NOT synced`)
    const syncs: string[] = []
    for (const checkout of checkouts) {
        try {
            await deps.requestSync(checkout, `${lane} landed as ${landed.sha.slice(0, 10)}${profile === "harness" ? " (harness dev line published)" : ""}`, say)
            syncs.push(checkout)
        } catch (error) {
            say(`lane pull of ${checkout}: NOT requested (${(error instanceof Error ? error.message : String(error)).split("\n")[0] ?? ""}); run starci lane pull-runner --request --dir ${checkout}`)
        }
    }
    // The watcher lives up to 45 minutes: it stands in the main checkout, never in the lane's worktree, which the cleanup removes right after.
    await deps.watchCi(repo, dir, landed.sha, [lane], say)
    return { into, unchecked, sha: landed.sha, laneSha: landed.laneSha, base: landed.base, rechecked: landed.rechecked, migrations: landed.migrations, published, ...(publishNote === undefined ? {} : { publishNote }), syncs }
}
