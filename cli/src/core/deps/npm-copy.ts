import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { captureNpm } from "../../shared/exec.js"
import { NPMJS_FLAGS } from "../../shared/local-refs.js"
import { CONTENT_FIELD, SOURCE_FIELD } from "./pack-stamped.js"

/** What npm serves of one version: the integrity of its tarball and, when it was packed by this harness, the source digest its manifest carries. */
export interface NpmCopy {
    readonly integrity: string | undefined
    readonly source: string | undefined
    /** The content digest it carries (pack-stamped.ts CONTENT_FIELD); undefined for a copy published before packages carried one. */
    readonly content?: string | undefined
    /** Who holds this copy, when it is not npm: the lane gate judges a lane against the version the land branch holds, too (core/lane/version-gate.ts). */
    readonly holder?: string
}

/** The package the reachability question reads: a published one with a small record. */
const PROBE = "@starci/tsconfig"

/**
 * Resolves when the public registry answers now, else DEPS_REGISTRY_UNREACHABLE within seconds. It asks with an empty npm cache of its own: with the shared one,
 * `npm view` answers from the cache after a minute of retries, and that copy may be older than the last publication.
 */
export const assertRegistryAnswers = async (cwd: string): Promise<void> => {
    const cache = mkdtempSync(join(tmpdir(), "starci-npm-probe-"))
    const run = await captureNpm(["view", PROBE, "version", `--cache=${cache}`, "--fetch-retries=1", "--fetch-retry-mintimeout=1000", ...NPMJS_FLAGS], cwd).finally(() => {
        rmSync(cache, { recursive: true, force: true })
    })
    if (run.exitCode === 0) return
    const why = run.stderr.split("\n").find((line) => /failed, reason|E[A-Z]{4,}/u.test(line)) ?? run.stderr.trim().split("\n")[0] ?? ""
    throw new Refusal("DEPS_REGISTRY_UNREACHABLE", `npm view ${PROBE} with an empty cache failed: ${why.trim()}`)
}

const copySchema = z.union([z.string(), z.looseObject({ "dist.integrity": z.string().optional(), [SOURCE_FIELD]: z.string().optional(), [CONTENT_FIELD]: z.string().optional() })])

/**
 * The copy npm serves of `name@version`, asked of the public registry whatever the caller's npm configuration says; undefined when
 * npm does not serve that version. DEPS_REGISTRY_UNREACHABLE when npm cannot say, since an unknown is never a no.
 */
export const npmCopy = async (cwd: string, name: string, version: string): Promise<NpmCopy | undefined> => {
    const run = await captureNpm(["view", `${name}@${version}`, "dist.integrity", SOURCE_FIELD, CONTENT_FIELD, "--json", ...NPMJS_FLAGS], cwd)
    if (run.exitCode !== 0) {
        if (/E404|ETARGET|No match found/.test(`${run.stdout}\n${run.stderr}`)) return undefined
        throw new Refusal("DEPS_REGISTRY_UNREACHABLE", `npm view ${name}@${version} failed, so what npm serves of it is unknown: ${run.stderr.trim().split("\n").slice(-3).join(" ")}`)
    }
    let raw: unknown
    try {
        raw = JSON.parse(run.stdout)
    } catch {
        raw = undefined
    }
    const parsed = copySchema.safeParse(raw)
    if (!parsed.success) return undefined
    if (typeof parsed.data === "string") return { integrity: parsed.data, source: undefined }
    return { integrity: parsed.data["dist.integrity"], source: parsed.data[SOURCE_FIELD], content: parsed.data[CONTENT_FIELD] }
}

const latestSchema = z.looseObject({ version: z.string(), "dist.integrity": z.string().optional(), [SOURCE_FIELD]: z.string().optional(), [CONTENT_FIELD]: z.string().optional() })

/** The version a dist-tag names on npm, with the copy npm serves of it. */
export interface TaggedCopy {
    readonly version: string
    readonly copy: NpmCopy
}

/**
 * The newest published version of a package under a dist-tag (`latest`, `alpha`), asked of the public registry; undefined when the tag does not exist (a package never published
 * under it). DEPS_REGISTRY_UNREACHABLE when npm cannot say. The publish judgement compares a version not yet on npm with it.
 */
export const npmTagged = async (cwd: string, name: string, tag: string): Promise<TaggedCopy | undefined> => {
    const run = await captureNpm(["view", `${name}@${tag}`, "version", "dist.integrity", SOURCE_FIELD, CONTENT_FIELD, "--json", ...NPMJS_FLAGS], cwd)
    if (run.exitCode !== 0) {
        if (/E404|ETARGET|No match found/.test(`${run.stdout}\n${run.stderr}`)) return undefined
        throw new Refusal("DEPS_REGISTRY_UNREACHABLE", `npm view ${name}@${tag} failed, so what npm serves under it is unknown: ${run.stderr.trim().split("\n").slice(-3).join(" ")}`)
    }
    let raw: unknown
    try {
        raw = JSON.parse(run.stdout)
    } catch {
        raw = undefined
    }
    const parsed = latestSchema.safeParse(raw)
    if (!parsed.success) return undefined
    return { version: parsed.data.version, copy: { integrity: parsed.data["dist.integrity"], source: parsed.data[SOURCE_FIELD], content: parsed.data[CONTENT_FIELD] } }
}
