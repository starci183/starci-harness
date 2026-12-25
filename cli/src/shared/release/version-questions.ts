import { npmCopy, npmTagged } from "../packages/npm-copy.js"
import type { NpmCopy, TaggedCopy } from "../packages/npm-copy.js"
import { contentDigest } from "../packages/packages.js"
import type { WorkspacePackage } from "../workspace.js"
import { judgeContent } from "./publish-judge.js"
import type { Action } from "./publish-judge.js"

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

/** The row of each package of `chosen`, each judged by its own content; a `refused` row is changed content under a number already taken. */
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

/** What a `refused` row says: the package, its number and why. */
export const refusedLine = (row: PlanRow): string => `${row.package}@${row.version}: ${row.reason}`
