import { Refusal } from "../../shared/errors.js"
import { captureGit } from "../../shared/git.js"
import { inOrder } from "../../shared/sequential.js"
import { coveredBy, listPackages, ownersOf } from "../../shared/workspace.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { assertRegistryAnswers } from "../../shared/packages/npm-copy.js"
import { committedContent, isContent } from "../../shared/packages/packages.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { askTheWorld, planOf, refusedLine } from "../../shared/release/version-questions.js"
import { meetsPin } from "../../shared/release/pin-range.js"
import { CLI_DIR } from "../../shared/packages/pack-loads.js"
import type { PlanRow, PublishQuestions } from "../../shared/release/version-questions.js"

/**
 * The version comparison of a harness lane, run by `lane gate` right after its merge and by the re-check of a landing whose branch moved
 * (contexts/lane/check/harness-gate.yaml). A landing before its full check never runs it: the train judges the same before main moves. The rule is the release train's own (version-questions.ts planOf, the version step of judgePlan), asked before the
 * landing instead of after it, when one slip already blocks every release. What it adds is whose slip it is: a package the lane changed refuses, one that dev
 * already held unraised is a reminder, so one lane's slip never stops the others.
 */

/** How many files a refusal names per package. */
const NAMED_FILES = 10
/** How many packages the reminder asks npm about at once: each question is a node process, and the machine's memory is shared. */
const REMIND_AT_ONCE = 6

const UNREACHABLE = "DEPS_REGISTRY_UNREACHABLE"

/** What the comparison asks of the world: the publish judgement's questions, and first whether npm answers at all (`reachable` refuses DEPS_REGISTRY_UNREACHABLE). */
export interface LaneQuestions extends PublishQuestions {
    readonly reachable: () => Promise<void>
}

const isUnreachable = (error: unknown): error is Refusal => error instanceof Refusal && error.code === UNREACHABLE

/** The content files of each public package that differ between the commit `fork` and HEAD, from the repository root, by package name: a package that is not a key was not changed. */
const changedByLane = async (root: string, fork: string, packages: readonly WorkspacePackage[]): Promise<Map<string, string[]>> => {
    const diff = await captureGit(["diff", "--name-only", "--no-renames", "-z", fork, "HEAD"], root)
    if (diff.exitCode !== 0) throw new Refusal("LANE_GATE_FETCH", `git diff ${fork.slice(0, 10)} HEAD, which says what packages the lane changed: ${diff.stderr.trim()}`)
    const changed = new Map<string, string[]>()
    for (const file of diff.stdout.split("\0")) {
        for (const owner of file === "" ? [] : ownersOf(packages, file)) {
            if (owner.private || owner.relativeDir === ".") continue
            const inside = coveredBy([owner.relativeDir], file) ? file.slice(owner.relativeDir.length + 1) : undefined
            if (inside === undefined || isContent(inside)) changed.set(owner.name, [...(changed.get(owner.name) ?? []), file])
        }
    }
    return changed
}

/**
 * npm's answers, and for a version npm does not serve yet the copy the land branch holds under that number: a number another lane landed is taken from then on,
 * whether or not the train has published it.
 */
const withLandBranch = (ask: PublishQuestions, root: string, fork: string, onto: string, packages: readonly WorkspacePackage[]): PublishQuestions => ({
    ...ask,
    served: async (name, version) => {
        const copy = await ask.served(name, version)
        const dir = packages.find((pkg) => pkg.name === name)?.relativeDir
        if (copy !== undefined || dir === undefined) return copy
        const held = await committedContent(root, fork, dir)
        return held?.version === version ? { integrity: undefined, source: undefined, content: held.content, holder: `${onto} (not on npm yet)` } : undefined
    },
    held: async (name) => {
        const dir = packages.find((pkg) => pkg.name === name)?.relativeDir
        const version = dir === undefined ? undefined : (await committedContent(root, fork, dir))?.version
        return version === undefined ? undefined : { version, holder: onto }
    },
})

const namedFiles = (files: readonly string[]): string => `${files.slice(0, NAMED_FILES).join(", ")}${files.length > NAMED_FILES ? ` and ${String(files.length - NAMED_FILES)} more` : ""}`

/** What the refusal says of one package: the files the lane changed, those of its folder and those it is built from, that it needs a new version for them, and the judgement's line. */
const blockedLine = (row: PlanRow, files: readonly string[]): string => {
    const inside = files.filter((file) => coveredBy([row.dir], file))
    const outside = files.filter((file) => !inside.includes(file))
    const said = [inside.length === 0 ? "" : `${namedFiles(inside)} changed`, outside.length === 0 ? "" : `${namedFiles(outside)} changed, which ${row.package} ships (starci.builtFrom of ${row.dir}/package.json)`].filter((part) => part !== "")
    return `${said.join(", and ")}, so ${row.package} needs a new version: ${refusedLine(row)}`
}

/** Says, never throws on, the packages the land branch already holds changed under a published number. */
const remind = async (root: string, others: readonly WorkspacePackage[], ask: LaneQuestions, say: (line: string) => void): Promise<void> => {
    const batches = Array.from({ length: Math.ceil(others.length / REMIND_AT_ONCE) }, (_, at) => others.slice(at * REMIND_AT_ONCE, (at + 1) * REMIND_AT_ONCE))
    try {
        await ask.reachable()
        await inOrder(batches, async (batch) => {
            for (const row of await planOf(ask, batch)) {
                if (row.action === "refused") say(`REMINDER: RELEASE_VERSION_NOT_BUMPED ${refusedLine(row)}. This lane did not change it, so it does not block the lane, but it blocks the next release`)
            }
        })
    } catch (error) {
        if (!isUnreachable(error)) throw error
        say(`REMINDER: the version comparison with npm DID NOT RUN to its end for the packages this lane did not change (it does not block the lane): ${error.message}`)
    }
}

/** A public package that requires a sibling at a version the sibling's folder no longer holds. */
interface Skew {
    readonly pkg: WorkspacePackage
    readonly name: string
    readonly spec: string
    readonly sibling: WorkspacePackage
}

// The CLI installs its siblings from npm and is moved onto them by the train, so its requirements are not judged before a landing.
const skewsOf = (publics: readonly WorkspacePackage[]): Skew[] =>
    publics.filter((pkg) => pkg.relativeDir !== CLI_DIR).flatMap((pkg) =>
        Object.entries(pkg.requires).flatMap(([name, spec]) => {
            const sibling = publics.find((other) => other.name === name)
            return sibling === undefined || meetsPin(spec, sibling.version) ? [] : [{ pkg, name, spec, sibling }]
        }))

const skewLine = ({ pkg, name, spec, sibling }: Skew): string =>
    `${pkg.name}@${pkg.version} requires ${name} ${spec}, but ${sibling.relativeDir} is ${sibling.version}; set the requirement to ${sibling.version} and give ${pkg.name} a number that is free`

/**
 * The release train's RELEASE_DEPENDENCY_SKEW, asked before the landing: a package the next release publishes (npm does not serve its number) requires each
 * sibling at the version the sibling holds. One the lane changed, on either side, refuses; one dev already held is a reminder.
 */
const assertSiblingRequires = async (publics: readonly WorkspacePackage[], changed: ReadonlyMap<string, readonly string[]>, ask: LaneQuestions, say: ((line: string) => void) | undefined): Promise<void> => {
    const skews = skewsOf(publics)
    if (skews.length === 0) return
    const blocked: Skew[] = []
    try {
        await ask.reachable()
        await inOrder(skews, async (skew) => {
            if ((await ask.served(skew.pkg.name, skew.pkg.version)) !== undefined) return
            if (changed.has(skew.pkg.name) || changed.has(skew.name)) blocked.push(skew)
            else say?.(`REMINDER: RELEASE_DEPENDENCY_SKEW ${skewLine(skew)}. This lane changed neither, so it does not block the lane, but it blocks the next release`)
        })
    } catch (error) {
        if (!isUnreachable(error)) throw error
        throw new Refusal(UNREACHABLE, `the sibling requirements DID NOT get their comparison with npm, so whether ${skews.map(skewLine).join("; ")} stops the next release is unknown: run lane gate again once npm answers (${error.message})`)
    }
    if (blocked.length > 0) throw new Refusal("RELEASE_DEPENDENCY_SKEW", `the next release would be refused: ${blocked.map(skewLine).join("; ")}`)
}

/**
 * Refuses RELEASE_VERSION_NOT_BUMPED for each public package whose content the lane changed against `onto` (the land branch it merged) while its number is already
 * taken: npm serves it with other content, or `onto` holds it. npm unreachable refuses DEPS_REGISTRY_UNREACHABLE for such a package, as the gate's fetch and every
 * other registry question of the harness do: an unknown is never a yes. With `say`, the packages the lane did not change are compared too, as reminders only.
 * An app's lane is not judged: its packages are pins, judged by the deps gate (shared/packages/push-gate.ts).
 */
export const assertLaneVersions = async (given: { readonly root: string; readonly profile: LandProfileName; readonly onto: string; readonly say?: (line: string) => void }, ask?: LaneQuestions): Promise<void> => {
    const { root, profile, onto, say } = given
    if (profile !== "harness") return
    const questions = ask ?? { ...askTheWorld(root), reachable: () => assertRegistryAnswers(root) }
    const started = Date.now()
    const base = await captureGit(["merge-base", "HEAD", onto], root)
    if (base.exitCode !== 0) throw new Refusal("LANE_GATE_FETCH", `git merge-base HEAD ${onto}, which says what the lane changed: ${base.stderr.trim()}`)
    const fork = base.stdout.trim()
    const packages = listPackages(root)
    const publics = packages.filter((pkg) => !pkg.private && pkg.relativeDir !== ".")
    const changed = await changedByLane(root, fork, packages)
    const mine = publics.filter((pkg) => changed.has(pkg.name))
    try {
        if (mine.length > 0) await questions.reachable()
        const rows = await planOf(withLandBranch(questions, root, fork, onto, packages), mine)
        const blocked = rows.filter((row) => row.action === "refused")
        if (blocked.length > 0) {
            throw new Refusal("RELEASE_VERSION_NOT_BUMPED", `the lane changes a published package under a number that is already taken: ${blocked.map((row) => blockedLine(row, changed.get(row.package) ?? [])).join("; ")}. Raise each version in its package.json, add its CHANGELOG entry, commit, then run lane gate again (a README counts: npm serves it). How: contexts/update/harness/change-code.yaml`)
        }
    } catch (error) {
        if (!isUnreachable(error)) throw error
        throw new Refusal(UNREACHABLE, `the version comparison with npm DID NOT RUN, so whether ${mine.map((pkg) => `${pkg.name}@${pkg.version}`).join(", ")}, changed by this lane, need a new number is unknown: run lane gate again when the registry answers. ${error.message}`)
    }
    await assertSiblingRequires(publics, changed, questions, say)
    if (say === undefined) return
    say(`version comparison: ${mine.length === 0 ? "the lane changes no published package" : `${mine.map((pkg) => `${pkg.name}@${pkg.version}`).join(", ")} may land`} (${((Date.now() - started) / 1000).toFixed(1)} s)`)
    await remind(root, publics.filter((pkg) => !changed.has(pkg.name)), questions, say)
}
