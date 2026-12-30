// Which files of an app answer an address: the app router's folders under `src/app/[locale]` (route groups cross, `[name]` takes a segment). The layout of the locale
// segment itself is the document, not the frame of a page, and is left out.
import fs from "node:fs"
import path from "node:path"

export interface AppRoute {
    /** Paths from the pages' root, with `/`. */
    readonly page: string
    readonly layouts: readonly string[]
    readonly params: Readonly<Record<string, string>>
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

const folders = (dir: string): string[] =>
    fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((one, other) => Number(one.startsWith("[")) - Number(other.startsWith("[")) || one.localeCompare(other))

/** The route of an address, or null when no page of the app answers it. */
export function routeOf(root: string, address: string): AppRoute | null {
    const url = new URL(address, "http://gallery.invalid")
    interface Found {
        readonly page: string
        readonly layouts: readonly string[]
        readonly params: Readonly<Record<string, string>>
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
            let hit: Found | null = null
            if (name.startsWith("(")) hit = walk(next, rest, { ...found, layouts })
            else if (head !== undefined && name === head) hit = walk(next, tail, { ...found, layouts, segments: [...found.segments, head] })
            else if (head !== undefined && param !== undefined) hit = walk(next, tail, { layouts, segments: [...found.segments, head], params: { ...found.params, [param]: head } })
            if (hit !== null) return hit
        }
        return null
    }
    const found = walk("", url.pathname.split("/").filter(Boolean), { layouts: [], params: {}, segments: [] })
    return found === null ? null : { ...found, pathname: url.pathname, search: url.search }
}
