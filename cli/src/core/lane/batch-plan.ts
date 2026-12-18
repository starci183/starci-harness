import { Refusal } from "../../shared/errors.js"
import { EXACT_VERSION } from "../deps/dev-local.js"
import { compareVersions, siblingSpecs } from "../deps/publish-pins.js"

/**
 * The pure decisions of batch landing (`starci lane batch`, core/lane/batch.ts): which lanes a batch takes, the halving search that isolates the lanes
 * a red batch holds, and the one version step a batch gives each package it changes. Nothing here runs git or touches a file.
 */

/** One lane worktree as the batch reads it. */
export interface LaneCandidate {
    readonly lane: string
    readonly branch: string
    readonly path: string
    /** The worktree's HEAD. */
    readonly head: string
    /** origin/<branch> as the last fetch saw it: a lane gate pushes the branch only after a green gate, so it equals `head` once the lane passed its own gate. */
    readonly pushed: string | undefined
    /** No tracked change outside the check cache records. */
    readonly clean: boolean
    /** Its HEAD already landed: a landed status names it, or origin/<into> already holds it. */
    readonly landed: boolean
    /** The commit time of `head`, in seconds: the oldest ready lane goes first. */
    readonly committedAt: number
}

/** A lane the batch did not take, and why. */
export interface SkippedLane {
    readonly lane: string
    readonly reason: string
}

/**
 * The lanes one batch takes: those that passed their own gate (the branch pushed at HEAD by `lane gate --push`, a clean tree, not landed yet), only the
 * ones `only` names when it is given, oldest first, at most `max`. Every other lane is listed with its reason. Pure.
 */
export const selectLanes = (candidates: readonly LaneCandidate[], given: { readonly only?: readonly string[] | undefined; readonly max: number }): { readonly chosen: LaneCandidate[]; readonly skipped: SkippedLane[] } => {
    const skipped: SkippedLane[] = []
    const only = given.only === undefined ? undefined : new Set(given.only)
    if (only !== undefined) for (const lane of only) if (!candidates.some((candidate) => candidate.lane === lane)) skipped.push({ lane, reason: "no lane worktree of that name in the lanes folder" })
    const ready: LaneCandidate[] = []
    for (const candidate of candidates) {
        if (only !== undefined && !only.has(candidate.lane)) continue
        if (candidate.landed) skipped.push({ lane: candidate.lane, reason: "already landed" })
        else if (!candidate.clean) skipped.push({ lane: candidate.lane, reason: "tracked changes are not committed" })
        else if (candidate.pushed === undefined) skipped.push({ lane: candidate.lane, reason: `origin has no ${candidate.branch}: it has not passed lane gate --push` })
        else if (candidate.pushed !== candidate.head) skipped.push({ lane: candidate.lane, reason: `HEAD ${candidate.head.slice(0, 10)} is not origin/${candidate.branch} ${candidate.pushed.slice(0, 10)}: its newest commits have not passed lane gate --push` })
        else ready.push(candidate)
    }
    const ordered = ready.toSorted((left, right) => left.committedAt - right.committedAt || left.lane.localeCompare(right.lane))
    const chosen = ordered.slice(0, given.max)
    for (const over of ordered.slice(given.max)) skipped.push({ lane: over.lane, reason: `over maxLanes (${String(given.max)}): the next batch takes it` })
    return { chosen, skipped }
}

/** How one gate of a group of lanes ended: green, red (the lanes' fault), or unjudged (out of memory, no verdict, a refusal that names no lane). */
export type GroupVerdict = "green" | "red" | "unjudged"

/** The verdict of one group's gate and what it said. */
export interface GroupGate {
    readonly verdict: GroupVerdict
    readonly detail: string
}

/** What the halving search found: the groups that are green together, the lanes red alone, and the groups held or left unjudged. */
export interface Isolated<L> {
    /** Groups whose own gate is green: each lands as one batch, in this order. `path` names the group: "" the whole batch, "-1", "-2-1" its halves. */
    readonly green: { readonly lanes: readonly L[]; readonly path: string }[]
    /** Lanes whose gate is red alone: the failing lanes. */
    readonly red: { readonly lane: L; readonly detail: string }[]
    /** Groups green alone whose sibling half is green too while their parent is red: red only together, so the later half waits for the next batch. */
    readonly held: { readonly lanes: readonly L[]; readonly detail: string }[]
    /** Groups whose gate gave no verdict: never landed, never blamed. */
    readonly unjudged: { readonly lanes: readonly L[]; readonly detail: string }[]
}

/** A limiter that runs at most `limit` tasks at once. */
const limiter = (limit: number): (<T>(task: () => Promise<T>) => Promise<T>) => {
    let running = 0
    const waiting: (() => void)[] = []
    return async <T>(task: () => Promise<T>): Promise<T> => {
        if (running >= limit) await new Promise<void>((resume) => waiting.push(resume))
        running += 1
        try {
            return await task()
        } finally {
            running -= 1
            waiting.shift()?.()
        }
    }
}

/**
 * The merge-queue search: gate the whole group; green lands whole; red splits in two halves (the first the larger) gated side by side, at most `limit`
 * gates at once, until each red is one lane. A red parent whose halves are both green is red only together: the first half stays green and the second is
 * held for the next batch, so a combination known red never lands. A gate with no verdict is never split and never blames a lane. `gate` is handed the
 * group and its path. No check is skipped: every group that lands passed its own gate.
 */
export const isolate = async <L>(lanes: readonly L[], gate: (lanes: readonly L[], path: string) => Promise<GroupGate>, limit: number): Promise<Isolated<L>> => {
    const run = limiter(Math.max(1, limit))
    const visit = async (group: readonly L[], path: string): Promise<Isolated<L>> => {
        const result = await run(() => gate(group, path))
        if (result.verdict === "green") return { green: [{ lanes: group, path }], red: [], held: [], unjudged: [] }
        if (result.verdict === "unjudged") return { green: [], red: [], held: [], unjudged: [{ lanes: group, detail: result.detail }] }
        if (group.length === 1) return { green: [], red: group.map((lane) => ({ lane, detail: result.detail })), held: [], unjudged: [] }
        const half = Math.ceil(group.length / 2)
        const [first, second] = await Promise.all([visit(group.slice(0, half), `${path}-1`), visit(group.slice(half), `${path}-2`)])
        const clean = (part: Isolated<L>): boolean => part.red.length === 0 && part.unjudged.length === 0 && part.held.length === 0
        if (clean(first) && clean(second)) {
            const together = first.green.flatMap((each) => each.lanes)
            return { green: first.green, red: [], held: second.green.map((each) => ({ lanes: each.lanes, detail: `green alone, red together with ${String(together.length)} lane(s) of this batch (${result.detail}); the next batch gates it on the dev they land on` })), unjudged: [] }
        }
        return { green: [...first.green, ...second.green], red: [...first.red, ...second.red], held: [...first.held, ...second.held], unjudged: [...first.unjudged, ...second.unjudged] }
    }
    return lanes.length === 0 ? { green: [], red: [], held: [], unjudged: [] } : visit(lanes, "")
}

/** The folders whose package.json is a published version line: the CLI and each package of packages/. */
export const PUBLISHED_DIR = /^(?:cli|packages\/[^/]+)$/u

/** The changelog of a package folder: the CLI's is the root CHANGELOG.md, every package keeps its own. Pure. */
export const changelogOf = (dir: string): string => (dir === "cli" ? "CHANGELOG.md" : `${dir}/CHANGELOG.md`)

/**
 * One version step above `version`: the next prerelease number of a prerelease (1.1.0-alpha.265 -> 1.1.0-alpha.266, as `npm version prerelease`),
 * else the next patch (6.18.10 -> 6.18.11). Refused BATCH_VERSION_UNREADABLE for anything that is no exact version. Pure.
 */
export const oneStep = (version: string): string => {
    if (!EXACT_VERSION.test(version)) throw new Refusal("BATCH_VERSION_UNREADABLE", `"${version}" is no exact version`)
    const [core = "", ...rest] = version.split("-")
    const pre = rest.join("-")
    if (pre === "") {
        const [major = "0", minor = "0", patch = "0"] = core.split(".")
        return `${major}.${minor}.${String(Number(patch) + 1)}`
    }
    const ids = pre.split(".")
    const last = ids.findLastIndex((id) => /^\d+$/u.test(id))
    if (last === -1) return `${core}-${pre}.0`
    return `${core}-${ids.map((id, index) => (index === last ? String(Number(id) + 1) : id)).join(".")}`
}

/** A package as the batch reads it at a commit. */
export interface PackageAt {
    readonly dir: string
    readonly name: string
    readonly version: string
    readonly private: boolean
}

/** The one version step a batch gives a package. */
export interface PackageBump {
    readonly dir: string
    readonly name: string
    /** Its version on the land branch the batch starts from. */
    readonly from: string
    /** The batch's version: exactly one step above `from`, whatever the lanes raised it to. */
    readonly to: string
    /** The version the merged lanes left in its package.json. */
    readonly merged: string
}

/** A changed path that never makes a package changed: the check cache records the gates write. */
const IGNORED_CHANGE = /(?:^|\/)\.cache\//u

/**
 * The bumps of a batch: each published package (PUBLISHED_DIR, not private, present at the base) that the batch changes, a file under its folder or its
 * version, gets ONE step above its base version (`oneStep`), however many lanes raised it and to what. `base` and `merged` are the packages at the land
 * branch and at the merged tip, `changed` the paths between them. Pure.
 */
export const planBumps = (base: readonly PackageAt[], merged: readonly PackageAt[], changed: readonly string[]): PackageBump[] => {
    const before = new Map(base.map((pkg) => [pkg.dir, pkg]))
    return merged
        .filter((pkg) => PUBLISHED_DIR.test(pkg.dir) && !pkg.private)
        .flatMap((pkg) => {
            const was = before.get(pkg.dir)
            if (was?.name !== pkg.name) return []
            const touched = was.version !== pkg.version || changed.some((path) => path.startsWith(`${pkg.dir}/`) && !IGNORED_CHANGE.test(path))
            return touched ? [{ dir: pkg.dir, name: pkg.name, from: was.version, to: oneStep(was.version), merged: pkg.version }] : []
        })
        .toSorted((left, right) => left.dir.localeCompare(right.dir))
}

/** A version a lane raised: an exact version above the base's `from`. Pure. */
const raised = (value: string, from: string): boolean => EXACT_VERSION.test(value) && compareVersions(value, from) > 0

const HEADING = /^## (\S+)(.*)$/u

/**
 * A changelog with one section for the batch's version: every `## <v>` section whose version is above `from` (the lanes' own sections, duplicated or not
 * by the union merge, at whatever version each lane raised) folded into ONE `## <to>` section where the first of them stood, its paragraphs in order and
 * each kept once; the heading keeps the first section's suffix (its date). With no lane section, `fallback` becomes the section, before the first
 * `## ` heading (or at the end). Every other line is kept. Pure.
 */
export const foldChangelog = (text: string, from: string, to: string, fallback: { readonly body: string; readonly suffix: string }): string => {
    const lines = text.split("\n")
    const kept: string[] = []
    const paragraphs: string[] = []
    let suffix: string | undefined
    let at: number | undefined
    let folding = false
    let block: string[] = []
    const flush = (): void => {
        const paragraph = block.join("\n").trim()
        if (paragraph !== "" && !paragraphs.includes(paragraph)) paragraphs.push(paragraph)
        block = []
    }
    for (const line of lines) {
        const heading = HEADING.exec(line)
        if (heading !== null) {
            if (folding) flush()
            folding = raised(heading[1] ?? "", from)
            if (folding) {
                at ??= kept.length
                suffix ??= heading[2] ?? ""
                continue
            }
        }
        if (!folding) {
            kept.push(line)
            continue
        }
        if (line.trim() === "") flush()
        else block.push(line)
    }
    if (folding) flush()
    const body = paragraphs.length === 0 ? fallback.body.trim() : paragraphs.join("\n\n")
    const section = [`## ${to}${suffix ?? fallback.suffix}`, "", body, ""]
    const insertAt = at ?? (() => {
        const first = kept.findIndex((line) => line.startsWith("## "))
        return first === -1 ? kept.length : first
    })()
    if (at === undefined && insertAt === kept.length && kept.at(-1) !== "") kept.push("")
    return [...kept.slice(0, insertAt), ...section, ...kept.slice(insertAt)].join("\n")
}

/**
 * A manifest's sibling pins the batch moves: each exact pin of a bumped package a lane raised above that package's base version is set to the batch
 * version, so every pin a lane raised equals the one version the batch gives; a pin no lane raised (at or below the base) stays. Pure.
 */
export const manifestPins = (manifest: Readonly<Record<string, unknown>>, bumps: readonly PackageBump[]): Map<string, string> => {
    const pins = new Map<string, string>()
    for (const [name, spec] of siblingSpecs(manifest)) {
        const bump = bumps.find((each) => each.name === name)
        if (bump !== undefined && spec !== bump.to && raised(spec, bump.from)) pins.set(name, bump.to)
    }
    return pins
}

const ROW_KEY = /^ {2}(['"]?)([^'"\s#][^'"]*?)\1:(.*)$/u
const BLOCK_FIELD = /^( {4}(?:version|range):[ \t]*)(['"]?)(~?)([^'"\s#]+)\2(.*)$/u
const FLOW_FIELD = /((?:version|range):[ \t]*)(['"]?)(~?)([^'"\s,}#]+)\2/gu

/**
 * A pin data text (contexts/stack/pins.yaml in its one-line rows, a canon-pins.yaml in block rows) with each `version` and `range` (`~x.y.z`) of a bumped
 * package that a lane raised above its base version set to the batch version; quoting, comments and every other line kept. Pure.
 */
export const pinDataRaised = (text: string, bumps: readonly PackageBump[]): string => {
    let bump: PackageBump | undefined
    const moved = (value: string, current: PackageBump | undefined): string => (current !== undefined && value !== current.to && raised(value, current.from) ? current.to : value)
    return text
        .split("\n")
        .map((line) => {
            const row = ROW_KEY.exec(line)
            if (row !== null) {
                bump = bumps.find((each) => each.name === row[2])
                const rest = row[3] ?? ""
                if (bump === undefined || !rest.includes("{")) return line
                const current = bump
                const prefix = line.slice(0, line.length - rest.length)
                return `${prefix}${rest.replace(FLOW_FIELD, (_all, key: string, quote: string, tilde: string, value: string) => `${key}${quote}${tilde}${moved(value, current)}${quote}`)}`
            }
            if (!line.startsWith("    ")) bump = undefined
            const field = BLOCK_FIELD.exec(line)
            if (field === null || bump === undefined) return line
            return `${field[1] ?? ""}${field[2] ?? ""}${field[3] ?? ""}${moved(field[4] ?? "", bump)}${field[2] ?? ""}${field[5] ?? ""}`
        })
        .join("\n")
}

/** The next free batch name `<prefix>batch-<n>` among the branch names that exist (local and remote, without `origin/`). Pure. */
export const nextBatchName = (prefix: string, branches: readonly string[]): string => {
    const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}batch-(\\d+)(?:-|$)`, "u")
    const taken = branches.map((branch) => pattern.exec(branch)?.[1]).filter((n): n is string => n !== undefined).map(Number)
    return `${prefix}batch-${String(taken.length === 0 ? 1 : Math.max(...taken) + 1)}`
}

/** The prefix a batch branch takes: the `<word>-` every chosen lane's name starts with (`h-` for harness lanes), else none. Pure. */
export const commonPrefix = (lanes: readonly string[]): string => {
    const prefixes = new Set(lanes.map((lane) => /^([a-z0-9]+-)/u.exec(lane)?.[1] ?? ""))
    const [only] = [...prefixes]
    return prefixes.size === 1 && only !== undefined ? only : ""
}
