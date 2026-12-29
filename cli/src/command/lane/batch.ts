import { coordinate } from "../../shared/heavy/index.js"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { sayChanges } from "../../shared/change-list.js"
import { gitOutcome as gitOut, isAncestor, mainCheckout, mergeOrAbort, nulPaths, repositoryRoot, trackedWorkChanges } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { LANDED_TRAILER, blockingFindings, checkLaneName, intoLockScope, landPaths, lanesDir, readStatuses, releaseLockFile, statusFile, takeDevLock, writeStatus } from "../../shared/lane/lane-state.js"
import { MIGRATIONS_FOLDER, appCli, lockScope, profileNameFor } from "../../shared/lane/land-profile.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { devSyncForRepo, laneBatchOf, loadDevSettings, machinesFile } from "../../shared/config/machines.js"
import type { LaneBatchSettings } from "../../shared/config/machines.js"
import { skipCiOf, skipsCi, withSkipCi } from "../../shared/skip-ci.js"
import { cleanupLanded } from "./land-cleanup.js"
import { commitCacheRecords, commitGenerated } from "./lane-generated.js"
import { assertLaneVersions } from "./version-gate.js"
import { FLOOR_ARGS, UNCHECKED, fullGateReason, harnessFloor } from "./unchecked-floor.js"
import { UNCHECKED_LANDING, grantPass } from "../../shared/lane/hotfix-pass.js"
import { OWED_TRAILER, owedAt, settledTrailer } from "../../shared/lane/owed-check.js"
import { devSyncCheckoutOf, installWorktree } from "../../shared/lane/lane-install.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { prepareTree } from "../../shared/packages/prepare-tree.js"
import { waitSeconds } from "../../shared/lane/holder.js"
import { removeWorktreeFolder } from "./land-checkout.js"
import type { LandCleanup } from "./land-cleanup.js"
import { LAND_PUSH_TRIES, changesBetween, realLandDeps, recheckMoved } from "./land-direct.js"
import type { LandDeps } from "./land-direct.js"
import { landInto } from "./gate.js"
import { PUBLISHED_DIR, changelogOf, commonPrefix, foldChangelog, isolate, nextBatchName, planBumps, selectLanes } from "./batch-plan.js"
import { raisePins } from "./raise-pins.js"
import type { GroupGate, LaneCandidate, PackageAt, PackageBump, SkippedLane } from "./batch-plan.js"
import { worktreeGit } from "../../shared/worktree/worktree-turn.js"

/**
 * `starci lane batch`: batch landing, a merge queue over the lanes that passed their own gate. Off unless `devSync.laneBatch.enabled`
 * of this machine's settings is true; `lane gate` never reads the setting and never runs this code.
 *
 * 1. Collect: the ready lanes of the repository's worktrees in the lanes folder (pushed at HEAD by their green `lane gate --push`, clean, not landed), at most maxLanes.
 *    With `--ungated` a lane need not have passed its own gate: any committed lane with a clean tree, not landed and ahead of the land branch is taken,
 *    pushed or not. Integrate merges each lane's local HEAD (never origin/<lane>), so an unpushed lane needs no push.
 * 2. Integrate: a branch `<prefix>batch-<n>` from origin/<land branch> in its own worktree `<lanes>/_<branch>`, each lane merged with `git merge --no-ff` (one
 *    revertible merge commit per lane, carrying its Landed-lane trailer); a lane that does not merge is left out and reported.
 * 3. Bump once: each published package the batch changes gets one version step above the land branch's, every exact pin of it raised in the same commit
 *    (raise-pins.ts), its changelog sections (merged by the union merge of .gitattributes) folded into one section.
 * 4. Gate once: `starci lane gate <batch> [--push]` on the batch branch, the very gate a lane runs at its level. Green lands the batch on the land branch as it is
 *    (fast-forward, under the dev lock, with the dev publish, lane pull, CI watch and lane cleanup of a lane landing). Red halves the batch, each half on its own
 *    branch and gate until the failing lanes are isolated; they are reported and not landed, the rest land.
 *    When the land branch moved while the group gated, the group is rebuilt on its newest commit (the lanes merged again, the bump recomputed against it)
 *    and re-checked as a lane landing re-checks (`recheckMoved`), then pushed; a push refused because it moved again repeats that, LAND_PUSH_TRIES at most.
 *    A lane that no longer merges with the moved land branch is dropped from that landing and reported LANE_LAND_CONFLICT with its files; the rest land.
 *
 * The invariant, with or without `--ungated`: a landed lane has been inside a green gate. A batch lands only a group whose own gate was green (and, when
 * the land branch moved, whose rebuilt tree passed `recheckMoved`); a lane red alone, held or unjudged is reported and never lands, its branch untouched.
 * `--ungated` drops only the lane's own earlier gate, never the batch's. Where both switches of contexts/lane/land/unchecked.yaml are on, the floor stands in for the
 * batch's gate and the landing owes the full check.
 */

/** The root of the starci-harness package this process runs (dist/command/lane/ is three levels below it). */
const runningCli = (): string => join(fileURLToPath(new URL("../../..", import.meta.url)), "dist", "main.js")

/** One lane merged into a batch branch: its merge commit on that branch. */
export interface MergedLane {
    readonly lane: LaneCandidate
    readonly merge: string
}

/** A lane that did not merge into a batch branch, with the files git stopped on. */
export interface LeftOutLane {
    readonly lane: string
    readonly files: readonly string[]
    readonly detail: string
}

/** One group of lanes on its own batch branch and worktree. */
export interface BatchGroup {
    readonly branch: string
    readonly worktree: string
    readonly lanes: readonly MergedLane[]
    readonly bumps: readonly PackageBump[]
    /** It lands before its full check, which it then owes. */
    readonly unchecked?: boolean
}

/** What became of one lane of the batch. */
export interface BatchLaneOutcome {
    readonly lane: string
    readonly outcome: "landed" | "gated" | "red" | "conflict" | "held" | "unjudged" | "not-landed"
    readonly batch?: string
    /** The commit of the land branch that carries the lane (its merge commit), once landed. */
    readonly sha?: string
    readonly detail?: string
    /** The files git stopped on, for a lane that conflicts with the land branch. */
    readonly files?: readonly string[]
    readonly cleanup?: string
}

/** What one `lane batch` did. */
export interface LaneBatch {
    readonly name: string
    readonly into: string
    readonly base: string
    readonly settings: LaneBatchSettings
    readonly skipped: readonly SkippedLane[]
    readonly lanes: readonly BatchLaneOutcome[]
    /** Each group the search gated: its branch, lanes and verdict. */
    readonly gates: readonly { readonly branch: string; readonly lanes: readonly string[]; readonly verdict: string; readonly detail: string }[]
    /** The version steps of each landed (or gated) group. */
    readonly bumps: readonly { readonly branch: string; readonly bumps: readonly PackageBump[] }[]
}

/** Refuses LANE_BATCH_OFF unless this machine's settings turn batch landing on. */
export const assertBatchEnabled = (settings: LaneBatchSettings, file: string): void => {
    if (!settings.enabled) throw new Refusal("LANE_BATCH_OFF", `batch landing is off on this machine: set devSync.laneBatch.enabled: true in ${file} to turn it on (contexts/lane/land/one-batch.yaml); until then each lane lands alone with starci lane gate --push --land`)
}

const firstLine = (error: unknown): string => ((error instanceof Error ? error.message : String(error)).split(/\r?\n/u)[0] ?? "").slice(0, 300)

/** The lane worktrees of the repository at `main` inside the lanes folder `dir`, as the batch reads them (no fetch). */
export const readCandidates = async (main: string, dir: string, into: string): Promise<LaneCandidate[]> => {
    const listed = await gitOut(main, ["worktree", "list", "--porcelain"])
    if (!listed.ok) throw new Refusal("LANE_BATCH_WORKTREES", `git worktree list: ${listed.err}`)
    const folder = resolve(dir)
    const caseless = (path: string): string => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path))
    const statuses = readStatuses(dir)
    const found: LaneCandidate[] = []
    for (const block of listed.out.split(/\r?\n\r?\n/u)) {
        const lines = block.split(/\r?\n/u)
        const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length)
        const head = lines.find((line) => line.startsWith("HEAD "))?.slice("HEAD ".length)
        const branch = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length).replace(/^refs\/heads\//u, "")
        if (path === undefined || head === undefined || branch === undefined || !existsSync(path)) continue
        if (!caseless(path).startsWith(`${caseless(folder)}${process.platform === "win32" ? "\\" : "/"}`) || basename(path).startsWith("_")) continue
        if (branch === into || branch === "dev" || branch === "main" || /(?:^|-)batch-\d+(?:-|$)/u.test(branch)) continue
        const lane = branch.startsWith("lane/") ? branch.slice("lane/".length) : basename(path)
        try {
            checkLaneName(lane)
        } catch {
            continue
        }
        const pushed = await gitOut(main, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`])
        const clean = (await trackedWorkChanges(path)).length === 0
        const landed = statuses.some((status) => status.lane === lane && status.laneSha === head) || (await isAncestor(main, head, `origin/${into}`))
        const time = Number((await gitOut(main, ["log", "-1", "--format=%ct", head])).out)
        found.push({ lane, branch, path, head, pushed: pushed.ok && pushed.out !== "" ? pushed.out : undefined, clean, landed, committedAt: Number.isFinite(time) ? time : 0 })
    }
    return found
}

/** The message of a lane's merge commit on a batch branch: the lane, the batch, its branch and sha, and its Landed-lane trailer (the CI watch reads it). Pure. */
export const batchMergeMessage = (stamp: string, batch: string, lane: { readonly lane: string; readonly branch: string; readonly sha: string }, into: string): string =>
    [`land lane ${lane.lane} onto ${into} in ${batch} (${stamp})`, "", `- ${lane.lane} (${lane.branch} ${lane.sha})`, "", `${LANDED_TRAILER}: ${lane.lane} ${lane.sha}`].join("\n")

const COMMIT = ["-c", "commit.gpgsign=false"]

/** Creates the batch branch `branch` from `base` in its own worktree `<dir>/_<branch>`, from the main checkout (which is never switched). */
export const addBatchWorktree = async (main: string, dir: string, branch: string, base: string): Promise<string> => {
    const worktree = join(dir, `_${branch}`)
    const added = await worktreeGit(main, ["add", "-q", "-b", branch, worktree, base])
    if (added.exitCode !== 0) throw new Refusal("LANE_BATCH_WORKTREE", `git worktree add ${worktree}: ${added.stderr.trim()}`)
    return worktree
}

/** Merges each lane into the batch worktree with `git merge --no-ff`, in order; a lane that stops the merge is aborted and left out. */
export const integrate = async (worktree: string, batch: string, into: string, lanes: readonly LaneCandidate[], stamp: string): Promise<{ readonly merged: MergedLane[]; readonly leftOut: LeftOutLane[] }> => {
    const merged: MergedLane[] = []
    const leftOut: LeftOutLane[] = []
    for (const lane of lanes) {
        const run = await mergeOrAbort(worktree, lane.head, ["--no-ff", "-m", batchMergeMessage(stamp, batch, { lane: lane.lane, branch: lane.branch, sha: lane.head }, into)])
        if (run.ok) {
            merged.push({ lane, merge: (await gitOut(worktree, ["rev-parse", "HEAD"])).out })
            continue
        }
        leftOut.push({ lane: lane.lane, files: run.files, detail: run.files.length > 0 ? `conflicts in ${run.files.join(", ")}` : `git merge: ${run.err.split("\n")[0] ?? ""}` })
    }
    return { merged, leftOut }
}

/** The published packages at a commit: each PUBLISHED_DIR folder's package.json as git holds it there. */
const packagesAt = async (worktree: string, commit: string): Promise<PackageAt[]> => {
    const listed = await gitOut(worktree, ["ls-tree", "-r", "--name-only", "-z", commit])
    return (await Promise.all(nulPaths(listed.out).filter((path) => path.endsWith("/package.json") && PUBLISHED_DIR.test(path.slice(0, -"/package.json".length))).map(async (path) => {
        const shown = await gitOut(worktree, ["show", `${commit}:${path}`])
        try {
            const manifest = JSON.parse(shown.out) as { name?: unknown; version?: unknown; private?: unknown }
            return typeof manifest.name === "string" && typeof manifest.version === "string" ? [{ dir: path.slice(0, -"/package.json".length), name: manifest.name, version: manifest.version, private: manifest.private === true }] : []
        } catch {
            return []
        }
    }))).flat()
}

/** A JSON file rewritten in its own indent, line ending and final newline. */
const jsonText = (original: string, value: unknown): string => {
    const indent = /^([ \t]+)"/mu.exec(original)?.[1] ?? "  "
    const eol = original.includes("\r\n") ? "\r\n" : "\n"
    return `${JSON.stringify(value, null, indent).replaceAll("\n", eol)}${/\r?\n$/u.test(original) ? eol : ""}`
}

/** The ISO date of today, as a changelog heading carries it. */
const today = (): string => new Date().toISOString().slice(0, 10)

/**
 * Bump once (step 3): each published package the batch changes gets ONE version step above `base` (`planBumps`), set in its package.json and its own lockfile's
 * root; every exact pin of it raised in the same commit by the one pin raise (raise-pins.ts `raisePins`: contexts/package/stack/pins.yaml, each canon-pins.yaml,
 * the manifests that pin it exactly, and a step of each published dependent whose pin moved); and its changelog folded into one section; then committed on
 * the batch branch. Returns the bumps, those steps included (empty when the batch changes no published package).
 */
export const bumpOnce = async (worktree: string, base: string, batch: string, lanes: readonly string[]): Promise<PackageBump[]> => {
    const changed = (await gitOut(worktree, ["diff", "--name-only", base, "HEAD"])).out.split("\n").filter((path) => path !== "")
    const [atBase, atHead] = [await packagesAt(worktree, base), await packagesAt(worktree, "HEAD")]
    const planned = planBumps(atBase, atHead, changed)
    if (planned.length === 0) return []
    const touched = new Set<string>()
    const write = (relative: string, next: string, before: string): void => {
        if (next === before) return
        writeFileSync(join(worktree, relative), next)
        touched.add(relative)
    }
    const { bumps, writes } = await raisePins(worktree, planned, atBase, atHead)
    for (const each of writes) write(each.path, each.next, each.before)
    for (const bump of bumps) {
        const lock = `${bump.dir}/package-lock.json`
        if (existsSync(join(worktree, lock))) {
            const text = readFileSync(join(worktree, lock), "utf8")
            const parsed = JSON.parse(text) as { version?: unknown; packages?: Record<string, { version?: unknown }> }
            const root = parsed.packages?.[""]
            const next = { ...parsed, ...(typeof parsed.version === "string" ? { version: bump.to } : {}), ...(root !== undefined && parsed.packages !== undefined && typeof root.version === "string" ? { packages: { ...parsed.packages, "": { ...root, version: bump.to } } } : {}) }
            write(lock, jsonText(text, next), text)
        }
        const changelog = changelogOf(bump.dir)
        if (existsSync(join(worktree, changelog))) {
            const text = readFileSync(join(worktree, changelog), "utf8")
            const dated = /^## \S+ - \d{4}-\d{2}-\d{2}/mu.test(text)
            const body = bump.raisedPins === undefined ? `- Landed in ${batch}: ${lanes.join(", ")}.` : `- Pins raised in ${batch}: ${bump.raisedPins.join(", ")}.`
            write(changelog, foldChangelog(text, bump.from, bump.to, { body, suffix: dated ? ` - ${today()}` : "" }), text)
        }
    }
    if (touched.size > 0) {
        const added = await gitOut(worktree, ["add", "--", ...touched])
        if (!added.ok) throw new Refusal("LANE_BATCH_BUMP", `git add: ${added.err}`)
        const note = (bump: PackageBump): string => (bump.raisedPins !== undefined ? ` (its pins raised: ${bump.raisedPins.join(", ")})` : bump.merged === bump.to ? "" : ` (the lanes left ${bump.merged})`)
        const message = [`${batch}: one version step per changed package, every exact pin raised`, "", ...bumps.map((bump) => `- ${bump.name} ${bump.from} -> ${bump.to}${note(bump)}`)].join("\n")
        const committed = await gitOut(worktree, [...COMMIT, "commit", "-q", "-m", message])
        if (!committed.ok) throw new Refusal("LANE_BATCH_BUMP", `git commit: ${committed.err}`)
    }
    return bumps
}

/** The gate of one batch group: the lane gate itself, run on the batch branch. */
export type BatchGate = (group: BatchGroup) => Promise<GroupGate>

/**
 * The real gate of a batch group: `starci lane gate <branch> [--push]` in its worktree, by the CLI running this verb: the same merge of origin/<into>, the same
 * gate at the same level (the harness gate, or the app's own check and pre-push hook), the same push of the branch. Its refusal of a conflict with the
 * newest land branch is the lanes' (red); any other refusal, out of memory or no verdict blames no lane (unjudged).
 */
export const realBatchGate = (given: { readonly dir: string; readonly into: string; readonly profile: LandProfileName; readonly push: boolean; readonly wait: string | undefined; readonly say: (line: string) => void }): BatchGate => async (group) => {
    const args = [runningCli(), "lane", "gate", group.branch, "--json", "--dir", given.dir, "--profile", given.profile, ...(given.push ? ["--push"] : []), ...(given.into === "dev" ? [] : ["--into", given.into]), ...(given.wait === undefined ? [] : ["--wait", given.wait])]
    given.say(`${group.branch}: lane gate${given.push ? " --push" : ""} of ${String(group.lanes.length)} lane(s)`)
    const run = await captureTool(process.execPath, args, group.worktree)
    let envelope: { ok?: boolean; code?: string; message?: string; data?: { verdict?: string; findings?: { code: string; path: string; message: string }[] } }
    try {
        envelope = JSON.parse(run.stdout.trim()) as typeof envelope
    } catch {
        return { verdict: "unjudged", detail: `lane gate printed no json (exit ${String(run.exitCode)}): ${`${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-3).join(" ").slice(0, 400)}` }
    }
    if (envelope.data === undefined) return { verdict: envelope.code === "LANE_GATE_CONFLICT" ? "red" : "unjudged", detail: `${envelope.code ?? "refused"}: ${(envelope.message ?? "").slice(0, 400)}` }
    const verdict = envelope.data.verdict
    const findings = (envelope.data.findings ?? []).slice(0, 5).map((finding) => `${finding.code}${finding.path === "" ? "" : ` ${finding.path}`}`).join(", ")
    if (verdict === "green") return { verdict: "green", detail: "green" }
    if (verdict === "red") return { verdict: "red", detail: `red: ${findings}` }
    return { verdict: "unjudged", detail: `${verdict ?? "no verdict"}${findings === "" ? "" : `: ${findings}`}` }
}

/**
 * The gate of a group of a landing: the floor on the joined tree when both switches let it land before its full check (contexts/lane/land/unchecked.yaml), else the
 * whole gate. A refusal of the floor blames no lane.
 */
export const landingGate = (given: { readonly dir: string; readonly into: string; readonly profile: LandProfileName; readonly full: boolean; readonly wait: string | undefined; readonly say: (line: string) => void }, whole: BatchGate, floor: (group: BatchGroup, onto: string) => Promise<readonly { readonly code: string; readonly path: string }[]> = (group, onto) => batchFloor(group, onto, given)): BatchGate => async (group) => {
    const onto = `origin/${given.into}`
    const reason = await fullGateReason({ root: group.worktree, profile: given.profile, into: given.into, onto, full: given.full })
    if (reason !== undefined) {
        given.say(`${group.branch}: full gate: ${reason}`)
        return whole(group)
    }
    given.say(`${group.branch}: landing before the full check: types and secrets on the joined tree now, the full check owed`)
    try {
        const findings = await floor(group, onto)
        if (findings.length === 0) return { verdict: "green", detail: "green (types and secrets)", unchecked: true }
        return { verdict: "red", detail: `red: ${findings.slice(0, 5).map((finding) => `${finding.code}${finding.path === "" ? "" : ` ${finding.path}`}`).join(", ")}` }
    } catch (error) {
        return { verdict: "unjudged", detail: error instanceof Refusal ? `${error.code}: ${error.message}` : firstLine(error) }
    }
}

/** The floor on the joined tree of a group: a harness tree as `lane gate` runs it, an app's by the CLI it pins after its install and codegen. */
const batchFloor = async (group: BatchGroup, onto: string, given: { readonly dir: string; readonly profile: LandProfileName; readonly wait: string | undefined; readonly say: (line: string) => void }): Promise<readonly { readonly code: string; readonly path: string }[]> => {
    const root = group.worktree
    // A number npm or dev already took cannot be mended after the landing: asked before anything runs, as `lane gate` does.
    await assertLaneVersions({ root, profile: given.profile, onto, say: given.say })
    if (given.profile === "harness") {
        await commitGenerated(root, given.say)
        const findings = await harnessFloor(root, onto, given.say)
        await commitCacheRecords(root, "harness", given.say)
        return findings
    }
    await installWorktree({ root, holder: group.branch, slots: lanesRoot(given.dir), wait: waitSeconds(given.wait), ref: onto, force: false, devSyncCheckout: devSyncCheckoutOf(root), say: given.say })
    const prepared = await prepareTree(root, `lane batch ${group.branch}`)
    if (prepared.failure !== undefined) throw new Refusal("LANE_GATE_PREPARE", `${prepared.failure.command} exited ${String(prepared.failure.exitCode)}: ${prepared.failure.output.slice(-400)}`)
    const run = await captureTool(process.execPath, [appCli(root), ...FLOOR_ARGS], root)
    const findings = blockingFindings(run.stdout)
    if (findings === undefined || (run.exitCode !== 0 && findings.length === 0)) throw new Refusal("LANE_GATE_UNREAD", `starci ${FLOOR_ARGS.join(" ")} exited ${String(run.exitCode)} and named nothing: ${run.stderr.trim().slice(-400)}`)
    await commitCacheRecords(root, "app", given.say)
    return findings
}

/** What landing one group did. */
interface GroupLanded {
    readonly sha: string
    readonly base: string
    readonly rechecked: boolean
    /** The group as it landed: rebuilt on the moved land branch (new merge commits, bumps against it) when it moved, else the group as gated. */
    readonly group: BatchGroup
    /** The lanes of the gated group that no longer merged with the moved land branch: dropped from the landing, each with its files. */
    readonly dropped: readonly LeftOutLane[]
}

/** The most pushes one green group's landing tries, the same bound as a lane landing's: a push refused because the land branch moved again is rebuilt, re-checked and pushed again, at most this often. */
export { LAND_PUSH_TRIES }

/**
 * Rebuilds a green group on `base`, the land branch's newest commit, in its own batch worktree (no other checkout is touched): its branch starts again at
 * `base`, each lane is merged again (`integrate`: one merge commit per lane with its Landed-lane trailer), the version step is recomputed against `base`
 * (`bumpOnce`, so a version dev took meanwhile is never reused) and a harness tree's generated contexts files are regenerated as its gate did. A lane that
 * no longer merges is dropped from the landing (its merge aborted, the rest rebuilt without it) and returned with its files, to be reported
 * LANE_LAND_CONFLICT; when no lane merges, it refuses LANE_LAND_CONFLICT naming each lane: the group stays green and unlanded, never discarded in silence.
 */
const rebuildGroup = async (group: BatchGroup, base: string, into: string, say: (line: string) => void): Promise<{ readonly group: BatchGroup; readonly dropped: readonly LeftOutLane[] }> => {
    const remote = `origin/${into}`
    const reset = await gitOut(group.worktree, ["reset", "-q", "--hard", base])
    if (!reset.ok) throw new Refusal("LANE_LAND_REBUILD", `git reset --hard ${base.slice(0, 10)} in ${group.worktree}: ${reset.err}`)
    const stamp = new Date().toISOString().replace(/[-:]/gu, "").replace(/\..*/u, "")
    const done = await integrate(group.worktree, group.branch, into, group.lanes.map((each) => each.lane), stamp)
    const conflicts = done.leftOut.map((out) => `lane ${out.lane} (${out.detail})`).join("; ")
    if (done.merged.length === 0) {
        throw new Refusal("LANE_LAND_CONFLICT", `${remote} moved to ${base.slice(0, 10)} while ${group.branch} gated, and it conflicts with ${conflicts}: the gate of ${group.branch} (${group.lanes.map((each) => each.lane.lane).join(", ")}) was green but nothing landed; merge ${remote} into each lane, resolve, run lane gate --push on it, then lane batch again`)
    }
    if (done.leftOut.length > 0) say(`${group.branch}: ${remote} ${base.slice(0, 10)} conflicts with ${conflicts}: dropped from the landing, the rest rebuilt without it`)
    const bumps = await bumpOnce(group.worktree, base, group.branch, done.merged.map((each) => each.lane.lane))
    await commitGenerated(group.worktree, say)
    say(`${group.branch} rebuilt on ${remote} ${base.slice(0, 10)}: ${String(done.merged.length)} lane merge(s)${bumps.length === 0 ? "" : `, ${bumps.map((bump) => `${bump.name} ${bump.from} -> ${bump.to}`).join(", ")}`}`)
    return { group: { ...group, lanes: done.merged, bumps }, dropped: done.leftOut }
}

/** The report of a lane dropped from a green group's landing because the moved land branch conflicts with it. Pure. */
const droppedDetail = (out: LeftOutLane, branch: string, remote: string): string =>
    `LANE_LAND_CONFLICT: ${remote} moved while ${branch} gated and conflicts with lane ${out.lane} (${out.detail}): the gate was green, the lane was dropped from the landing and the rest landed; merge ${remote} into the lane, resolve, run lane gate --push on it, then lane batch again`

/** The commit a group lands as: its tip, or one commit of the same tree on top, when GitHub cannot install that tree (it starts no CI) or the landing owes a full check or settles one. */
const landedTip = async (group: BatchGroup, settles: boolean, say: (line: string) => void): Promise<string> => {
    const tip = (await gitOut(group.worktree, ["rev-parse", "HEAD"])).out
    const skip = (await skipsCi(group.worktree, tip)) ? undefined : await skipCiOf(group.worktree, tip, say)
    if (skip === undefined && group.unchecked !== true && !settles) return tip
    const tree = (await gitOut(group.worktree, ["rev-parse", `${tip}^{tree}`])).out
    const lanes = group.lanes.map((each) => `${LANDED_TRAILER}: ${each.lane.lane} ${each.lane.head}`)
    const [subject, trailers] = group.unchecked === true ? [`${group.branch}: landed before its full check`, [...lanes, OWED_TRAILER]] : settles ? [`${group.branch}: the full check dev owed is green`, [settledTrailer(tree)]] : [`${group.branch}: no CI`, []]
    const made = await gitOut(group.worktree, [...COMMIT, "commit-tree", tree, "-p", tip, "-m", withSkipCi([subject, ...(trailers.length === 0 ? [] : ["", ...trailers])].join("\n"), skip)])
    if (!made.ok || !(await gitOut(group.worktree, ["update-ref", "HEAD", made.out, tip])).ok) throw new Refusal("LANE_BATCH_COMMIT", `git commit-tree on ${group.branch}: ${made.err}`)
    return made.out
}

/**
 * Lands a green group on `into` as it is, its merge commits kept (never squashed), under the dev lock: fetch; when the land branch's tip is not in the
 * group's history (it moved while the group gated: judged by ancestry, never by a remote ref read after the gate, which another fetch may already have
 * moved), the group is rebuilt on it (`rebuildGroup`) and re-checked as a lane landing re-checks (`recheckMoved`); then the tip is pushed, a fast-forward,
 * never forced. A push refused because the land branch moved again goes round once more, LAND_PUSH_TRIES pushes at most. A lane the rebuild drops
 * (it conflicts with the moved land branch) is returned in `dropped`; the rest land. Refuses LANE_LAND_CONFLICT when every lane conflicts,
 * LANE_LAND_RED and LANE_LAND_PUSH as a lane landing does; the lock is released in every case.
 */
const landGroup = async (gated: BatchGroup, given: { readonly dir: string; readonly into: string; readonly profile: LandProfileName; readonly say: (line: string) => void }, deps: LandDeps): Promise<GroupLanded> => {
    const { into, say } = given
    const remote = `origin/${into}`
    const scope = intoLockScope(lockScope(given.profile), into)
    // The debts the tree the full gate judged holds, as a lane landing reads them (land-direct.ts): its green verdict settles those alone.
    const settling = into === "dev" && gated.unchecked !== true
    const judged = new Set(settling ? (await owedAt(gated.worktree, "HEAD")).map((each) => each.sha) : [])
    await takeDevLock(given.dir, say, scope)
    try {
        let group = gated
        let rechecked = false
        const dropped: LeftOutLane[] = []
        for (let attempt = 1; ; attempt += 1) {
            const fetched = await gitOut(group.worktree, ["fetch", "-q", "origin"])
            if (!fetched.ok) throw new Refusal("LANE_LAND_FETCH", `git fetch origin: ${fetched.err}`)
            const based = await gitOut(group.worktree, ["rev-parse", "--verify", "-q", `${remote}^{commit}`])
            if (!based.ok || based.out === "") throw new Refusal("LANE_LAND_NO_BRANCH", `origin has no branch ${into}`)
            const base = based.out
            if (await isAncestor(group.worktree, base, "HEAD")) say(`${into} ${base.slice(0, 10)} is in ${group.branch}: no re-check`)
            else {
                const from = (await gitOut(group.worktree, ["merge-base", "HEAD", base])).out
                say(`${into} moved since the gate of ${group.branch} (${from.slice(0, 10) || "none"} -> ${base.slice(0, 10)}): rebuilt on it, then the fast re-check of the merged tree`)
                const rebuilt = await rebuildGroup(group, base, into, say)
                group = rebuilt.group
                dropped.push(...rebuilt.dropped)
                await recheckMoved({ root: group.worktree, profile: given.profile, lane: group.branch, remote, base, fix: "fix it in the lane that breaks it, then run lane batch again", say }, deps)
                rechecked = true
            }
            const owed = settling ? await owedAt(group.worktree, "HEAD") : []
            const sha = await landedTip(group, owed.length > 0 && owed.every((each) => judged.has(each.sha)), say)
            say(`landing ${group.branch} (${String(group.lanes.length)} lane(s), one merge commit each) as ${sha.slice(0, 10)} on ${remote} ${base.slice(0, 10)} (push ${String(attempt)} of ${String(LAND_PUSH_TRIES)})`)
            const revoke = group.unchecked === true && given.profile === "app" ? grantPass(group.worktree, sha, Date.now, UNCHECKED_LANDING) : () => undefined
            const pushed = await deps.push(group.worktree, given.profile, sha, into).finally(revoke)
            if (pushed.exitCode === 0) return { sha, base, rechecked, group, dropped }
            const refused = `${pushed.stdout}\n${pushed.stderr}`.trim().split("\n").slice(-3).join(" ").slice(0, 400)
            const again = await gitOut(group.worktree, ["fetch", "-q", "origin"])
            const now = again.ok ? (await gitOut(group.worktree, ["rev-parse", "--verify", "-q", `${remote}^{commit}`])).out : ""
            const movedAgain = now !== "" && now !== base
            if (!movedAgain || attempt >= LAND_PUSH_TRIES) {
                const why = movedAgain ? `${into} kept moving (${String(LAND_PUSH_TRIES)} pushes tried)` : `${into} did not move`
                throw new Refusal("LANE_LAND_PUSH", `the push of ${sha.slice(0, 10)} to ${into} failed and ${why} (nothing forced; the gate of ${group.branch} was green: run lane batch again): ${refused}`)
            }
            say(`the push of ${group.branch} was refused: ${into} moved again (${base.slice(0, 10)} -> ${now.slice(0, 10)}); rebuilding on it`)
        }
    } finally {
        releaseLockFile(landPaths(given.dir, scope).devLock, process.pid)
    }
}

/**
 * After a group landed: each lane's landed status (its merge commit), then, on dev, the harness dev publish and the dev checkouts' debounced sync as a lane
 * landing does them, then the CI watch of the landed tip for every lane of the group. Said, never thrown.
 */
const afterLanding = async (group: BatchGroup, landed: GroupLanded, given: { readonly main: string; readonly dir: string; readonly into: string; readonly profile: LandProfileName; readonly say: (line: string) => void }, deps: LandDeps): Promise<void> => {
    const { into, profile, say } = given
    const onDev = into === "dev"
    for (const each of group.lanes) {
        const migrations = (await gitOut(group.worktree, ["diff", "--name-only", "--diff-filter=A", `${each.merge}^1`, each.merge, "--", MIGRATIONS_FOLDER])).out.split("\n").filter((file) => file !== "")
        const changes = await changesBetween(group.worktree, `${each.merge}^1`, each.merge, profile)
        writeStatus(given.dir, { lane: each.lane.lane, state: "landed", sha: each.merge, laneSha: each.lane.head, branch: each.lane.branch, ...(onDev ? {} : { into }), migrations, ...(changes === null ? {} : { changes }), reason: `landed by lane batch ${group.branch}${group.unchecked === true ? " before its full check, which is owed" : ""}` })
        if (changes !== null) for (const line of sayChanges(changes, statusFile(given.dir, each.lane.lane))) say(`${each.lane.lane}: ${line}`)
    }
    const names = group.lanes.map((each) => each.lane.lane)
    if (onDev) {
        let published: readonly string[] = []
        if (profile === "harness") {
            try {
                const done = await deps.publish(group.worktree, landed.sha, say)
                published = done.published
                const failed = done.failed.map((failure) => `${failure.package}@${failure.version} (${failure.reason})`)
                const parts = [...(published.length === 0 ? [] : [`published ${published.join(", ")}`]), ...(failed.length === 0 ? [] : [`FAILED ${failed.join("; ")}: run starci npm publish-dev --execute in the harness checkout once fixed`])]
                say(`dev publish: ${parts.length === 0 ? "the landing changed no published package" : parts.join("; ")}`)
            } catch (error) {
                say(`dev publish: starci npm publish-dev failed (${firstLine(error)}): run starci npm publish-dev --execute in the harness checkout`)
            }
        }
        const settings = loadDevSettings().devSync
        const own = devSyncForRepo(settings, given.main)
        const checkouts = profile === "harness"
            ? published.length === 0 ? [] : Object.entries(settings.repos).filter(([, entry]) => entry.afterLand).map(([key, entry]) => entry.checkout ?? key)
            : own.afterLand ? [own.checkout ?? given.main] : []
        if (profile === "app" && checkouts.length === 0) say(`lane pull: off for ${given.main} (devSync.afterLand / devSync.repos of the local settings): the dev checkout is NOT synced`)
        for (const checkout of checkouts) {
            try {
                await deps.requestSync(checkout, `${group.branch} (${names.join(", ")}) landed as ${landed.sha.slice(0, 10)}`, say)
            } catch (error) {
                say(`lane pull of ${checkout}: NOT requested (${firstLine(error)}); run starci lane pull-runner --request --dir ${checkout}`)
            }
        }
    } else say(`landed on ${into}, not on dev: no lane pull marked${profile === "harness" ? " and no dev publish" : ""}; dev takes it with starci lane promote --dir ${given.main} --from ${into} --execute`)
    await deps.watchCi(given.main, given.dir, landed.sha, names, say)
}

/** The seams of a batch, real by default; the specs hand in their own. */
export interface BatchDeps {
    readonly gate: BatchGate
    readonly land: LandDeps
    /** The cleanup of a landed lane's worktree (command/lane/land-cleanup.ts). */
    readonly cleanup: (given: { readonly root: string; readonly lane: string; readonly branch: string; readonly laneSha: string; readonly dir: string; readonly keep: boolean }) => Promise<LandCleanup>
    /** The batch's own worktrees: `add` makes the branch's worktree from the batch base, `remove` takes one away (default addBatchWorktree and removeWorktreeFolder). */
    readonly worktrees?: BatchWorktrees
}

/** How a batch makes and removes the worktrees of its groups. */
export interface BatchWorktrees {
    readonly add: (branch: string) => Promise<string>
    readonly remove: (worktree: string) => Promise<{ readonly removed: boolean; readonly detail: string }>
}

/**
 * Runs one batch over the chosen lanes (steps 2 to 4 of the module comment) from `base`, the origin/<into> commit just fetched. The main checkout is never
 * switched: each group has its own branch and worktree, removed as soon as nothing needs it (the branches stay): a red or unjudged group right after its
 * gate (its halves get worktrees of their own), a green group the search holds once the search ends, a green group once it landed or did not. A full
 * checkout per group would otherwise pile up while a red batch halves; the final sweep removes whatever an error left.
 */
export const runLaneBatch = async (given: { readonly main: string; readonly dir: string; readonly into: string; readonly base: string; readonly name: string; readonly lanes: readonly LaneCandidate[]; readonly profile: LandProfileName; readonly push: boolean; readonly land: boolean; readonly keep: boolean; readonly settings: LaneBatchSettings; readonly skipped: readonly SkippedLane[]; readonly say: (line: string) => void }, deps: BatchDeps): Promise<LaneBatch> => {
    const { main, dir, into, base, name, say } = given
    const stamp = new Date().toISOString().replace(/[-:]/gu, "").replace(/\..*/u, "")
    const groups = new Map<string, BatchGroup>()
    const gates: { branch: string; lanes: string[]; verdict: string; detail: string }[] = []
    const outcomes: BatchLaneOutcome[] = []
    const made = deps.worktrees ?? { add: (branch: string) => addBatchWorktree(main, dir, branch, base), remove: (worktree: string) => removeWorktreeFolder(main, worktree) }
    // The halves of a red group run at the same time, but git reads every folder of .git/worktrees when it adds a worktree and fails on one another process
    // is still writing ("failed to read .git/worktrees/<name>/commondir"): this run adds and removes its worktrees one at a time.
    let turn: Promise<unknown> = Promise.resolve()
    const alone = <T>(work: () => Promise<T>): Promise<T> => {
        const done = turn.then(work)
        turn = done.catch(() => undefined)
        return done
    }
    const live = new Set<string>()
    const add = async (branch: string): Promise<string> => {
        const worktree = await alone(() => made.add(branch))
        live.add(worktree)
        return worktree
    }
    // Removes one of this run's worktrees; a removal that fails is tried again by the final sweep, which says so when it fails there too.
    const drop = async (worktree: string, last = false): Promise<void> => {
        if (!live.has(worktree)) return
        const removed = await alone(() => made.remove(worktree))
        if (removed.removed) live.delete(worktree)
        else if (last) say(`${worktree}: not removed (${removed.detail}); remove it with starci lane remove ${worktree} --execute`)
    }
    try {
        const whole = await add(name)
        const first = await integrate(whole, name, into, given.lanes, stamp)
        for (const out of first.leftOut) {
            say(`${out.lane}: left out of ${name}: ${out.detail}`)
            outcomes.push({ lane: out.lane, outcome: "conflict", batch: name, detail: out.detail, files: out.files })
        }
        const mergeable = first.merged.map((each) => each.lane)
        const groupOf = async (lanes: readonly LaneCandidate[], path: string): Promise<BatchGroup | GroupGate> => {
            const branch = `${name}${path}`
            if (path === "") return { branch, worktree: whole, lanes: first.merged, bumps: await bumpOnce(whole, base, branch, lanes.map((lane) => lane.lane)) }
            const worktree = await add(branch)
            const done = await integrate(worktree, branch, into, lanes, stamp)
            if (done.leftOut.length > 0) {
                await drop(worktree)
                return { verdict: "unjudged", detail: `${done.leftOut.map((out) => `${out.lane} (${out.detail})`).join(", ")} did not merge into ${branch} although it merged into ${name}` }
            }
            return { branch, worktree, lanes: done.merged, bumps: await bumpOnce(worktree, base, branch, lanes.map((lane) => lane.lane)) }
        }
        const found = await isolate(mergeable, async (lanes, path) => {
            const group = await groupOf(lanes, path)
            if (!("branch" in group)) {
                gates.push({ branch: `${name}${path}`, lanes: lanes.map((lane) => lane.lane), verdict: group.verdict, detail: group.detail })
                return group
            }
            const result = await deps.gate(group)
            groups.set(path, result.unchecked === true ? { ...group, unchecked: true } : group)
            gates.push({ branch: group.branch, lanes: lanes.map((lane) => lane.lane), verdict: result.verdict, detail: result.detail })
            say(`${group.branch} (${lanes.map((lane) => lane.lane).join(", ")}): ${result.verdict}${result.verdict === "green" ? "" : ` (${result.detail})`}`)
            // A group that is not green never lands: its halves, if the search splits it, are merged and gated in worktrees of their own.
            if (result.verdict !== "green") await drop(group.worktree)
            return result
        })
        // A green group the search holds (green alone, red together) does not land in this run.
        const landing = new Set(found.green.map((green) => groups.get(green.path)?.worktree))
        for (const group of groups.values()) if (!landing.has(group.worktree)) await drop(group.worktree)
        for (const red of found.red) outcomes.push({ lane: red.lane.lane, outcome: "red", batch: name, detail: red.detail })
        for (const held of found.held) for (const lane of held.lanes) outcomes.push({ lane: lane.lane, outcome: "held", batch: name, detail: held.detail })
        for (const unjudged of found.unjudged) for (const lane of unjudged.lanes) outcomes.push({ lane: lane.lane, outcome: "unjudged", batch: name, detail: unjudged.detail })
        for (const green of found.green) {
            const group = groups.get(green.path)
            if (group === undefined) continue
            try {
                if (!given.land) {
                    for (const each of group.lanes) outcomes.push({ lane: each.lane.lane, outcome: "gated", batch: group.branch, detail: given.push ? `green; ${group.branch} pushed` : "green" })
                    continue
                }
                let landed: GroupLanded
                try {
                    landed = await coordinate({ kind: "land", label: "batch land " + group.branch, cwd: group.worktree }, () => landGroup(group, { dir, into, profile: given.profile, say }, deps.land))
                } catch (error) {
                    const detail = error instanceof Refusal ? `${error.code}: ${error.message}` : firstLine(error)
                    say(`${group.branch}: NOT landed (its gate was green): ${detail}`)
                    for (const each of group.lanes) outcomes.push({ lane: each.lane.lane, outcome: "not-landed", batch: group.branch, detail })
                    continue
                }
                // A group rebuilt on a moved land branch lands with new merge commits and bumps: the statuses and the report name those.
                groups.set(green.path, landed.group)
                for (const out of landed.dropped) {
                    const detail = droppedDetail(out, group.branch, `origin/${into}`)
                    say(`${out.lane}: NOT landed: ${detail}`)
                    outcomes.push({ lane: out.lane, outcome: "conflict", batch: group.branch, detail, files: out.files })
                }
                await afterLanding(landed.group, landed, { main, dir, into, profile: given.profile, say }, deps.land)
                for (const each of landed.group.lanes) {
                    const cleanup = await deps.cleanup({ root: each.lane.path, lane: each.lane.lane, branch: each.lane.branch, laneSha: each.lane.head, dir, keep: given.keep })
                    outcomes.push({ lane: each.lane.lane, outcome: "landed", batch: group.branch, sha: each.merge, ...(landed.rechecked || landed.group.unchecked === true ? { detail: [...(landed.group.unchecked === true ? [UNCHECKED] : []), ...(landed.rechecked ? [`${into} had moved: re-checked`] : [])].join("; ") } : {}), cleanup: cleanup.line })
                }
            } finally {
                // Gated, landed or not landed: this group's worktree is done; the next green group's is the one still in use.
                await drop(group.worktree)
            }
        }
    } finally {
        // The batch worktrees are this run's own: whatever an error left is removed here, their branches kept (a pushed batch branch stays on origin for inspection).
        for (const worktree of [...live].toReversed()) await drop(worktree, true)
    }
    const order = new Map(given.lanes.map((lane, index) => [lane.lane, index]))
    return {
        name,
        into,
        base,
        settings: given.settings,
        skipped: given.skipped,
        lanes: outcomes.toSorted((left, right) => (order.get(left.lane) ?? 0) - (order.get(right.lane) ?? 0)),
        gates,
        bumps: [...groups.values()].filter((group) => outcomes.some((outcome) => outcome.batch === group.branch && (outcome.outcome === "landed" || outcome.outcome === "gated"))).map((group) => ({ branch: group.branch, bumps: group.bumps })),
    }
}

/** The report lines of a batch. Pure. */
const batchLines = (data: LaneBatch): string[] => [
    `${data.name}: ${String(data.lanes.length)} lane(s) from ${data.into} ${data.base.slice(0, 10)}; ${String(data.lanes.filter((lane) => lane.outcome === "landed").length)} landed`,
    ...data.lanes.map((lane) => `  ${lane.lane}: ${lane.outcome}${lane.sha === undefined ? "" : ` as ${lane.sha.slice(0, 10)}`}${lane.batch === undefined ? "" : ` (${lane.batch})`}${lane.detail === undefined ? "" : `: ${lane.detail}`}${lane.cleanup === undefined ? "" : `; ${lane.cleanup}`}`),
    ...data.bumps.flatMap((group) => group.bumps.map((bump) => `  ${group.branch}: ${bump.name} ${bump.from} -> ${bump.to}`)),
    ...data.skipped.map((skip) => `  skipped ${skip.lane}: ${skip.reason}`),
]

/** The lane names of `--lanes a,b,c`. */
const laneList = (flag: string | undefined): string[] | undefined => (flag === undefined ? undefined : flag.split(",").map((lane) => lane.trim()).filter((lane) => lane !== "").map(checkLaneName))

export const laneBatchVerb = defineVerb({
    path: ["lane", "batch"],
    summary: "batch landing, a merge queue (off unless devSync.laneBatch.enabled of the local settings is true; refused LANE_BATCH_OFF otherwise): take the lanes of this repository in the lanes folder that passed their own gate (pushed at HEAD by lane gate --push, clean, not landed; --ungated also takes committed lanes that did not pass their own gate; --lanes narrows them), at most laneBatch.maxLanes, oldest first; merge them into a branch <prefix>batch-<n> from origin/<land branch> with git merge --no-ff (one revertible merge commit per lane; a lane that does not merge is left out and reported); give each published package it changes ONE version step above the land branch's (pins a lane raised kept equal, changelog sections folded into one); run lane gate on the batch branch once, the same gate at the same level; green lands it as it is (fast-forward under the dev lock, with the dev publish, lane pull, CI watch and lane cleanup of a lane landing); red halves the batch, each half on its own branch and gate beside the others until the failing lanes are isolated: they are reported and not landed, the rest land; lane gate itself is unchanged",
    effect: "remote",
    roles: EVERYONE,
    schema: "starci/lane-batch",
    flags: {
        lanes: { kind: "string", summary: "only these lanes, comma-separated (default: every ready lane of the lanes folder, up to laneBatch.maxLanes)" },
        ungated: { kind: "boolean", summary: "also take committed, clean, unlanded lanes that did not pass their own lane gate --push (the batch gate is their gate; a red one is isolated by halving and not landed)" },
        push: { kind: "boolean", summary: "push each batch branch whose gate is green (lane gate --push on it); without it the batch is gated and nothing is pushed" },
        land: { kind: "boolean", summary: "after a green pushed gate, land each green group on the land branch, under the dev lock, its merge commits kept" },
        full: { kind: "boolean", summary: "with --land: run the full gate although land.unchecked of this computer and of the repository would let the batch land before it; green, it settles every full check dev owes" },
        keep: { kind: "boolean", summary: "with --land: keep each landed lane's worktree (default: removed as lane gate --land removes it)" },
        into: { kind: "string", summary: "the branch to merge from and land into, overriding devSync.repos.<repo>.landInto of the local settings (default dev)" },
        prefix: { kind: "string", summary: "the prefix of the batch branch (default: the <word>- every chosen lane's name starts with, e.g. h-, else none)" },
        wait: { kind: "string", summary: "seconds each gate waits for a lock another process holds before LOCK_BUSY (default: until it is free)" },
        dir: { kind: "string", summary: "the lanes folder (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml)" },
        profile: { kind: "string", summary: "app or harness (default: harness in the harness checkout, else app)" },
    },
    run: async (context, flags) => {
        const settings = laneBatchOf(loadDevSettings().devSync)
        assertBatchEnabled(settings, machinesFile())
        if (flags.land && !flags.push) throw new Refusal("CLI_USAGE", "--land lands pushed, gated batches: give --push too")
        if (flags.keep && !flags.land) throw new Refusal("CLI_USAGE", "--keep keeps the worktrees of landed lanes: give --land too")
        if (flags.full && !flags.land) throw new Refusal("CLI_USAGE", "--full asks a landing for its full gate: give --land too")
        assertPosixSh("lane batch")
        const say = context.progress
        const root = await repositoryRoot(context.cwd)
        const main = await mainCheckout(root)
        const dir = lanesDir(flags.dir)
        const into = landInto(flags.into, main)
        const profile = profileNameFor(root, flags.profile)
        const only = laneList(flags.lanes)
        const fetched = await gitOut(main, ["fetch", "-q", "--prune", "origin"])
        if (!fetched.ok) throw new Refusal("LANE_BATCH_FETCH", `git fetch origin: ${fetched.err}`)
        const base = (await gitOut(main, ["rev-parse", "--verify", "-q", `origin/${into}^{commit}`])).out
        if (base === "") throw new Refusal("LANE_LAND_NO_BRANCH", `origin has no branch ${into}`)
        const { chosen, skipped } = selectLanes(await readCandidates(main, dir, into), { only, max: settings.maxLanes, ungated: flags.ungated })
        if (chosen.length === 0) {
            const data: LaneBatch = { name: "", into, base, settings, skipped, lanes: [], gates: [], bumps: [] }
            return { data, message: [`no lane is ready to land (${String(skipped.length)} skipped)`, ...skipped.map((skip) => `  ${skip.lane}: ${skip.reason}`)].join("\n"), exitCode: only === undefined ? 0 : 1 }
        }
        const branches = (await gitOut(main, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes/origin"])).out.split("\n").map((ref) => ref.replace(/^origin\//u, ""))
        const name = nextBatchName(flags.prefix ?? commonPrefix(chosen.map((lane) => lane.lane)), branches)
        say(`${name}: ${chosen.map((lane) => lane.lane).join(", ")} from origin/${into} ${base.slice(0, 10)}`)
        const whole = realBatchGate({ dir, into, profile, push: flags.push, wait: flags.wait, say })
        const data = await runLaneBatch({ main, dir, into, base, name, lanes: chosen, profile, push: flags.push, land: flags.land, keep: flags.keep, settings, skipped, say }, {
            gate: flags.land ? landingGate({ dir, into, profile, full: flags.full, wait: flags.wait, say }, whole) : whole,
            land: realLandDeps,
            cleanup: (each) => cleanupLanded(each),
        })
        const done = data.lanes.every((lane) => lane.outcome === (flags.land ? "landed" : "gated"))
        return { data, message: batchLines(data).join("\n"), exitCode: done ? 0 : 1 }
    },
})
