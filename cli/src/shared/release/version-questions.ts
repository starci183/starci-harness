import { captureNpm } from "../exec.js"
import { captureGit, isAncestor, resolveSha } from "../git.js"
import { NPMJS_FLAGS } from "../local-refs.js"
import { npmCopy, npmTagged } from "../../core/deps/npm-copy.js"
import type { NpmCopy, TaggedCopy } from "../../core/deps/npm-copy.js"
import { contentDigest, unshipped } from "../../core/deps/packages.js"
import type { WorkspacePackage } from "../workspace.js"
import { judgeContent, nextVersion } from "../../core/release/publish-judge.js"
import type { Action } from "../../core/release/publish-judge.js"

export interface PlanRow {
    readonly package: string
    readonly version: string
    readonly dir: string
    readonly distTag: string
    readonly action: Action
    /** Why the row has its action, in a sentence (publish-judge.ts judgeContent). */
    readonly reason: string
    /** The finding code of an `unchanged` row. */
    readonly code?: string
    /** The npm copy of this version has no content digest, so only its commit can show a change (judgeBumped). */
    readonly legacy?: boolean
}

/** The npm dist-tag of a version: its prerelease id (1.0.0-alpha.3 -> alpha), else latest. */
export const distTagOf = (version: string): string => /^\d+\.\d+\.\d+-([A-Za-z]+)/.exec(version)?.[1] ?? "latest"

/** What judging a package asks of the world; the specs replace it. */
export interface PublishQuestions {
    /** The copy npm serves of `name@version`, undefined when it does not. */
    readonly served: (name: string, version: string) => Promise<NpmCopy | undefined>
    /** The newest version npm serves under a dist-tag. */
    readonly tagged: (name: string, tag: string) => Promise<TaggedCopy | undefined>
    /** The number the land branch holds for a package; only a lane is judged against one. */
    readonly held?: (name: string) => Promise<{ readonly version: string; readonly holder: string } | undefined>
    /** The content digest of the package folder at this commit (packages.ts contentDigest). */
    readonly content: (pkg: WorkspacePackage) => Promise<string>
}

export const askTheWorld = (root: string): PublishQuestions => ({
    served: (name, version) => npmCopy(root, name, version),
    tagged: (name, tag) => npmTagged(root, name, tag),
    content: (pkg) => contentDigest(root, pkg.relativeDir),
})

/** The shipped files of the package folder `dir` that differ between `from` and HEAD; undefined when git cannot diff from `from`. */
const shippedChanges = async (root: string, from: string, dir: string): Promise<string[] | undefined> => {
    const diff = await captureGit(["diff", "--name-only", "--no-renames", "-z", from, "HEAD", "--", dir], root)
    if (diff.exitCode !== 0) return undefined
    return diff.stdout.split("\0").filter((path) => path !== "" && !unshipped(path.slice(dir.length + 1)))
}

/** The commit npm recorded for a published version (its `gitHead`), when this repository's history holds it. */
const publishedFrom = async (row: PlanRow, root: string): Promise<string | undefined> => {
    const view = await captureNpm(["view", `${row.package}@${row.version}`, "gitHead", ...NPMJS_FLAGS], root)
    const sha = view.stdout.trim()
    if (view.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(sha)) return undefined
    return (await isAncestor(root, sha, "HEAD")) ? sha : undefined
}

/**
 * The packages whose version is on npm from before packages carried a content digest, and whose shipped files changed since: the legacy judgement, by the commit npm recorded.
 * It stays for those copies only, because nothing else says what they shipped; once a package is published with `starciContent`, the digest answers (judgeContent) and the commit
 * is never asked. The packages judged are those changed since `base` (CI's plan base; empty: every package); each is compared with the commit npm recorded for its published version,
 * else with `base`; a package neither can measure is not judged. The reason of each stale package, by name.
 */
const judgeBumped = async (rows: readonly PlanRow[], root: string, base: string): Promise<Map<string, string>> => {
    const from = base.trim() === "" ? undefined : await resolveSha(root, base.trim()).catch(() => undefined)
    const stale = await Promise.all(
        rows
            .filter((row) => row.action === "published" && row.legacy === true && row.dir !== ".")
            .map(async (row): Promise<readonly [string, string] | undefined> => {
                if (from !== undefined && (await shippedChanges(root, from, row.dir))?.length === 0) return undefined
                const since = (await publishedFrom(row, root)) ?? from
                if (since === undefined) return undefined
                const changed = await shippedChanges(root, since, row.dir)
                if (changed === undefined || changed.length === 0) return undefined
                return [row.package, `${row.dir}: ${changed.slice(0, 3).join(", ")}${changed.length > 3 ? ", ..." : ""} changed since ${since.slice(0, 9)}; raise it to ${nextVersion(row.version)}`]
            }),
    )
    return new Map(stale.filter((line): line is readonly [string, string] => line !== undefined))
}

/** The row of each package of `chosen`, each judged by its own content. */
export const planOf = async (ask: PublishQuestions, chosen: readonly WorkspacePackage[]): Promise<PlanRow[]> =>
    Promise.all(
        chosen.map(async (pkg): Promise<PlanRow> => {
            const row = { package: pkg.name, version: pkg.version, dir: pkg.relativeDir, distTag: distTagOf(pkg.version) }
            if (pkg.private) return { ...row, action: "private", reason: "private, never published" }
            const served = await ask.served(pkg.name, pkg.version)
            // The repository's own package (dir ".") has no folder of its own to digest: on npm or not is all that is said of it.
            if (pkg.relativeDir === ".") return served === undefined ? { ...row, action: "publish", reason: "version not on npm" } : { ...row, action: "published", reason: "on npm" }
            const content = await ask.content(pkg)
            const tagged = served === undefined || (served.content !== undefined && served.content !== content) ? await ask.tagged(pkg.name, row.distTag) : undefined
            const verdict = judgeContent({ name: pkg.name, version: pkg.version, content, served, tagged, held: await ask.held?.(pkg.name) })
            return { ...row, ...verdict }
        }),
    )

/** The rows with each legacy package that changed under its published number (judgeBumped) marked `refused`: from here on a `refused` row is a version to raise. */
export const withStale = async (rows: readonly PlanRow[], root: string, base: string | undefined): Promise<PlanRow[]> => {
    const stale = base === undefined ? new Map<string, string>() : await judgeBumped(rows, root, base)
    return rows.map((row) => (stale.has(row.package) ? { ...row, action: "refused", reason: stale.get(row.package) ?? "" } : row))
}

/** The version step of judgePlan alone, for the packages of `chosen`: a `refused` row is changed content under a number already taken. The lane gate asks it (core/lane/version-gate.ts). */
export const judgeVersions = async (root: string, chosen: readonly WorkspacePackage[], base: string | undefined, ask: PublishQuestions): Promise<PlanRow[]> =>
    withStale(await planOf(ask, chosen), root, base)

/** What a `refused` row says: the package, its number and why. */
export const refusedLine = (row: PlanRow): string => `${row.package}@${row.version}: ${row.reason}`
