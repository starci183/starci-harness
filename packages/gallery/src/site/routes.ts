// Which files of an app answer an address: the app router's folders under `src/app/[locale]` (route groups cross, `[name]` takes a segment, `[...name]` all that are left). The layout of the locale
// segment itself is the document, not the frame of a page, and is left out.
import fs from "node:fs"
import path from "node:path"

/** The values of an address: a `[...name]` holds several. */
export type RouteParams = Readonly<Record<string, string | readonly string[]>>

/** The nearest `not-found` of a page, in the layouts of its own folder and above. */
export interface Missing {
    readonly page: string
    readonly layouts: readonly string[]
}

export interface AppRoute {
    /** Paths from the pages' root, with `/`. */
    readonly page: string
    readonly layouts: readonly string[]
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

function missingOf(root: string, page: string, layouts: readonly string[]): Missing | null {
    for (let at = folderOf(page); ; at = folderOf(at)) {
        const file = fileIn(at === "" ? root : `${root}/${at}`, "not-found")
        if (file !== null) return { page: at === "" ? file : `${at}/${file}`, layouts: layouts.filter((layout) => `${at}/`.startsWith(`${folderOf(layout)}/`)) }
        if (at === "") return null
    }
}

/** The route of an address, or null when no page of the app answers it. */
export function routeOf(root: string, address: string): AppRoute | null {
    const url = new URL(address, "http://gallery.invalid")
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
    const found = walk("", url.pathname.split("/").filter(Boolean), { layouts: [], params: {}, segments: [] })
    return found === null ? null : { ...found, missing: missingOf(root, found.page, found.layouts), pathname: url.pathname, search: url.search }
}
