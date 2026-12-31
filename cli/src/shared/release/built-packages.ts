import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** What `starci check esm-dist` loads (command/check/esm-dist.ts): the packages, and the files of each. */

/** The package.json fields the check reads. */
export interface DistManifest {
    readonly name: string
    readonly private?: boolean
    readonly type?: string
    readonly main?: string
    readonly exports?: Record<string, unknown>
    readonly files?: readonly string[]
    readonly dependencies?: Readonly<Record<string, string>>
    readonly devDependencies?: Readonly<Record<string, string>>
    readonly peerDependencies?: Readonly<Record<string, string>>
    readonly optionalDependencies?: Readonly<Record<string, string>>
}

const PRESET = "jest-preset"
const PINS = "cli/data/pins.yaml"

/** The packages a back end's unit suite never imports: lint, style and config tooling. */
const TOOLING = /^(eslint|stylelint|prettier|tsconfig|hfs$)/

/** Whether the check loads this package: a published ESM `@starci` package that a back end imports (not a front-end package of the pins, not tooling, not the preset itself). */
export const isBackEndEsmPackage = (folder: string, manifest: DistManifest, frontEnd: ReadonlySet<string>): boolean =>
    manifest.private !== true && manifest.type === "module" && manifest.name.startsWith("@starci/") && manifest.name !== `@starci/${PRESET}` && !frontEnd.has(folder) && !TOOLING.test(folder)

/** The folders of the pins marked front-end (`side: fe`), which a back end does not import. */
export const frontEndPackages = (pins: string): Set<string> => new Set([...pins.matchAll(/^\s*'@starci\/([a-z0-9-]+)':\s*\{[^}]*side: fe/gm)].flatMap((match) => match[1] ?? []))

export const readManifest = (folder: string): DistManifest => JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as DistManifest

/** The manifest of every package of the repository, by its folder below `packages/`. */
const manifestsOf = (root: string): Map<string, DistManifest> =>
    new Map(readdirSync(join(root, "packages")).filter((folder) => existsSync(join(root, "packages", folder, "package.json"))).map((folder) => [folder, readManifest(join(root, "packages", folder))]))

/** The folders below `packages/` the check loads. */
export const loadedPackages = (root: string, manifests: ReadonlyMap<string, DistManifest> = manifestsOf(root)): string[] => {
    const pins = join(root, PINS)
    const frontEnd = frontEndPackages(existsSync(pins) ? readFileSync(pins, "utf8") : "")
    return [...manifests].filter(([folder, manifest]) => isBackEndEsmPackage(folder, manifest, frontEnd)).map(([folder]) => folder)
}

/** What npm ships of every package and no module can load. */
const PROSE = new Set(["LICENSE", "README.md", "CHANGELOG.md"])

/** The files and folders of a package a module of it can load once it is installed: what its `files` ship but the prose. Undefined when `files` does not name them one by one. Pure. */
export const shippedOf = (manifest: DistManifest): readonly string[] | undefined => {
    const plain = (entry: string): string => entry.replace(/^\.?\//u, "").replace(/\/$/u, "")
    const entries = manifest.files?.filter((entry) => !entry.startsWith("!")).map(plain)
    if (entries === undefined || entries.some((entry) => entry === "" || /[*?[\]{}]/u.test(entry))) return undefined
    // npm ships the main file whether `files` names it or not.
    const main = plain(manifest.main ?? "index.js")
    const named = entries.some((entry) => main === entry || main.startsWith(`${entry}/`)) ? [] : [main]
    return ["package.json", ...entries.filter((entry) => !PROSE.has(entry) && entry !== "package.json"), ...named]
}
