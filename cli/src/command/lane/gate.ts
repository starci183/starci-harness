import { coordinate, recordPlan } from "../../shared/heavy/index.js"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { captureGitSync, currentBranch, mainCheckout, repositoryRoot, trackedWorkChanges, gitOutcome as gitOut, mergeOrAbort } from "../../shared/git.js"
import { sayChanges } from "../../shared/change-list.js"
import type { ChangeList } from "../../shared/change-list.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { blockingFindings, isOutOfMemory, lanesDir, statusFile } from "../../shared/lane/lane-state.js"
import type { LaneFinding } from "../../shared/lane/lane-state.js"
import { gateLock, withLock } from "../../shared/state/locks.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { cancelLaneGate } from "./supersede.js"
import { harnessProfile, profileNameFor } from "../../shared/lane/land-profile.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { landBranchSchema, landIntoForRepo } from "../../shared/config/machines.js"
import { devSyncCheckoutOf, installWorktree } from "../../shared/lane/lane-install.js"
import { laneHolder, waitSeconds } from "../../shared/lane/holder.js"
import { PREPARE_SCRIPTS, prepareTree } from "../../shared/packages/prepare-tree.js"
import { changesBetween, landLane } from "./land-direct.js"
import { assertLaneVersions } from "./version-gate.js"
import { UNCHECKED, fullGateReason, mayLandUnchecked, withoutHooks } from "./unchecked.js"
import type { LaneLanded } from "./land-direct.js"
import { diskWarningLines } from "./disk-warning.js"
import { assertCleanAfterGate, commitCacheRecords, commitGenerated, settleCacheRecords } from "./lane-generated.js"
import { findingLines } from "../../shared/release/check-steps.js"
import { noticesOf } from "../../shared/release/grammar-proof.js"
import { z } from "zod"
import { assertLaneFastForward } from "../../shared/lane/lane-fast-forward.js"
import { cleanupLanded, describeSweep, sweepEarlierLandings } from "./land-cleanup.js"
import type { LandCleanup, SweptMarker } from "./land-cleanup.js"

/** The root of the starci-harness package this process runs (dist/command/lane/ is three levels below it). */
const runningCliRoot = (): string => fileURLToPath(new URL("../../..", import.meta.url))

/** The mark of the lockfile a lane's node_modules was installed from by this verb. */
const INSTALL_MARK = join("node_modules", ".starci-lane-gate-lock")
/** A file whose change in the merge means node_modules no longer matches the tree. */
const INSTALL_INPUT = /(?:^|\/)package(?:-lock)?\.json$/

/** The check of `lane gate` (no --push): the one whole check, every record that still stands reused. */
export const LANE_CHECK_ARGS: readonly string[] = ["app", "check", "--env", "prod", "--json"]

/** How the gate ended: green, red with findings, out of memory (nobody's fault), or no readable verdict. */
export type GateVerdict = "green" | "red" | "oom" | "no-verdict"

/** What one `lane gate` did, step by step. */
export interface LaneGate {
    readonly lane: string
    readonly branch: string
    readonly merged: { readonly ref: string; readonly before: string; readonly after: string } | null
    readonly installed: boolean
    /** Where node_modules came from when it was installed: the shared install (hard links from the repository's install cache) or a full npm ci. */
    readonly installSource: "shared" | "npm ci" | "none"
    /** Seconds each phase took, in order. */
    readonly timings: readonly { readonly phase: string; readonly seconds: number }[]
    readonly prepared: readonly string[]
    readonly mode: "check" | "push"
    /** The repository's profile (shared/lane/land-profile.ts): an app's pinned CLI and hook, or the harness FAST gate and a plain git push. */
    readonly profile: LandProfileName
    readonly exitCode: number
    readonly verdict: GateVerdict
    readonly findings: readonly LaneFinding[]
    readonly pushed: boolean
    /** --land: the dev commit the lane landed as, the re-check, the dev publish and the dev checkouts marked for their sync. */
    readonly landed: LaneLanded | null
    /** --land: what became of the lane's worktree after the landing (command/lane/land-cleanup.ts); null when nothing landed. */
    readonly cleanup: (LandCleanup & { readonly earlier: readonly SweptMarker[] }) | null
    /** Each changed file with its flows and what the change adds; null where it cannot be told. It decides nothing. */
    readonly changes: ChangeList | null
    /** The file that holds the whole of `changes`: the status of a landed lane, else one in the git folder of its worktree. */
    readonly changesAt: string
}


/** The branch a lane of the repository at `repo` lands into: `--into` (refused CLI_USAGE when it is no land branch), else the local settings' landInto. */
export const landInto = (flag: string | undefined, repo: string): string => {
    if (flag === undefined) return landIntoForRepo(repo)
    const parsed = landBranchSchema.safeParse(flag)
    if (!parsed.success) throw new Refusal("CLI_USAGE", `--into ${flag}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`)
    return parsed.data
}

/** The app's own pinned CLI: a lane is judged with the harness its app pins (contexts/lane/worktree/which-cli.yaml), never a global one. */
const appCli = (root: string): string => join(root, "node_modules", "starci-harness", "dist", "main.js")

/**
 * The refusal of a merge git stopped: uncommitted files of the worktree that the merge would overwrite are LANE_GATE_DIRTY (the tree is not clean, nothing conflicts), never
 * the generic merge abort; a real conflict is LANE_GATE_CONFLICT with its files. Pure.
 */
export const mergeFailure = (ref: string, files: readonly string[], err: string): Refusal => {
    if (files.length === 0 && /would be overwritten|untracked working tree files/iu.test(err)) {
        const named = err.split("\n").filter((line) => line.startsWith("\t")).map((line) => line.trim()).slice(0, 4).join(", ")
        return new Refusal("LANE_GATE_DIRTY", `merging ${ref} stopped on uncommitted files of the worktree (${named === "" ? err.trim().slice(0, 200) : named}): commit or remove them, then run lane gate again`)
    }
    return new Refusal("LANE_GATE_CONFLICT", files.length > 0 ? `merging ${ref} conflicts in ${files.join(", ")}: resolve it by hand, commit, then run lane gate again` : `git merge ${ref}: ${err}`)
}

/** Merges `ref` into the lane's branch; a conflict is aborted and refused with its files. */
const mergeRef = async (root: string, ref: string, say: (line: string) => void, config: readonly string[]): Promise<LaneGate["merged"]> => {
    const remote = ref.includes("/") ? ref.slice(0, ref.indexOf("/")) : "origin"
    const fetched = await gitOut(root, ["fetch", "-q", remote])
    if (!fetched.ok) throw new Refusal("LANE_GATE_FETCH", `git fetch ${remote}: ${fetched.err}`)
    const before = (await gitOut(root, ["rev-parse", "HEAD"])).out
    const merge = await mergeOrAbort(root, ref, [], config)
    if (!merge.ok) throw mergeFailure(ref, merge.files, merge.err)
    const after = (await gitOut(root, ["rev-parse", "HEAD"])).out
    say(before === after ? `${ref} is already merged` : `merged ${ref}: ${before.slice(0, 10)} -> ${after.slice(0, 10)}`)
    return { ref, before, after }
}

/** Whether node_modules is missing, forced, older than this verb's mark, or the merge changed a package manifest or lockfile. */
const needsInstall = async (root: string, merged: LaneGate["merged"], forced: boolean): Promise<boolean> => {
    if (forced || !existsSync(join(root, "node_modules")) || !existsSync(appCli(root))) return true
    const hash = (await gitOut(root, ["hash-object", "package-lock.json"])).out
    const mark = join(root, INSTALL_MARK)
    if (existsSync(mark) && readFileSync(mark, "utf8").trim() !== hash) return true
    if (merged === null || merged.before === merged.after) return false
    const changed = (await gitOut(root, ["diff", "--name-only", merged.before, merged.after])).out.split("\n")
    return changed.some((file) => INSTALL_INPUT.test(file))
}

/** A line that carries a finding's code (`HFS_BYPASS_MARKER be/src/x.ts: ...`). */
const CODED = /\b[A-Z][A-Z\d]*(?:_[A-Z\d]+)+\b/u

/**
 * What a step that ended red has to say: the findings of its report, and always one of the step itself, with its name, its exit code, the lines of its output that
 * carry a code (else its last ones), and `log`, the file that holds all of it. A gate that is red without a finding or a log leaves nobody anything to repair. Pure.
 */
export const redStep = (step: string, code: string, run: Pick<ToolRun, "exitCode" | "stdout" | "stderr">, log: string): LaneFinding[] => {
    const lines = `${run.stderr}\n${run.stdout}`.split("\n").map((line) => line.trim()).filter((line) => line !== "")
    const coded = lines.filter((line) => CODED.test(line))
    const said = (coded.length > 0 ? coded.slice(0, 5) : lines.slice(-5)).map((line) => line.slice(0, 300)).join(" | ")
    return [...(blockingFindings(run.stdout) ?? []), { code, path: "", message: `${step} exited ${String(run.exitCode)}: ${said === "" ? "it printed nothing" : said}. Its whole output: ${log}` }]
}

const pushEnvelope = z.object({ data: z.object({ refusal: z.string().optional(), output: z.string().optional() }) })

/** The answer of `app push --json` as plain text: why it refused and what git and the hook printed, out of its envelope; a run that printed no envelope as it is. Pure. */
export const pushAnswer = <Run extends Pick<ToolRun, "exitCode" | "stdout" | "stderr">>(run: Run): Run => {
    try {
        const { refusal, output } = pushEnvelope.parse(JSON.parse(run.stdout)).data
        const said = [refusal, output].filter((part) => part !== undefined && part !== "").join("\n")
        return said === "" ? run : { ...run, stdout: said }
    } catch {
        return run
    }
}

/** Keeps the whole output of a red step in the git folder of the worktree, where it changes no tree and goes with the worktree; the next red step replaces it. */
const keepOutput = async (root: string, run: Pick<ToolRun, "stdout" | "stderr">): Promise<string> => {
    const file = resolve(root, (await gitOut(root, ["rev-parse", "--git-path", "starci-lane-gate.log"])).out)
    writeFileSync(file, `${run.stdout}\n${run.stderr}\n`)
    return file
}

/** Keeps the whole list of a lane's changes there too, for whoever reads the counts. */
const keepChanges = async (root: string, changes: ChangeList | null): Promise<string> => {
    const file = resolve(root, (await gitOut(root, ["rev-parse", "--git-path", "starci-lane-changes.json"])).out)
    writeFileSync(file, `${JSON.stringify(changes, null, 4)}\n`)
    return file
}

/** The report lines of one gate. Pure. */
export const gateLines = (data: LaneGate): string[] => [
    `${data.lane}: ${data.mode} ${data.verdict}${data.profile === "app" && data.mode === "check" && data.verdict === "green" && data.landed === null ? " (the cache records it wrote are left in the tree; --push commits them)" : ""}`,
    ...data.findings.slice(0, 20).flatMap((finding) => findingLines(finding)),
    ...(data.changes === null ? ["what this lane changes could not be listed"] : sayChanges(data.changes, data.changesAt)),
    ...(data.landed === null ? [] : [`${data.landed.unchecked ? `${UNCHECKED}: ` : ""}landed on ${data.landed.into} as ${data.landed.sha.slice(0, 10)}${data.landed.rechecked ? ` (re-checked: ${data.landed.into} had moved)` : ""}${data.landed.publishNote === undefined ? "" : `; ${data.landed.publishNote}`}; lane pull ${data.landed.syncs.length === 0 ? "not requested" : `marked for ${data.landed.syncs.join(", ")}`}`]),
    ...(data.cleanup === null ? [] : [data.cleanup.line, ...describeSweep(data.cleanup.earlier)]),
    ...(data.timings.length === 0 ? [] : [`timings: ${data.timings.map((each) => `${each.phase} ${String(each.seconds)}s`).join(", ")}${data.installSource === "none" ? "" : ` (node_modules: ${data.installSource})`}`]),
]

/** What the harness profile of `lane gate` hands back. */
interface HarnessGated {
    readonly exitCode: number
    readonly verdict: GateVerdict
    readonly findings: LaneFinding[]
    readonly pushed: boolean
}

/**
 * How far the CLI that runs this gate is behind `base`, the harness dev it gates against: the commits of `base` its checkout lacks that change
 * the harness's own judge (cli/, infra/, contexts/lane/data/), or undefined when it lacks none or is no checkout of the same repository (an installed CLI).
 * A stale CLI judges a lane by rules dev no longer holds, so the gate says so loudly at its start and in its result.
 */
export const staleCli = async (root: string, cliRoot: string, base: string): Promise<string | undefined> => {
    const head = await gitOut(cliRoot, ["rev-parse", "HEAD"])
    if (!head.ok || head.out === base) return undefined
    const behind = await gitOut(root, ["rev-list", "--count", `${head.out}..${base}`, "--", "cli", "infra", "contexts/lane/data"])
    const count = Number(behind.out)
    if (!behind.ok || !Number.isFinite(count) || count === 0) return undefined
    const sha = head.out
    return `the CLI running this gate (${cliRoot}, at ${sha.slice(0, 10)}) lacks ${String(count)} commit(s) of ${base.slice(0, 10)} that change cli/, infra/ or contexts/lane/data/: it judges the lane by rules dev no longer holds; build a CLI from dev (git worktree add --detach <lanes>/_cli-<sha> origin/dev, npm ci and npm run build in its cli/) and gate with it`
}

/** The verdict of a gate's run: out of memory says nothing of the tree, and neither does a report nobody could read. */
const verdictOf = (oom: boolean, unread: boolean, findings: readonly LaneFinding[]): GateVerdict => {
    if (oom) return "oom"
    if (unread) return "no-verdict"
    return findings.length === 0 ? "green" : "red"
}

/** What a gate's check reported, or that its report could not be read; a red run that names nothing counts as unread. */
const reportOf = async (root: string, label: string, run: ToolRun): Promise<{ readonly findings: LaneFinding[]; readonly unread: boolean }> => {
    const all = blockingFindings(run.stdout)
    if (all !== undefined && (run.exitCode === 0 || all.length > 0)) return { findings: all, unread: false }
    return { findings: redStep(label, "LANE_GATE_UNREAD", run, await keepOutput(root, run)), unread: true }
}

/**
 * The gate of a harness lane: no root install, codegen or app hook. Under the lane's gate lock its own running CLI runs the harness gate
 * (`starci check`), and with --push a green gate is followed by
 * `git push origin HEAD:<branch>` (the harness has no pre-push hook that would run it again).
 */
const gateHarness = async (given: { readonly root: string; readonly lane: string; readonly branch: string; readonly ref: string; readonly merging: boolean; readonly push: boolean; readonly slots: string; readonly wait: number | undefined; readonly say: (line: string) => void }): Promise<HarnessGated> => {
    const { root, lane, branch, ref, push, slots, wait, say } = given
    const base = (await gitOut(root, ["rev-parse", given.merging ? ref : "HEAD"])).out
    const profile = harnessProfile(join(runningCliRoot(), "dist", "main.js"))
    // The generated contexts files (contexts/index/) are regenerated on the lane's tree and committed with it, so the gate judges, and dev receives, a tree whose generated files are not stale.
    await commitGenerated(root, say)
    const stale = await staleCli(root, runningCliRoot(), base)
    if (stale !== undefined) say(`WARNING: ${stale}`)
    const command = profile.gate(root)
    const run = await withLock(slots, gateLock(lane), { lane, waitSeconds: wait, say }, (held) => {
        say(profile.gateLabel)
        return captureTool(command.file, command.args, root, { onSpawn: held.spawned })
    })
    const { findings, unread } = await reportOf(root, profile.gateLabel, run)
    for (const notice of noticesOf(run.stdout)) say(`NOTICE: ${notice}`)
    const verdict = verdictOf(isOutOfMemory(run.exitCode, run.stderr), unread, findings)
    // The records the gate wrote into .cache/ ride with the lane's code (contexts/lane/cache/harness.yaml), so the landing carries them to dev: committed after every finished run (a red or
    // a check-only gate too), so the worktree is never left modified for the next gate's merge to trip on, and the last step proves the tree is clean (LANE_GATE_DIRTY_AFTER).
    if (verdict !== "oom" && verdict !== "no-verdict") await commitCacheRecords(root, "harness", say)
    try {
        await assertCleanAfterGate(root)
    } catch (error) {
        if (!(error instanceof Refusal)) throw error
        return { exitCode: 1, verdict: "red", findings: [...findings, { code: error.code, path: "", message: error.message }], pushed: false }
    }
    if (!push || verdict !== "green") return { exitCode: run.exitCode, verdict, findings, pushed: false }
    const pushCommand = profile.push(root, branch)
    const pushed = await captureTool(pushCommand.file, pushCommand.args, root)
    if (pushed.exitCode === 0) return { exitCode: 0, verdict, findings, pushed: true }
    return { exitCode: pushed.exitCode, verdict: "red", findings: redStep(`git push origin HEAD:${branch}`, "LANE_GATE_PUSH", pushed, await keepOutput(root, pushed)), pushed: false }
}

/**
 * `starci lane gate [lane]`: the local gate a lane runs before it lands (hooks/worktree.yaml). It merges the base ref
 * (origin/dev), installs when the merge changed a manifest or lockfile, runs codegen (and build:modules after an
 * install), then, under the lane's gate lock, the app's own `app check --env prod` or, with --push, `app push origin
 * HEAD:<branch>`, whose pre-push hook verifies the inputs of each cached result. A new gate of the same lane cancels the lane's running one (command/lane/supersede.ts). --land then lands the
 * lane on dev itself (command/lane/land-direct.ts).
 */
export const laneGateVerb = defineVerb({
    path: ["lane", "gate"],
    summary: "the local gate of a lane before it lands: merge origin/dev, npm ci when the merge changed a manifest or lockfile, codegen, then the app's own app check --env prod (the one whole check, reusing every record that still stands), or --push app push (check, commit the records, push once), and --land land it on dev at once, before its full check when land.unchecked of this computer or of the repository is on (then nothing is installed, built or checked, the git commands of the landing start no hook, and nothing is checked again), else (under the dev lock: merge the newest origin/dev, a fast re-check only when dev moved since the gate, ONE squashed commit pushed to dev, never forced; a conflict stops for the lane to fix; then the harness dev publish and the debounced lane pull); a repository whose lanes land into an integration branch (devSync.repos.<repo>.landInto of the local settings, or --into <branch>) merges and lands on that branch instead, under its own lock, with no lane pull and no harness dev publish (starci lane promote moves dev to it); a new gate of the same lane first cancels the lane's running gate (kills its process tree)",
    effect: "remote",
    roles: EVERYONE,
    schema: "starci/lane-gate",
    flags: {
        lane: { kind: "string", summary: "the lane name (default: STARCI_LANE, else the branch lane/<lane>)", positional: true },
        ref: { kind: "string", summary: "the ref merged before the gate (default: origin/<the land branch>, origin/dev unless the repository lands into an integration branch)" },
        into: { kind: "string", summary: "the branch to merge and land into, overriding devSync.repos.<repo>.landInto of the local settings (default dev): an integration branch (dev2) lands under its own lock, marks no lane pull and publishes no harness dev line; dev takes it with starci lane promote" },
        "skip-merge": { kind: "boolean", summary: "gate the tree as it is, merging nothing" },
        install: { kind: "boolean", summary: "run npm ci whatever the merge changed" },
        push: { kind: "boolean", summary: "instead of the check, app push origin HEAD:<branch>: it runs the check, commits the cache records and pushes once" },
        land: { kind: "boolean", summary: "land the lane on dev now, after a green push, or with no check and no git hook when land.unchecked is on: under the dev lock merge the newest origin/dev, re-check (the app's app check --gate types, the harness CLI's typecheck) only when dev moved since the gate, squash into ONE commit on dev and push it (never forced); a conflict refuses LANE_LAND_CONFLICT with its files; then the harness publishes its dev line and the dev checkout is marked for its debounced sync; with an integration branch (--into, landInto) all of it happens on that branch, and neither the dev publish nor the lane pull follows" },
        full: { kind: "boolean", summary: "with --land: run the full gate although land.unchecked of this computer or of the repository would let the lane land before it; green, it settles every full check dev owes" },
        keep: { kind: "boolean", summary: "with --land: keep the lane's worktree after the landing (default: once dev is pushed it is removed to save disk, the branch kept, local and remote; a worktree in use, with uncommitted non-cache work, or still busy after retries is kept and the one line says why)" },
        wait: { kind: "string", summary: "seconds to wait for a lock another process holds before LOCK_BUSY (default: until it is free)" },
        dir: { kind: "string", summary: "the lanes folder (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml)" },
        profile: { kind: "string", summary: "app or harness (default: harness in the harness checkout, else app): the harness gates with starci check and pushes with git push" },
    },
    run: async (context, flags) => {
        if (flags.land && !flags.push) throw new Refusal("CLI_USAGE", "--land lands a pushed, gated lane: give --push too")
        if (flags.keep && !flags.land) throw new Refusal("CLI_USAGE", "--keep keeps the worktree of a landed lane: give --land too")
        if (flags.full && !flags.land) throw new Refusal("CLI_USAGE", "--full asks a landing for its full gate: give --land too")
        assertPosixSh("lane gate")
        const say = context.progress
        const root = await repositoryRoot(context.cwd)
        const lane = await laneHolder(root, flags.lane)
        const branch = await currentBranch(root)
        if (branch === undefined) throw new Refusal("LANE_GATE_DETACHED", "the worktree is on no branch")
        const merging = !flags["skip-merge"]
        const profileName = profileNameFor(root, flags.profile)
        // The branch the lane merges and lands into: --into, else the repository's landInto of the local settings, else dev (contexts/lane/branch/integration-branch.yaml).
        const into = landInto(flags.into, await mainCheckout(root))
        const ref = flags.ref ?? `origin/${into}`
        // A landing before its full check starts no hook, in the commits and the merge it makes before the push too.
        const quiet = withoutHooks(flags.land && (await mayLandUnchecked({ root, profile: profileName, into, full: flags.full, ref })))
        if (merging || flags.push) {
            // The check cache records an earlier gate left modified are its own output: commit them with the lane before the merge, so it never aborts on them (LANE_GATE_CACHE_DIRTY if that fails).
            await settleCacheRecords(root, profileName, say, quiet)
            const dirty = await trackedWorkChanges(root)
            if (dirty.length > 0) throw new Refusal("LANE_GATE_DIRTY", `${String(dirty.length)} tracked path(s) are not committed (${dirty.slice(0, 3).join(", ")}): commit first; a merge and a push need a clean tree`)
        }
        const slots = lanesRoot(flags.dir)
        // An early warning while the drive still has room: the landed worktrees that can go are listed, never removed here.
        for (const line of await diskWarningLines(lanesDir(flags.dir), lane)) say(line)
        const wait = waitSeconds(flags.wait)
        // A new gate of the lane supersedes its running one: its process tree is killed and its lock dropped.
        const head = (await gitOut(root, ["rev-parse", "HEAD"])).out
        const cancelled = cancelLaneGate(lane)
        if (cancelled !== undefined) say(`superseded by ${head.slice(0, 10)}: cancelled the running gate of ${lane} (pid ${String(cancelled)})`)
        if (into !== "dev") say(`land branch: ${into} (${flags.into === undefined ? "landInto of the local settings" : "--into"}); dev moves to it only by starci lane promote`)
        const appGate = flags.push ? "app push" : "app check"
        const gate = profileName === "harness" ? "check" : appGate
        const landLabel = `lane land ${lane}`
        recordPlan([{ id: "gate", label: gate, kind: gate === "app check" ? "check" : "gate" }, ...(flags.land ? [{ id: "land", label: landLabel, kind: "land" }] : [])])
        const merged = merging ? await mergeRef(root, ref, say, quiet) : null
        // A switch on: the lane lands with no check at all and its full check is owed (contexts/lane/land/unchecked.yaml). Read from the merged tree, the one that lands.
        const fullGate = flags.land ? fullGateReason({ root, profile: profileName, into, full: flags.full }) : undefined
        const unchecked = flags.land && fullGate === undefined
        if (flags.land) say(unchecked ? "landing before the full check: no check and no git hook now, the full check owed (land.unchecked is on; --full asks for the full gate)" : `full gate: ${fullGate ?? ""}`)
        // A push of the lane branch that git would reject as non-fast-forward is refused here, before an install or a check is spent on it (LANE_PUSH_NOT_FAST_FORWARD).
        if (flags.push && !unchecked) assertLaneFastForward((args) => { const run = captureGitSync(args, root); return { exitCode: run.exitCode, stdout: run.stdout } }, ["origin", `HEAD:${branch}`], branch)
        // The harness only: a published package the lane changed under a number already taken is refused here, seconds in (RELEASE_VERSION_NOT_BUMPED). A landing before its
        // full check leaves that to the train, which judges it before main moves (command/release/push.ts).
        if (!unchecked) await assertLaneVersions({ root, profile: profileName, onto: ref, say })
        const changes = await changesBetween(root, ref, "HEAD", profileName)
        const kept = await keepChanges(root, changes)
        const changesAt = (landed: LaneLanded | null): string => (landed === null ? kept : statusFile(lanesDir(flags.dir), lane))
        // The commit the gate judged the lane on: --land re-checks only when the land branch moved past it.
        const gatedBase = merged === null ? undefined : (await gitOut(root, ["rev-parse", ref])).out
        const land = async (green: boolean): Promise<LaneLanded | null> => (flags.land && green ? coordinate({ kind: "land", label: landLabel, cwd: root }, () => landLane({ root, lane, branch, profile: profileName, dir: lanesDir(flags.dir), gatedBase, into, changes, unchecked, say })) : null)
        // After a landing the worktree is removed (command/lane/land-cleanup.ts) unless --keep; the command leaves it first, and the one line it prints says what happened.
        // Then the worktrees earlier landings could not remove are swept, the same guard before each.
        const tidy = async (landed: LaneLanded | null): Promise<LaneGate["cleanup"]> => {
            if (landed === null) return null
            const dir = lanesDir(flags.dir)
            const own = await cleanupLanded({ root, lane, branch, laneSha: landed.laneSha, dir, keep: flags.keep })
            return { ...own, earlier: await sweepEarlierLandings({ root, dir }) }
        }
        // Before its full check a lane lands as it stands: nothing is installed, built, generated or judged.
        if (unchecked) {
            const landed = await land(true)
            const cleanup = await tidy(landed)
            const data: LaneGate = { lane, branch, merged, installed: false, installSource: "none", timings: [], prepared: [], mode: "check", profile: profileName, exitCode: 0, verdict: "green", findings: [], pushed: false, landed, cleanup, changes, changesAt: changesAt(landed) }
            return { data, message: gateLines(data).join("\n"), exitCode: 0 }
        }
        if (profileName === "harness") {
            const harness = await gateHarness({ root, lane, branch, ref, merging, push: flags.push, slots, wait, say })
            const landed = await land(harness.pushed)
            const cleanup = await tidy(landed)
            const data: LaneGate = { lane, branch, merged, installed: false, installSource: "none", timings: [], prepared: [], mode: flags.push ? "push" : "check", profile: profileName, exitCode: harness.exitCode, verdict: harness.verdict, findings: harness.findings, pushed: harness.pushed, landed, cleanup, changes, changesAt: changesAt(landed) }
            return { data, message: gateLines(data).join("\n"), exitCode: harness.verdict === "green" ? 0 : 1 }
        }
        const timings: { phase: string; seconds: number }[] = []
        const timed = async <T>(phase: string, work: () => Promise<T>): Promise<T> => {
            const started = Date.now()
            try {
                return await work()
            } finally {
                timings.push({ phase, seconds: Math.round((Date.now() - started) / 100) / 10 })
            }
        }
        const installed = await needsInstall(root, merged, flags.install)
        let installSource: LaneGate["installSource"] = "none"
        if (installed) {
            installSource = await timed("install", () => installWorktree({ root, holder: lane, slots, wait, ref, force: flags.install, devSyncCheckout: devSyncCheckoutOf(root), say }))
            writeFileSync(join(root, INSTALL_MARK), (await gitOut(root, ["hash-object", "package-lock.json"])).out)
        }
        // The workspace packages are built after an install only: a tree whose install did not move keeps the builds it already has.
        const preparing = await timed("prepare", () => prepareTree(root, `lane gate ${lane}`, installed ? PREPARE_SCRIPTS : PREPARE_SCRIPTS.filter((script) => script === "codegen")))
        if (preparing.failure !== undefined) throw new Refusal("LANE_GATE_PREPARE", `${preparing.failure.command} exited ${String(preparing.failure.exitCode)}: ${preparing.failure.output.split("\n").slice(-3).join(" ")}`)
        const prepared = [...preparing.ran]
        if (!existsSync(appCli(root))) throw new Refusal("LANE_GATE_NO_APP_CLI", `${appCli(root)} is missing: the app pins starci-harness; run lane gate --install`)
        const mode = flags.push ? "push" : "check"
        // The one whole check; --push runs it through app push, which commits the records it wrote with the lane.
        const whole = flags.push ? ["app", "push", "--json", "origin", `HEAD:${branch}`] : [...LANE_CHECK_ARGS]
        const run = await timed(mode === "push" ? "app push" : "app check", () => withLock(slots, gateLock(lane), { lane, waitSeconds: wait, say }, (held) => {
            say(mode === "push" ? `app push origin HEAD:${branch}` : "app check --env prod")
            return captureTool(process.execPath, [appCli(root), ...whole], root, { onSpawn: held.spawned })
        }))
        const oom = isOutOfMemory(run.exitCode, run.stderr)
        let verdict: GateVerdict
        let findings: LaneFinding[] = []
        let pushed = false
        if (mode === "push") {
            pushed = run.exitCode === 0
            if (!pushed) {
                const answer = pushAnswer(run)
                findings = redStep(`app push origin HEAD:${branch}`, "LANE_GATE_PUSH", answer, await keepOutput(root, answer))
            }
            verdict = pushed ? "green" : verdictOf(oom, false, findings)
        } else {
            const report = await reportOf(root, "app check --env prod", run)
            findings = report.findings
            verdict = verdictOf(oom || (!report.unread && findings.some((finding) => isOutOfMemory(undefined, finding.message))), report.unread, findings)
        }
        const landed = await land(pushed)
        const cleanup = await tidy(landed)
        const data: LaneGate = { lane, branch, merged, installed, installSource, timings, prepared, mode, profile: profileName, exitCode: run.exitCode, verdict, findings, pushed, landed, cleanup, changes, changesAt: changesAt(landed) }
        return { data, message: gateLines(data).join("\n"), exitCode: verdict === "green" ? 0 : 1 }
    },
})
