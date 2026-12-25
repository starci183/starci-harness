import { readFileSync } from "node:fs"
import { join } from "node:path"
import { gitOutcome as gitOut, nulPaths } from "../../shared/git.js"
import { listPackages } from "../../shared/workspace.js"
import { EXACT_VERSION } from "../../shared/packages/dev-local.js"
import { LOCAL_SPEC, pinnedManifest, siblingSpecs } from "../../shared/packages/publish-pins.js"
import { oneStep, raised } from "./batch-plan.js"
import type { PackageAt, PackageBump } from "./batch-plan.js"

/**
 * Raising the pins of a landing's version steps: the one helper every step that bumps a package version while landing runs (`lane batch`'s bump,
 * command/lane/batch.ts bumpOnce), so a bump never leaves an exact pin of the package behind. In the same commit as the bump:
 * - every row of the package in contexts/package/stack/pins.yaml and in each tracked canon-pins.yaml (hfs bundles one) takes the new version, its `range` `~<new>`;
 * - every workspace manifest that pins it exactly and installs it from its folder (a local devDependency: gallery pins @starci/grammar) takes the
 *   new version, as does any exact pin a lane raised above the base; a pin a manifest installs from npm (the CLI's @starci/hfs) waits for npm (cli-follow);
 * - a published package whose manifest pin or pin data moved, and that the batch did not bump, steps once itself, and its own pins follow, to a fixpoint.
 */

/** A pin a lane raised, or one the manifest installs from its folder, both moved to the bumped version; ranges, devDependencies and local specs stay. Pure. */
export const manifestPins = (manifest: Readonly<Record<string, unknown>>, bumps: readonly PackageBump[]): Map<string, string> => {
    const dev = manifest.devDependencies
    const fromFolder = (name: string): boolean => {
        const spec = typeof dev === "object" && dev !== null ? (dev as Record<string, unknown>)[name] : undefined
        return typeof spec === "string" && LOCAL_SPEC.test(spec)
    }
    const pins = new Map<string, string>()
    for (const [name, spec] of siblingSpecs(manifest)) {
        const bump = bumps.find((each) => each.name === name)
        if (bump !== undefined && spec !== bump.to && EXACT_VERSION.test(spec) && (raised(spec, bump.from) || fromFolder(name))) pins.set(name, bump.to)
    }
    return pins
}

const ROW_KEY = /^ {2}(['"]?)([^'"\s#][^'"]*?)\1:(.*)$/u
const BLOCK_FIELD = /^( {4}(?:version|range):[ \t]*)(['"]?)(~?)([^'"\s#]+)\2(.*)$/u
const FLOW_FIELD = /((?:version|range):[ \t]*)(['"]?)(~?)([^'"\s,}#]+)\2/gu

/**
 * A pin data text (contexts/package/stack/pins.yaml in its one-line rows, a canon-pins.yaml in block rows) with the `version` of each bumped package set to its
 * new version and its `range` to `~<new>`, whatever the row held; quoting, comments and every other line kept. Pure.
 */
export const pinDataRaised = (text: string, bumps: readonly PackageBump[]): string => {
    let bump: PackageBump | undefined
    const moved = (value: string, current: PackageBump | undefined): string => (current !== undefined && EXACT_VERSION.test(value) ? current.to : value)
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

/** A workspace manifest as the raise reads it: its folder (relative, "" for the root) and its parsed content. */
export interface PinManifest {
    readonly dir: string
    readonly manifest: Readonly<Record<string, unknown>>
}

/** A pin data file as the raise reads it: its path (relative) and its text. */
export interface PinDataFile {
    readonly path: string
    readonly text: string
}

/**
 * The bumps closed over the pins: `bumps` plus one step for each published package (present at the base, not private) that the batch did not bump but
 * whose manifest pin (`manifestPins`) or pin data under its folder (`pinDataRaised`) the bumps move, repeated until nothing more moves. A step it adds
 * carries `raisedPins`, the pins that caused it. Pure.
 */
export const closeBumps = (bumps: readonly PackageBump[], base: readonly PackageAt[], merged: readonly PackageAt[], manifests: readonly PinManifest[], pinData: readonly PinDataFile[]): PackageBump[] => {
    const before = new Map(base.map((pkg) => [pkg.dir, pkg]))
    const closed = [...bumps]
    const owner = (path: string): PackageAt | undefined => merged.find((pkg) => path.startsWith(`${pkg.dir}/`))
    for (;;) {
        const added = new Map<string, PackageBump>()
        const step = (pkg: PackageAt | undefined, pins: readonly string[]): void => {
            if (pkg === undefined || pkg.private || closed.some((bump) => bump.dir === pkg.dir)) return
            const was = before.get(pkg.dir)
            if (was?.name !== pkg.name) return
            const known = added.get(pkg.dir)
            added.set(pkg.dir, { dir: pkg.dir, name: pkg.name, from: was.version, to: oneStep(was.version), merged: pkg.version, raisedPins: [...(known?.raisedPins ?? []), ...pins] })
        }
        for (const { dir, manifest } of manifests) {
            const pins = manifestPins(manifest, closed)
            if (pins.size > 0) step(merged.find((pkg) => pkg.dir === dir), [...pins].map(([name, version]) => `${name} ${version}`))
        }
        for (const file of pinData) {
            const moved = closed.filter((bump) => pinDataRaised(file.text, [bump]) !== file.text)
            if (moved.length > 0) step(owner(file.path), moved.map((bump) => `${bump.name} ${bump.to} (${file.path.split("/").at(-1) ?? ""})`))
        }
        if (added.size === 0) return closed.toSorted((left, right) => left.dir.localeCompare(right.dir))
        closed.push(...added.values())
    }
}

/** One file the raise rewrites: its path (relative), its text before and after. */
export interface PinWrite {
    readonly path: string
    readonly before: string
    readonly next: string
}

/** Whether a tracked path is pin data the raise keeps equal to the versions: the stack pins, or any canon-pins.yaml outside node_modules. Pure. */
export const isPinFile = (path: string): boolean => path === "contexts/package/stack/pins.yaml" || (path.endsWith("/canon-pins.yaml") && !path.split("/").includes("node_modules"))

/**
 * Raises the pins of `bumps` in the tree at `worktree` (its HEAD is `merged`, the land branch `base`): closes the bumps (`closeBumps`), then returns the
 * closed bumps and every write: each workspace manifest with its own new version and its pins moved (`pinnedManifest`, exact pins only), each pin data
 * file raised. Writes nothing itself; the caller writes and commits them with the bump.
 */
export const raisePins = async (worktree: string, bumps: readonly PackageBump[], base: readonly PackageAt[], merged: readonly PackageAt[]): Promise<{ readonly bumps: PackageBump[]; readonly writes: PinWrite[] }> => {
    const manifests = listPackages(worktree).map((pkg) => {
        const path = pkg.relativeDir === "" ? "package.json" : `${pkg.relativeDir}/package.json`
        const text = readFileSync(join(worktree, path), "utf8")
        return { dir: pkg.relativeDir, path, text, manifest: JSON.parse(text) as Record<string, unknown> }
    })
    const pinData = nulPaths((await gitOut(worktree, ["ls-files", "-z"])).out).filter(isPinFile).map((path) => ({ path, text: readFileSync(join(worktree, path), "utf8") }))
    const closed = closeBumps(bumps, base, merged, manifests, pinData)
    const writes: PinWrite[] = []
    for (const { dir, path, text, manifest } of manifests) {
        const own = closed.find((bump) => bump.dir === dir)
        const pins = manifestPins(manifest, closed)
        if (own === undefined && pins.size === 0) continue
        writes.push({ path, before: text, next: pinnedManifest(text, own?.to, pins, false) })
    }
    for (const { path, text } of pinData) writes.push({ path, before: text, next: pinDataRaised(text, closed) })
    return { bumps: closed, writes: writes.filter((write) => write.next !== write.before) }
}
