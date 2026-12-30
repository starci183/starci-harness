import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { loadDevSettings } from "../config/machines.js"
import { Refusal } from "../errors.js"
import { gitOutcome } from "../git.js"
import { truthData } from "../truth-data.js"
import type { LandProfileName } from "./land-profile.js"
import { landedLanesOf } from "./lane-state.js"

/**
 * The full check a landing owes (contexts/lane/land/unchecked.yaml). Either of two switches opens the road: `land.unchecked` of this computer's settings.yaml or `land.unchecked` of
 * the repository's own tree. The debt and its settlement are trailers of commits on dev, so any clone that holds the history reads them, a runner's
 * too: `Full-check: owed` on a commit that landed before its full check, `Full-check: green <tree>` on the first landing whose own full gate judged a tree that holds it.
 */

type Git = (cwd: string, args: readonly string[]) => Promise<{ readonly ok: boolean; readonly out: string; readonly err: string }>

const TRAILER = "Full-check"

/** How the trailer of an owing landing begins; what follows says why and is not read. */
const OWED = `${TRAILER}: owed`

/** The trailer of a landing that owes its full check: it names the switch that let it through. */
export const OWED_TRAILER = `${OWED} (land.unchecked)`

/** The trailer that settles every debt below the commit of `tree`; it counts on a commit of that very tree only, so a message copied to another commit settles nothing. Pure. */
export const settledTrailer = (tree: string): string => `${TRAILER}: green ${tree}`

/** A landing whose full check is owed, and the lanes in it. */
export interface OwedCheck {
    readonly sha: string
    readonly lanes: readonly string[]
}

const MARKED = /^([0-9a-f]{40}) ([0-9a-f]{40})\n([\s\S]*)$/u

/** The newest settlements are enough: dev is one line, so each holds the older ones. */
const SETTLEMENTS = 20

/**
 * The landings `commit` holds whose full check is still owed: those with the owed trailer and no settlement above them, newest first. A history git cannot give whole (a
 * shallow clone, an unknown commit) refuses LAND_CHECK_UNREADABLE: an unknown is never a yes.
 */
export const owedAt = async (root: string, commit: string, git: Git = gitOutcome): Promise<readonly OwedCheck[]> => {
    const shallow = await git(root, ["rev-parse", "--is-shallow-repository"])
    if (!shallow.ok || shallow.out === "true") throw new Refusal("LAND_CHECK_UNREADABLE", `${root} holds no whole history, so whether ${commit.slice(0, 40)} owes its full check cannot be read: fetch it whole (git fetch --unshallow) and run this again`)
    const marked = async (range: readonly string[]): Promise<{ readonly sha: string; readonly tree: string; readonly body: string }[]> => {
        const log = await git(root, ["log", "-z", "--format=%H %T%n%B", `--grep=^${TRAILER}: `, ...range])
        if (!log.ok) throw new Refusal("LAND_CHECK_UNREADABLE", `git log ${commit.slice(0, 40)}, which says whether its full check is owed: ${log.err}`)
        return log.out.split("\0").flatMap((entry) => {
            const [, sha, tree, body] = MARKED.exec(entry.trim()) ?? []
            return sha === undefined || tree === undefined || body === undefined ? [] : [{ sha, tree, body }]
        })
    }
    const lines = (body: string): string[] => body.split("\n").map((line) => line.trim())
    const settled = (await marked([commit])).filter((each) => lines(each.body).includes(settledTrailer(each.tree))).slice(0, SETTLEMENTS)
    const open = await marked([commit, ...settled.map((each) => `^${each.sha}`)])
    return open.filter((each) => lines(each.body).some((line) => line.startsWith(OWED))).map((each) => ({ sha: each.sha, lanes: landedLanesOf(each.body).map((lane) => lane.lane) }))
}

/** What is owed, in words. Pure. */
export const owedLine = (owed: readonly OwedCheck[]): string => `the full check is owed for ${owed.map((each) => `${each.sha.slice(0, 10)} (${each.lanes.join(", ")})`).join(", ")}`

const SETTLE = "a lane landed with its full gate on the newest dev (starci lane gate <lane> --push --land --full) settles it"

/** Refuses LAND_CHECK_OWED while `commit` holds a landing whose full check is owed: `action` is what may not happen before it is green. */
export const assertNothingOwed = async (root: string, commit: string, action: string, git: Git = gitOutcome): Promise<void> => {
    const owed = await owedAt(root, commit, git)
    if (owed.length > 0) throw new Refusal("LAND_CHECK_OWED", `${action} waits: ${owedLine(owed)}; ${SETTLE}`)
}

/** Why a train of dev at `commit` stops, or undefined when nothing is owed: a train that runs by itself says it and pushes nothing. */
export const trainStop = async (root: string, commit: string, git: Git): Promise<string | undefined> => {
    const owed = await owedAt(root, commit, git)
    return owed.length === 0 ? undefined : `nothing released: ${owedLine(owed)}; ${SETTLE}`
}

/** Where a repository keeps its switch: an app beside what it declares, the harness beside the data of its lanes. */
export const SWITCH_FILES: Readonly<Record<LandProfileName, string>> = { app: ".starcistacks/application-stacks.yaml", harness: "contexts/lane/data/unchecked.yaml" }

const switchSchema = z.object({ land: z.object({ unchecked: z.boolean() }).optional() })

/** Whether the text of a switch file turns the switch on; text that does not say so leaves it off. */
const onIn = (text: string, profile: LandProfileName): boolean => {
    const parsed = (profile === "harness" ? truthData(switchSchema) : switchSchema).safeParse(parse(text))
    return parsed.success && parsed.data.land?.unchecked === true
}

/** The switch of the tree at `root`: the tree that lands, since a repository can only declare it by a landing. Absent or unreadable is off. */
const repositorySwitch = (root: string, profile: LandProfileName): boolean => {
    const file = join(root, SWITCH_FILES[profile])
    return existsSync(file) && onIn(readFileSync(file, "utf8"), profile)
}

/** The repository's switch as the commit `ref` of the repository at `root` holds it. */
export const switchOnIn = async (root: string, profile: LandProfileName, ref: string, git: Git): Promise<boolean> => {
    const shown = await git(root, ["show", `${ref}:${SWITCH_FILES[profile]}`])
    return shown.ok && onIn(shown.out, profile)
}

/** Why neither switch opens a landing before the full check for the tree at `root`, or undefined when one does: either is enough. */
export const switchedOff = (root: string, profile: LandProfileName): string | undefined =>
    loadDevSettings().land.unchecked || repositorySwitch(root, profile)
        ? undefined
        : `land.unchecked is on neither in .config/settings.yaml (this computer) nor in ${SWITCH_FILES[profile]} (the repository)`
