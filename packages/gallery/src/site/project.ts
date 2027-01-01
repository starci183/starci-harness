// What the package finds by itself in the app's tree: the apps under `fe/apps`, the workspace packages (their `src`), the tsconfig paths, the stylesheet, the words, the
// providers, the API contract and the public values the code reads.
import fs from "node:fs"
import path from "node:path"
import type { GalleryConfig } from "../config.ts"
import { isRecord } from "../records.ts"

const slash = (file: string): string => file.replaceAll("\\", "/")
const readJson = (file: string): unknown => (fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as unknown) : null)
const firstOf = (candidates: readonly string[]): string | null => candidates.find((file) => fs.existsSync(file)) ?? null

export interface Project {
    /** The repository. */
    readonly root: string
    readonly fe: string
    /** `fe/gallery`. */
    readonly gallery: string
    readonly apps: readonly string[]
}

/** The project a gallery folder (`fe/gallery`) belongs to. */
export function projectOf(gallery: string): Project {
    const fe = slash(path.dirname(path.resolve(gallery)))
    const appsDir = `${fe}/apps`
    const apps = fs.existsSync(appsDir)
        ? fs
              .readdirSync(appsDir)
              .filter((name) => fs.existsSync(`${appsDir}/${name}/src/app`))
              .sort()
        : []
    if (apps.length === 0) throw new Error(`no app under ${appsDir}: run starci test gallery in an app with a front end`)
    return { root: slash(path.dirname(fe)), fe, gallery: slash(path.resolve(gallery)), apps }
}

/** The app a shared package is drawn in: `web` when there is one. */
export const fallbackApp = (project: Project): string => (project.apps.includes("web") ? "web" : (project.apps[0] ?? ""))

const SOURCE = /\.[cm]?[jt]sx?$/u

/** The text of every source file under the folders. */
export function sourcesOf(folders: readonly string[]): string[] {
    const found: string[] = []
    const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
            const next = `${dir}/${entry.name}`
            if (entry.isDirectory()) walk(next)
            else if (SOURCE.test(entry.name)) found.push(fs.readFileSync(next, "utf8"))
        }
    }
    for (const folder of folders) if (fs.existsSync(folder)) walk(folder)
    return found
}

/** The folders an app's code lies in: its own `src` and that of every package of `fe/packages`. */
export function sourceFolders(project: Project, app: string): string[] {
    const packages = `${project.fe}/packages`
    return [`${project.fe}/apps/${app}/src`, ...(fs.existsSync(packages) ? fs.readdirSync(packages).map((name) => `${packages}/${name}/src`) : [])]
}

/** The schema the answers of the samples are completed against. */
export function contractOf(project: Project): string | null {
    const dir = `${project.root}/be/contracts`
    if (!fs.existsSync(dir)) return null
    const all = fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).map(slash).filter((file) => /\.(?:graphql|gql)$/u.test(file)).sort()
    const chosen = all.find((file) => file === "api/schema.graphql") ?? all[0]
    return chosen === undefined ? null : `${dir}/${chosen}`
}

export interface Alias {
    readonly find: RegExp
    readonly replacement: string
}

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")

const aliasOf = (key: string, target: string): Alias => {
    const [before = "", after] = key.split("*")
    return { find: new RegExp(after === undefined ? `^${escaped(key)}$` : `^${escaped(before)}(.*)${escaped(after)}$`, "u"), replacement: target.replace("*", "$1") }
}

/** The `paths` of an app's tsconfig, the longest and the exact first. */
function pathAliases(app: string): Alias[] {
    const config = readJson(`${app}/tsconfig.json`)
    const options = isRecord(config) && isRecord(config.compilerOptions) ? config.compilerOptions : {}
    return Object.entries(isRecord(options.paths) ? options.paths : {})
        .sort(([one], [other]) => Number(one.includes("*")) - Number(other.includes("*")) || other.length - one.length)
        .flatMap(([key, targets]) => {
            const target: unknown = Array.isArray(targets) ? targets[0] : undefined
            return typeof target === "string" ? [aliasOf(key, slash(path.resolve(app, target)))] : []
        })
}

/** The source a published target of a workspace package is built from: `./dist/a.js` reads `./src/a.ts`. */
function sourceOfTarget(dir: string, target: unknown): string | null {
    const file = typeof target === "string" ? target : isRecord(target) ? (target.default ?? target.import) : undefined
    if (typeof file !== "string" || !file.startsWith("./dist/")) return null
    const bare = `${dir}/src/${file.slice("./dist/".length)}`
    if (bare.endsWith(".css")) return fs.existsSync(bare) ? bare : null
    const stem = bare.replace(/\.[cm]?js$/u, "")
    return firstOf([`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`])
}

/** One alias for each export of each workspace package that has its source beside it, so no package needs to be built first. */
export function workspaceAliases(root: string): Alias[] {
    const manifest = readJson(`${root}/package.json`)
    const globs = isRecord(manifest) && Array.isArray(manifest.workspaces) ? (manifest.workspaces as unknown[]).filter((one): one is string => typeof one === "string") : []
    const dirs = globs.flatMap((glob) => {
        if (!glob.endsWith("/*")) return [`${root}/${glob}`]
        const parent = `${root}/${glob.slice(0, -2)}`
        return fs.existsSync(parent) ? fs.readdirSync(parent).map((name) => `${parent}/${name}`) : []
    })
    return dirs.flatMap((dir) => {
        const own = readJson(`${dir}/package.json`)
        if (!isRecord(own) || typeof own.name !== "string" || !isRecord(own.exports)) return []
        const name = own.name
        return Object.entries(own.exports).flatMap(([key, target]) => {
            const source = sourceOfTarget(dir, target)
            return source === null ? [] : [{ find: new RegExp(`^${escaped(key === "." ? name : `${name}${key.slice(1)}`)}$`, "u"), replacement: source }]
        })
    })
}

export const aliasesOf = (project: Project, app: string): Alias[] => [...pathAliases(`${project.fe}/apps/${app}`), ...workspaceAliases(project.root)]

/** Whether a file of an app takes something from the folder of a record, which is named from `fe`: what it draws stands there. */
export function rendererOf(project: Project, app: string): (file: string, folder: string) => boolean {
    const aliases = aliasesOf(project, app)
    const known = new Map<string, readonly string[]>()
    const taken = (file: string): readonly string[] => {
        const names = [...fs.readFileSync(file, "utf8").matchAll(/\b(?:from|import)\s+["']([^"']+)["']/gu)].map((found) => found[1] ?? "")
        return names.flatMap((name) => {
            if (name.startsWith(".")) return [slash(path.resolve(path.dirname(file), name))]
            const alias = aliases.find((one) => one.find.test(name))
            return alias === undefined ? [] : [name.replace(alias.find, alias.replacement)]
        })
    }
    return (file, folder) => {
        let all = known.get(file)
        if (all === undefined) known.set(file, (all = taken(file)))
        return all.some((one) => one === `${project.fe}/${folder}` || one.startsWith(`${project.fe}/${folder}/`))
    }
}

/** What `process.env` reads of in a frame: every public value answers nothing unless the config sets it, and no `.env` is read. */
export function definesOf(sources: readonly string[], config: GalleryConfig): Record<string, string> {
    const names = new Set(sources.join("\n").match(/NEXT_PUBLIC_[A-Z0-9_]+/gu) ?? [])
    const value = (name: string): string => JSON.stringify(config.env?.[name] ?? (name === "NEXT_PUBLIC_STATICS_URL" ? "/statics" : "http://api.invalid"))
    return {
        ...Object.fromEntries([...names, ...Object.keys(config.env ?? {})].map((name) => [`process.env.${name}`, value(name)])),
        "process.env.NODE_ENV": '"production"',
        "process.env": "{}",
    }
}

/** A module the config names: from `fe/gallery/` when it starts with `./`, else from the app. */
const named = (project: Project, app: string, file: string): string => slash(path.resolve(file.startsWith("./") ? project.gallery : `${project.fe}/apps/${app}`, file))

export interface AppFiles {
    readonly dir: string
    readonly css: string | null
    /** The other stylesheets the root layout imports, in its order: a frame does not run that layout. */
    readonly sheets: readonly string[]
    /** The messages of the gallery's language. */
    readonly words: string
    /** The provider stack, null when the app has none. */
    readonly providers: string | null
}

/** The plain stylesheets the root layouts import beside `globals.css`. */
function sheetsOf(dir: string): string[] {
    const layouts = [`${dir}/src/app/layout.tsx`, `${dir}/src/app/[locale]/layout.tsx`].filter((file) => fs.existsSync(file))
    const named = layouts.flatMap((file) => [...fs.readFileSync(file, "utf8").matchAll(/^import "(\.[^"]+\.css)"/gmu)].map((found) => slash(path.resolve(path.dirname(file), found[1] ?? ""))))
    return [...new Set(named)].filter((file) => !file.endsWith("/globals.css") && fs.existsSync(file))
}

export function appFiles(project: Project, app: string, config: GalleryConfig): AppFiles {
    const dir = `${project.fe}/apps/${app}`
    const own = config.apps?.[app]
    const words = own?.words === undefined ? `${dir}/src/modules/i18n/messages/${config.locale}.json` : named(project, app, own.words)
    if (!fs.existsSync(words)) throw new Error(`no words for ${app}: ${words} (set apps.${app}.words in gallery.config.ts)`)
    const providers = own?.providers === undefined ? firstOf([`${dir}/src/app/[locale]/providers.tsx`, `${dir}/src/app/providers.tsx`]) : named(project, app, own.providers)
    return { dir, css: firstOf([`${dir}/src/app/globals.css`, `${dir}/src/app/[locale]/globals.css`]), sheets: sheetsOf(dir), words, providers }
}
