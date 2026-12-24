import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

/**
 * Contract check (contexts/ui/use/page-header/chrome-use.yaml): renders `Page chrome="document"` in every header variant (none, the trail alone, a band, a band
 * with tabs) from the built package, reads the stylesheet's `display: contents` rules for the document page, and fails when any element that
 * has a role, a landmark tag or an aria name would be `display: contents`: some WebKit drops such an element from the accessibility tree. Only a
 * plain wrapper with no semantics may be `contents`; anything else is a neutral block.
 * Run after `npm run build`.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const { Page } = (await import(pathToFileURL(resolve(root, "dist", "core", "frame", "Page", "index.js")).href)) as { Page: (props: Record<string, unknown>) => unknown }
const css = readFileSync(resolve(root, "src", "common", "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

type Tag = { readonly name: string; readonly attrs: ReadonlyMap<string, string> }
const tagsOf = (html: string): Tag[] =>
    [...html.matchAll(/<([a-z][a-z0-9]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*\/?>/gi)].map((match) => ({
        name: (match[1] ?? "").toLowerCase(),
        attrs: new Map([...(match[2] ?? "").matchAll(/\s+([^\s=>/]+)(?:="([^"]*)")?/g)].map((attr) => [attr[1] ?? "", attr[2] ?? ""] as const)),
    }))

/** The selectors of every rule that sets `display: contents`, as written (comma lists split). */
const contentsSelectors = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((rule) => /(?:^|;|\s)display\s*:\s*contents\s*(?:;|$)/.test(rule[2] ?? ""))
    .flatMap((rule) => (rule[1] ?? "").split(",").map((selector) => selector.trim()))
    .filter((selector) => selector.includes('data-grammar-page-chrome="document"'))

/** Whether a tag matches one compound: classes, `[a]`, `[a="b"]`, `:not([a])`, `:not([a="b"])`. */
const matchesCompound = (tag: Tag, compound: string): boolean => {
    const classes = [...compound.matchAll(/\.([\w-]+)/g)].map((match) => match[1] ?? "")
    const have = (tag.attrs.get("class") ?? "").split(/\s+/)
    if (!classes.every((name) => have.includes(name))) return false
    const test = (inner: string): boolean => {
        const [, name = "", value] = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(inner) ?? []
        return value === undefined ? tag.attrs.has(name) : tag.attrs.get(name) === value
    }
    const negated = [...compound.matchAll(/:not\((\[[^\]]*\])\)/g)].map((match) => match[1] ?? "")
    const positive = [...compound.replace(/:not\(\[[^\]]*\]\)/g, "").matchAll(/(\[[^\]]*\])/g)].map((match) => match[1] ?? "")
    return positive.every(test) && negated.every((inner) => !test(inner))
}

/** Whether a tag matches a selector of one compound, or of `page > child` (the page wrapper is the parent). */
const matches = (tag: Tag, page: Tag, selector: string): boolean => {
    const compounds = selector.split(/\s*>\s*/).filter((part) => part.length > 0)
    const last = compounds[compounds.length - 1] ?? ""
    if (!matchesCompound(tag, last)) return false
    return compounds.length < 2 || (tag !== page && matchesCompound(page, compounds[compounds.length - 2] ?? ""))
}

const LANDMARKS = new Set(["main", "article", "section", "nav", "aside", "header", "footer", "form"])
const hasSemantics = (tag: Tag): boolean =>
    LANDMARKS.has(tag.name) || tag.attrs.has("role") || tag.attrs.has("aria-label") || tag.attrs.has("aria-labelledby")

const crumbs = { label: "Breadcrumb", items: [{ id: "site", label: "Site", href: "/" }, { id: "page", label: "Page" }] }
const views = { label: "Views", items: [{ id: "a", label: "A", href: "/a" }, { id: "b", label: "B", href: "/b" }], selectedKey: "a" }
const variants: Record<string, Record<string, unknown>> = {
    none: {},
    trail: { header: { breadcrumbs: crumbs } },
    band: { header: { title: "Pricing" } },
    tabs: { header: { title: "Pricing", tabs: views } },
}

const problems: string[] = []
if (contentsSelectors.length === 0) problems.push("no `display: contents` rule for chrome=\"document\" found in styles.css")
let contentsCount = 0
for (const [name, props] of Object.entries(variants)) {
    const html = renderToStaticMarkup(createElement(Page as never, { chrome: "document", ...props } as never, createElement("p", null, "body")))
    const tags = tagsOf(html)
    if (!tags.some((tag) => tag.attrs.get("data-grammar-page-chrome") === "document")) problems.push(`${name}: the document page did not render`)
    const page = tags.find((tag) => tag.attrs.get("data-component") === "Page")
    if (page === undefined) continue
    for (const tag of tags) {
        const contents = contentsSelectors.some((selector) => matches(tag, page, selector))
        if (contents) contentsCount += 1
        if (contents && hasSemantics(tag)) problems.push(`${name}: <${tag.name} ${[...tag.attrs].map(([key, value]) => `${key}="${value}"`).join(" ")}> has a role, a landmark tag or an aria name and would be display: contents`)
    }
}
if (contentsCount === 0) problems.push("no element of the header-less document page is display: contents: the rule or the check is dead")
if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
}
console.log(`page document: ${Object.keys(variants).length} header variants rendered, ${contentsCount} plain wrapper(s) are display: contents, none with a role, landmark tag or aria name`)
