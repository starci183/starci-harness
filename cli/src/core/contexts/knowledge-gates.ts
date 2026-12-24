import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { parse } from "yaml"
import { parseHeading, slug } from "./anchors-parse.js"
import { pickFaults } from "../../command/contexts/pick-files.js"

/** One finding of a knowledge gate: what is wrong, where. */
export interface KnowledgeFinding {
    readonly kind: "rule-no-doc" | "ui-names-family" | "family-look-headings" | "pick-file" | "dna-id-unknown"
    readonly subject: string
    readonly detail: string
}

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")
const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const text = (value: unknown): string => (typeof value === "string" ? value : "")

const walk = (dir: string, accept: (name: string) => boolean, skip: (path: string) => boolean = () => false, into: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (skip(path)) continue
        if (entry.isDirectory()) walk(path, accept, skip, into)
        else if (accept(entry.name)) into.push(path)
    }
    return into
}

/** Whether a page is generated: an index of choices or a section index. The anatomy slices name rules where their slots lie, so they count. */
const isGenerated = (name: string): boolean => name === "pick.md" || name.endsWith("-sections.md")

/** The knowledge that states what is true now: every page but the generated ones. */
const livingKnowledge = (knowledge: string): string[] => walk(knowledge, (name) => /\.(?:md|yaml)$/.test(name) && !isGenerated(name))

/**
 * R-doc: every rule of hfs/rules.yaml has a doc, a page of the living knowledge that names it by id. A rule nobody explains is a
 * rule an agent cannot look up (contexts/README.md "Looking a rule up"). hfs/rules.yaml and the generated pages do not count.
 */
export const judgeRuleDocs = (knowledge: string): KnowledgeFinding[] => {
    const catalog = object(parse(read(join(knowledge, "hfs", "rules.yaml"))))
    const ids = list(catalog.rules).map((rule) => text(object(rule).id)).filter((id) => id !== "")
    const pages = livingKnowledge(knowledge).filter((path) => path.endsWith(".md")).map(read)
    const named = new Set<string>()
    for (const page of pages) for (const match of page.matchAll(/\bR\d{2,3}\b/g)) named.add(match[0])
    return ids.filter((id) => !named.has(id)).map((id) => ({ kind: "rule-no-doc" as const, subject: id, detail: `${id} is in hfs/rules.yaml and no page of the living knowledge names it: add it where its law is taught (contexts/code/<side>/*.md or contexts/ui/...)` }))
}

/** A Markdown page: its path from the knowledge folder and its text. */
interface Page {
    readonly path: string
    readonly body: string
}

const LINK = /\[([^\]]*)\]\(([^()\s]+)\)/g
const FENCE = /^ *(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\1/gm
const CODE_SPAN = /`[^`\n]+`/g
/** A raw paint word; "white space" is mere emptiness. */
const PAINT = /\b(?:whites?(?![\s-]+space)|gr[ae]ys?|pinks?|violets?)\b/gi

/** The families of contexts/grammars/contract.yaml. */
const familiesOf = (knowledge: string): string[] => {
    const file = join(knowledge, "grammars", "contract.yaml")
    return existsSync(file) ? list(object(parse(read(file))).grammars).map(text).filter((id) => id !== "") : []
}

const uiPages = (knowledge: string, folder: string): Page[] => {
    const dir = join(knowledge, folder)
    if (!existsSync(dir)) return []
    return walk(dir, (name) => name.endsWith(".md") && !isGenerated(name))
        .map((file) => ({ path: relative(knowledge, file).replaceAll("\\", "/"), body: read(file) }))
        .sort((left, right) => left.path.localeCompare(right.path))
}

/** Blanks a stretch of text, its line breaks kept so every later match still knows its line. */
const blank = (stretch: string): string => stretch.replace(/[^\n]/g, " ")
const lineAt = (body: string, index: number): number => body.slice(0, index).split("\n").length
const linked = (page: string, target: string): string => posix.join(posix.dirname(page), target.split("#")[0] ?? "")

/**
 * How a family is named in prose: a compound id in any spelling (`offset-pop`, "Offset Pop"); a one-word id, an everyday word,
 * only as a capitalised name or as the id in code. A law id (`DNA-OFFSET-POP-HARD-SHADOWS`) names a law, not the family.
 */
const familyName = (id: string): RegExp => {
    const either = id.split("-").map((word) => `[${word.charAt(0).toUpperCase()}${word.charAt(0)}]${word.slice(1)}`)
    return id.includes("-") ? new RegExp(`\\b${either.join("[\\s-]+")}\\b`, "g") : new RegExp(`\\b${id.charAt(0).toUpperCase()}${id.slice(1)}\\b|\`${id}\``, "g")
}
/** A path to a family's sheets: all of a compound id's folder, the look sheets of a one-word id's (it also holds components a page may cite). */
const familySheet = (id: string): RegExp => new RegExp(`\\bsrc/${id}/${id.includes("-") ? "" : "look-"}[^\\s\`),;]*`, "g")

/** What one page says that belongs to a family, by line: the words, and the families they name (none for a paint word). */
const familyWords = (page: Page, families: readonly string[]): Map<number, { words: Set<string>; families: Set<string> }> => {
    const found = new Map<number, { words: Set<string>; families: Set<string> }>()
    const add = (index: number, word: string, family?: string): void => {
        const line = lineAt(page.body, index)
        const row = found.get(line) ?? { words: new Set<string>(), families: new Set<string>() }
        row.words.add(word.replaceAll("`", "").replace(/\s+/g, " "))
        if (family !== undefined) row.families.add(family)
        found.set(line, row)
    }
    let names = page.body.replace(LINK, (whole, _text: string, target: string) => (families.some((id) => linked(page.path, target).startsWith(`grammars/${id}/`)) ? blank(whole) : whole))
    for (const id of families) {
        // a sheet's path is one finding, not also the name inside it
        names = names.replace(familySheet(id), (sheet, index: number) => {
            add(index, sheet, id)
            return blank(sheet)
        })
        for (const match of names.matchAll(familyName(id))) add(match.index, match[0], id)
    }
    // a value or a token in code (`pink`, `--grammar-pink`) is a name, and a link's address is no prose
    const prose = page.body.replace(FENCE, blank).replace(CODE_SPAN, blank).replace(LINK, (whole, label: string) => `[${label}]${blank(whole.slice(label.length + 2))}`)
    for (const match of prose.matchAll(PAINT)) add(match.index, match[0])
    return found
}

/**
 * contexts/ui holds what is true in every grammar: a page there names no family outside a link to that family's own pages, paints
 * nothing with a raw colour word and cites no family sheet. One finding per line.
 */
export const judgeUiFamilies = (knowledge: string): KnowledgeFinding[] => {
    const pages = uiPages(knowledge, "ui")
    if (pages.length === 0) return []
    const kind = "ui-names-family" as const
    const families = familiesOf(knowledge)
    if (families.length === 0) return [{ kind, subject: "contexts/grammars/contract.yaml", detail: "contexts/grammars/contract.yaml lists no `grammars`, so nothing can say which names contexts/ui must not hold: list the families there" }]
    return pages.flatMap((page) =>
        [...familyWords(page, families)].sort(([left], [right]) => left - right).map(([line, row]) => {
            const subject = `contexts/${page.path}:${String(line)}`
            const owners = (row.families.size > 0 ? [...row.families] : families).map((id) => `contexts/grammars/${id}/look.md`).join(" and ")
            const words = [...row.words].map((word) => `"${word}"`).join(", ")
            return { kind, subject, detail: `${subject} says ${words}, and contexts/ui holds only what is true in every grammar: how it is drawn belongs in ${owners} (a whole page in layout.md, a law of the family in README.md); keep the law here in neutral words (ground, surface, soft fill, raised) and link there` }
        }),
    )
}

interface Heading {
    readonly text: string
    readonly line: number
}

const lookHeadings = (body: string): Heading[] =>
    body
        .replace(FENCE, blank)
        .split("\n")
        .flatMap((line, index) => (line.startsWith("## ") ? [{ text: parseHeading(line.slice(3).trim()).text, line: index + 1 }] : []))

/** How the headings of one look page differ from those of the first family's. */
const headingDrift = (own: { path: string; headings: Heading[] }, first: { path: string; headings: Heading[] }): KnowledgeFinding[] => {
    const lacks = (left: typeof own, right: typeof own): KnowledgeFinding[] =>
        right.headings
            .filter((heading) => !left.headings.some((mine) => mine.text === heading.text))
            .map((heading) => ({ kind: "family-look-headings" as const, subject: left.path, detail: `${left.path} has no "## ${heading.text}", which ${right.path}:${String(heading.line)} has: every family answers the same headings, so write it in ${left.path} in the same place (one line when nothing is special)` }))
    const missing = [...lacks(own, first), ...lacks(first, own)]
    if (missing.length > 0) return missing
    const at = Array.from({ length: Math.max(own.headings.length, first.headings.length) }, (_, index) => index).find((index) => own.headings[index]?.text !== first.headings[index]?.text)
    if (at === undefined) return []
    const [mine, theirs] = [own.headings[at], first.headings[at]]
    const subject = `${own.path}:${String(mine?.line ?? own.headings.at(-1)?.line ?? 1)}`
    return [{ kind: "family-look-headings", subject, detail: `${subject} has ${mine === undefined ? "no further heading" : `"## ${mine.text}"`} where ${first.path} has ${theirs === undefined ? "none" : `"## ${theirs.text}"`}: every family keeps the same headings once each, in the same order` }]
}

/** The look pages of the families answer the same `##` headings, and a component page that links to one of them links to a heading it has. */
export const judgeFamilyLooks = (knowledge: string): KnowledgeFinding[] => {
    const pages = uiPages(knowledge, "ui")
    if (pages.length === 0) return []
    const kind = "family-look-headings" as const
    const looks = familiesOf(knowledge).map((id) => {
        const path = `grammars/${id}/look.md`
        const file = join(knowledge, path)
        return { path: `contexts/${path}`, headings: existsSync(file) ? lookHeadings(read(file)) : undefined }
    })
    const absent = looks.filter((look) => look.headings === undefined).map((look) => ({ kind, subject: look.path, detail: `${look.path} does not exist: each family of contexts/grammars/contract.yaml says there how it draws each kind of thing` }))
    const present = looks.flatMap((look) => (look.headings === undefined ? [] : [{ path: look.path, headings: look.headings }]))
    const [first, ...others] = present
    const drift = first === undefined ? [] : others.flatMap((own) => headingDrift(own, first))
    const broken = pages.filter((page) => page.path.startsWith("ui/components/")).flatMap((page) =>
        [...page.body.matchAll(LINK)].flatMap((match) => {
            const target = match[2] ?? ""
            const heading = target.split("#")[1]
            const look = present.find((one) => one.path === `contexts/${linked(page.path, target)}`)
            if (heading === undefined || look === undefined || look.headings.some((one) => slug(one.text) === heading)) return []
            const subject = `contexts/${page.path}:${String(lineAt(page.body, match.index))}`
            return [{ kind, subject, detail: `${subject} links to ${look.path}#${heading}, a heading that page does not have: link to the one that holds this look (${look.headings.map((one) => `#${slug(one.text)}`).join(", ")})` }]
        }),
    )
    return [...absent, ...drift, ...broken]
}

const DNA_ID = /\bDNA(?:-[A-Z0-9]+)+(?:-\*)?/g

/** Every id the contract declares (`id: DNA-...`), at any depth. */
const declaredDna = (value: unknown, into = new Set<string>()): Set<string> => {
    if (Array.isArray(value)) for (const item of value) declaredDna(item, into)
    else
        for (const [key, item] of Object.entries(object(value))) {
            if (key === "id" && text(item).startsWith("DNA-")) into.add(text(item))
            else declaredDna(item, into)
        }
    return into
}

/**
 * A `DNA-*` id is evidence only while contexts/grammars/contract.yaml declares it: a page that cites another one names a check nobody runs.
 * A family of ids is written `DNA-CORE-*`, and needs one id under that name.
 */
export const judgeDnaIds = (knowledge: string): KnowledgeFinding[] => {
    const file = join(knowledge, "grammars", "contract.yaml")
    if (!existsSync(file)) return []
    const ids = declaredDna(parse(read(file)))
    if (ids.size === 0) return []
    const known = (cited: string): boolean => (cited.endsWith("-*") ? [...ids].some((id) => id.startsWith(cited.slice(0, -1))) : ids.has(cited))
    const places = new Map<string, Set<string>>()
    for (const path of livingKnowledge(knowledge))
        for (const match of read(path).matchAll(DNA_ID)) {
            if (known(match[0])) continue
            const named = places.get(match[0]) ?? new Set()
            places.set(match[0], named.add(`contexts/${relative(knowledge, path).replaceAll("\\", "/")}`))
        }
    return [...places].map(([id, files]) => ({ kind: "dna-id-unknown" as const, subject: id, detail: `${id} is cited by ${[...files].join(", ")} and contexts/grammars/contract.yaml declares no such id: take the citation out and keep the fact` }))
}

/** What is wrong with the pick files, each on its file. */
export const judgePicks = (knowledge: string): KnowledgeFinding[] => pickFaults(knowledge).map((fault) => ({ kind: "pick-file" as const, subject: fault.file, detail: `${fault.file}: ${fault.detail}` }))
