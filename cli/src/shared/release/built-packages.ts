import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { sourcesFrom } from "./judging-code.js"
import type { TreeView } from "./tree-view.js"

/**
 * What `starci check esm-dist` loads (command/check/esm-dist.ts) and what its record therefore stands on (check-cache.ts): one list of packages and one list of the files of
 * each, for the check that copies them and for the key that names them, so that neither knows a file the other does not.
 */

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
const PINS = "contexts/package/stack/pins.yaml"
const CHECK = "cli/src/command/check/esm-dist.ts"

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

/** The packages installed with those of `folders`: every sibling one of them names in any of its dependencies, and theirs. */
const withSiblings = (folders: readonly string[], manifests: ReadonlyMap<string, DistManifest>): string[] => {
    const byName = new Map([...manifests].map(([folder, { name }]) => [name, folder]))
    const found = new Set<string>()
    const open = [...folders]
    for (let folder = open.pop(); folder !== undefined; folder = open.pop()) {
        const manifest = manifests.get(folder)
        if (manifest === undefined || found.has(folder)) continue
        found.add(folder)
        const { dependencies, devDependencies, peerDependencies, optionalDependencies } = manifest
        open.push(...Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies, ...optionalDependencies }).flatMap((name) => byName.get(name) ?? []))
    }
    return [...found]
}

/** What a package gives the check: its manifest, what the lockfile installs beside it, and each shipped file or folder, of the commit and of its build. */
const readsOf = (folder: string, manifest: DistManifest, tree: TreeView): string[] => {
    const dir = `packages/${folder}`
    const shipped = shippedOf(manifest)
    if (shipped === undefined) return [`w ${dir}`, ...(tree.nodeBuilds(dir) ? [`Ot ${dir}`] : [])]
    const builds = tree.nodeBuilds(dir)
    const files = shipped.filter((entry) => entry !== "package.json").flatMap((entry) => {
        const path = `${dir}/${entry}`
        if (tree.ids.has(path)) return [`f ${path}`]
        return [`${tree.dirs.has(path) ? "t" : "e"} ${path}`, ...(builds ? [`Ot ${path}`] : [])]
    })
    return [`j ${dir}/package.json`, `x ${dir} *`, ...files]
}

/**
 * The inputs of a green `check esm-dist` (their kinds: step-reads.ts). Nothing watches the check: its jest runs over a copy outside the repository. They are named here
 * from what it copies: the code of the check, and what the preset, each package it loads and each sibling installed with them ship. The pins are not among them: they decide the list of the
 * packages, and a record of another list has other inputs.
 */
export const loadReads = (root: string, tree: TreeView): readonly string[] => {
    const manifests = manifestsOf(root)
    const packages = withSiblings([...loadedPackages(root, manifests), PRESET], manifests)
    const inputs = [...sourcesFrom(root, tree, CHECK).map((path) => `f ${path}`), ...packages.flatMap((folder) => readsOf(folder, manifests.get(folder) ?? { name: "" }, tree))]
    // The packages it loads stand among them by name: one that is only a sibling of another, or was, is another list.
    const loaded = loadedPackages(root, manifests).map((folder) => `e packages/${folder}`)
    return [...new Set([...inputs, ...loaded])].toSorted((left, right) => (left < right ? -1 : 1))
}
