// Which files of an app answer an address: the app router's folders under `src/app/[locale]` (route groups cross, `[name]` takes a segment, `[...name]` all that are left). The layout of the locale
// segment itself is the document, not the frame of a page, and is left out. Files above that segment are named with `../`.
import fs from "node:fs"
import path from "node:path"
import { leavesAlone } from "./proxy.ts"

/** The values of an address: a `[...name]` holds several. */
export type RouteParams = Readonly<Record<string, string | readonly string[]>>

/** The nearest `not-found` of a page, in the layouts and the error files of its own folder and above. */
export interface Missing {
    readonly page: string
    readonly layouts: readonly string[]
    readonly errors: readonly string[]
    /** It stands above the providers of the app, and brings what it needs itself. */
    readonly isBare: boolean
}

export type SpecialKind = "error" | "global-error" | "loading" | "not-found"

/** A file Next draws in place of a page, in the layouts that stand over that file. Its own `errors` are the ones above it. */
export interface Special extends Missing {
    readonly kind: SpecialKind
}

export interface AppRoute {
    /** Paths from the pages' root, with `/`. Null when no page answers the address: `missing` is drawn. */
    readonly page: string | null
    readonly layouts: readonly string[]
    /** The `error` files of the page's folder and above. */
    readonly errors: readonly string[]
    /** What stands in for everything, the providers too, when no file of `errors` catches: the `error` above the locale, then `global-error`. */
    readonly outer: readonly string[]
    /** What stands in for the page when it calls `notFound()`. */
    readonly missing: Missing | null
    readonly params: RouteParams
    readonly segments: readonly string[]
    readonly pathname: string
    readonly search: string
}

/** The folder the addresses of an app start at. */
export function pagesRoot(app: string): string {
    const locale = path.join(app, "src", "app", "[locale]")
    return (fs.existsSync(locale) ? locale : path.join(app, "src", "app")).replaceAll("\\", "/")
}

const fileIn = (dir: string, name: string): string | null => ["tsx", "ts", "jsx", "js"].map((kind) => `${name}.${kind}`).find((file) => fs.existsSync(`${dir}/${file}`)) ?? null

/** A written name before `[name]`, and that before `[...name]` and `[[...name]]`. */
const rank = (name: string): number => (name.startsWith("[[") ? 3 : name.startsWith("[...") ? 2 : name.startsWith("[") ? 1 : 0)

const folders = (dir: string): string[] =>
    fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((one, other) => rank(one) - rank(other) || one.localeCompare(other))

const folderOf = (file: string): string => file.split("/").slice(0, -1).join("/")

/** The files of that name in a folder and above it, up to the pages' root, the nearest first. */
function over(root: string, folder: string, name: string): string[] {
    const found: string[] = []
    for (let at = folder; ; at = folderOf(at)) {
        const file = fileIn(at === "" ? root : `${root}/${at}`, name)
        if (file !== null) found.push(at === "" ? file : `${at}/${file}`)
        if (at === "") return found
    }
}

const hasLocale = (root: string): boolean => root.endsWith("/[locale]")

/** A file of `src/app` itself, where the pages start in `[locale]` below it. */
function aboveLocale(root: string, name: string): string[] {
    const file = hasLocale(root) ? fileIn(folderOf(root), name) : null
    return file === null ? [] : [`../${file}`]
}

/** The `not-found` of the app's root: what Next draws for an address no route answers. */
function rootMissing(root: string): Missing | null {
    const [above] = aboveLocale(root, "not-found")
    // the providers stand in the locale's layout, unless the app keeps them beside the root one
    if (above !== undefined) return { page: above, layouts: [], errors: [], isBare: fileIn(root, "providers") !== null || fileIn(folderOf(root), "providers") === null }
    const own = hasLocale(root) ? null : fileIn(root, "not-found")
    return own === null ? null : { page: own, layouts: [], errors: over(root, "", "error"), isBare: false }
}

function missingOf(root: string, page: string, layouts: readonly string[]): Missing | null {
    const [file] = over(root, folderOf(page), "not-found")
    if (file === undefined) return rootMissing(root)
    return { page: file, layouts: layouts.filter((layout) => `${folderOf(file)}/`.startsWith(`${folderOf(layout)}/`)), errors: over(root, folderOf(file), "error"), isBare: false }
}

/** Every page of the app. */
export function pagesOf(root: string, folder = ""): string[] {
    const dir = folder === "" ? root : `${root}/${folder}`
    if (!fs.existsSync(dir)) return []
    const file = fileIn(dir, "page")
    const inside = (name: string): string => (folder === "" ? name : `${folder}/${name}`)
    return [...(file === null ? [] : [inside(file)]), ...folders(dir).flatMap((name) => pagesOf(root, inside(name)))]
}

/** The files that can stand in for the page of a route, the nearest first. */
export function specialsOf(root: string, route: AppRoute): Special[] {
    const found: Special[] = []
    for (let at = route.page === null ? null : folderOf(route.page); at !== null; at = at === "" ? null : folderOf(at)) {
        const folder = at
        for (const kind of ["error", "loading", "not-found"] as const) {
            const file = fileIn(folder === "" ? root : `${root}/${folder}`, kind)
            if (file === null) continue
            const layouts = route.layouts.filter((layout) => `${folder}/`.startsWith(`${folderOf(layout)}/`))
            const errors = kind !== "error" ? over(root, folder, "error") : folder === "" ? [] : over(root, folderOf(folder), "error")
            found.push({ kind, page: folder === "" ? file : `${folder}/${file}`, layouts, errors, isBare: false })
        }
    }
    const last = rootMissing(root)
    if (last !== null && !found.some((one) => one.page === last.page)) found.push({ kind: "not-found", ...last })
    return [...found, ...route.outer.map((page): Special => ({ kind: page.includes("global-error") ? "global-error" : "error", page, layouts: [], errors: [], isBare: true }))]
}

/** The route of an address, or null when neither a page nor a root `not-found` of the app answers it. */
export function routeOf(root: string, address: string): AppRoute | null {
    const url = new URL(address, "http://gallery.invalid")
    const place = { outer: [...aboveLocale(root, "error"), ...(hasLocale(root) ? aboveLocale(root, "global-error") : over(root, "", "global-error"))], pathname: url.pathname, search: url.search }
    interface Found {
        readonly page: string
        readonly layouts: readonly string[]
        readonly params: RouteParams
        readonly segments: readonly string[]
    }
    const walk = (at: string, rest: readonly string[], found: Omit<Found, "page">): Found | null => {
        const dir = at === "" ? root : `${root}/${at}`
        const layout = at === "" ? null : fileIn(dir, "layout")
        const layouts = layout === null ? found.layouts : [...found.layouts, `${at}/${layout}`]
        const page = rest.length === 0 ? fileIn(dir, "page") : null
        if (page !== null) return { ...found, layouts, page: at === "" ? page : `${at}/${page}` }
        for (const name of folders(dir)) {
            const next = at === "" ? name : `${at}/${name}`
            const [head, ...tail] = rest
            const param = /^\[([^.\]]+)\]$/u.exec(name)?.[1]
            const all = /^(?:\[\[\.{3}([^\]]+)\]\]|\[\.{3}([^\]]+)\])$/u.exec(name)
            const every = all?.[1] ?? all?.[2]
            let hit: Found | null = null
            if (name.startsWith("(")) hit = walk(next, rest, { ...found, layouts })
            else if (head !== undefined && name === head) hit = walk(next, tail, { ...found, layouts, segments: [...found.segments, head] })
            else if (head !== undefined && param !== undefined) hit = walk(next, tail, { layouts, segments: [...found.segments, head], params: { ...found.params, [param]: head } })
            else if (every !== undefined && (head !== undefined || name.startsWith("[[")))
                hit = walk(next, [], { layouts, segments: [...found.segments, ...rest], params: head === undefined ? found.params : { ...found.params, [every]: rest } })
            if (hit !== null) return hit
        }
        return null
    }
    // an address the proxy leaves alone gets no locale, so what it names is taken for one and refused
    const isLeft = hasLocale(root) && leavesAlone(path.dirname(path.dirname(folderOf(root))), url.pathname)
    const found = isLeft ? null : walk("", url.pathname.split("/").filter(Boolean), { layouts: [], params: {}, segments: [] })
    if (found !== null) return { ...found, ...place, errors: over(root, folderOf(found.page), "error"), missing: missingOf(root, found.page, found.layouts) }
    const missing = rootMissing(root)
    return missing === null ? null : { page: null, layouts: [], errors: [], params: {}, segments: [], missing, ...place }
}
