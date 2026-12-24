import type { NpmCopy, TaggedCopy } from "../packages/npm-copy.js"
import { compareVersions } from "../packages/publish-pins.js"

/** What publication does with one package: `publish` its version is not on npm and its content is not what npm already serves; `published` the version is on npm with the same content;
 * `unchanged` the version is new but its content equals the newest version on npm (nothing to publish); `refused` the version is on npm with other content; `private` it never ships. */
export type Action = "publish" | "published" | "unchanged" | "refused" | "private"

/** The finding code of a version bump that changed nothing: reported on the row, never thrown, since the package simply does not publish. */
export const UNCHANGED_CODE = "RELEASE_UNCHANGED_UNDER_NEW_VERSION"

/** One package's judgement: what publication does, why, and the finding code when the row is one. */
export interface Verdict {
    readonly action: Action
    readonly reason: string
    readonly code?: string
    /** The copy npm serves of this version has no content digest (published before packages carried one): the gitHead judgement is all that can be said (publish.ts judgeBumped). */
    readonly legacy?: boolean
}

/** What the judgement of one package reads. */
export interface ContentFacts {
    readonly name: string
    readonly version: string
    /** The content digest of this checkout's folder (packages.ts contentDigest). */
    readonly content: string
    /** The copy npm serves of this very version, undefined when it does not. */
    readonly served: NpmCopy | undefined
    /** The newest version under this version's dist-tag, undefined when the tag has none. */
    readonly tagged: TaggedCopy | undefined
    /** The number the land branch holds for the package, when a lane is judged against one: another lane may have raised it past this one's. */
    readonly held?: { readonly version: string; readonly holder: string } | undefined
}

/** The version after `version`: its last number raised by one (`1.1.0-alpha.242` to `1.1.0-alpha.243`, `2.3.4` to `2.3.5`); a prerelease without a number starts one (`1.0.0-beta` to `1.0.0-beta.1`). */
export const nextVersion = (version: string): string => {
    const [core = "", ...rest] = version.split("-")
    if (rest.length === 0) {
        const parts = core.split(".")
        const last = Number(parts.at(-1))
        return Number.isInteger(last) ? [...parts.slice(0, -1), String(last + 1)].join(".") : `${version}.1`
    }
    const pre = rest.join("-")
    const trailing = /^(.*\.)(\d+)$/u.exec(pre)
    return trailing === null ? `${core}-${pre}.1` : `${core}-${trailing[1] ?? ""}${String(Number(trailing[2]) + 1)}`
}

/** The first number no copy holds: the one after the highest of `versions`. */
export const nextFree = (versions: readonly string[]): string => nextVersion(versions.toSorted(compareVersions).at(-1) ?? "0.0.0")

const short = (digest: string): string => digest.slice(0, 12)

/**
 * Judges a package by what it ships, not by the commit it was published from. `content` is the digest of its shipped files without the version number (contentDigest), which each
 * published tarball carries as `starciContent`:
 *   - this version is not on npm and the newest published one carries the same content: `unchanged` (the bump was not needed; nothing publishes);
 *   - this version is not on npm otherwise: `publish`;
 *   - this version is on npm with the same content: `published`;
 *   - this version is on npm, or on the land branch, with other content: `refused`, naming the next free number. No other package is named: one that requires it is judged by its own content;
 *   - this version is below the one the land branch holds: `refused`, the same;
 *   - this version is on npm from before packages carried a content digest: `published`, `legacy` (the commit it was published from is the only witness left).
 */
export const judgeContent = (facts: ContentFacts): Verdict => {
    const { name, version, content, served, tagged, held } = facts
    const next = nextFree([version, ...(tagged === undefined ? [] : [tagged.version]), ...(held === undefined ? [] : [held.version])])
    const raise = `${next} is the next free number: raise ${name} to ${next}`
    if (held !== undefined && compareVersions(held.version, version) > 0) return { action: "refused", reason: `${version} is below the ${held.version} on ${held.holder}; ${raise}` }
    if (served === undefined) {
        if (tagged?.copy.content === undefined) {
            return { action: "publish", reason: tagged === undefined ? "version not on npm; nothing published before to compare with" : `version not on npm; ${tagged.version} carries no content digest to compare with` }
        }
        if (tagged.copy.content === content) {
            return {
                action: "unchanged",
                code: UNCHANGED_CODE,
                reason: `${UNCHANGED_CODE}: content equals ${name}@${tagged.version} on npm (${short(content)}); the bump to ${version} was unnecessary, keep ${tagged.version} and drop the bump (nothing publishes)`,
            }
        }
        return { action: "publish", reason: `version not on npm; content differs from ${tagged.version}` }
    }
    if (served.content === undefined) return { action: "published", reason: "on npm (no content digest on that copy; judged by its commit)", legacy: true }
    if (served.content === content) return { action: "published", reason: "on npm, same content" }
    return { action: "refused", reason: `content differs from the ${version} on ${served.holder ?? "npm"} (${short(served.content)} against ${short(content)}); ${raise}` }
}
