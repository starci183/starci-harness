import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { parse } from "yaml"
import { pickFaults } from "../../command/contexts/pick-files.js"
import { grammarFamilies, readTruthTree } from "../../shared/truth-tree.js"

/** One finding of a knowledge gate: what is wrong, where. */
export interface KnowledgeFinding {
    readonly kind: "rule-no-doc" | "ui-names-family" | "pick-file" | "dna-id-unknown"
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

/** The knowledge that states what is true now: every page but the generated ones, the views of the truths included. */
const livingKnowledge = (knowledge: string): string[] => {
    const views = new Set(readTruthTree(knowledge).pages.map((page) => join(knowledge, page.file)))
    return walk(knowledge, (name) => /\.(?:md|yaml)$/.test(name) && !isGenerated(name)).filter((path) => !views.has(path))
}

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
    let names = page.body.replace(LINK, (whole, _text: string, target: string) => (families.some((id) => linked(page.path, target).startsWith(`grammar/${id}/`)) ? blank(whole) : whole))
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
    const families = grammarFamilies(join(knowledge, "grammar"))
    if (families.length === 0) return [{ kind, subject: "contexts/grammar/index.yaml", detail: "contexts/grammar/index.yaml lists no `grammars`, so nothing can say which names contexts/ui must not hold: list the families there" }]
    return pages.flatMap((page) =>
        [...familyWords(page, families)].sort(([left], [right]) => left - right).map(([line, row]) => {
            const subject = `contexts/${page.path}:${String(line)}`
            const owners = (row.families.size > 0 ? [...row.families] : families).map((id) => `contexts/grammar/${id}/look/`).join(" and ")
            const words = [...row.words].map((word) => `"${word}"`).join(", ")
            return { kind, subject, detail: `${subject} says ${words}, and contexts/ui holds only what is true in every grammar: how it is drawn belongs in ${owners} (a whole page in page/, why the family is so in why/); keep the law here in neutral words (ground, surface, soft fill, raised) and link there` }
        }),
    )
}

const DNA_ID = /\bDNA(?:-[A-Z0-9]+)+(?:-\*)?/g

/**
 * A `DNA-*` id is evidence only while contexts/grammar/law/ holds it: a page that cites another one names a check nobody runs.
 * A family of ids is written `DNA-CORE-*`, and needs one id under that name.
 */
export const judgeDnaIds = (knowledge: string): KnowledgeFinding[] => {
    const ids = new Set(readTruthTree(knowledge).truths.filter((truth) => truth.kind === "law").map((truth) => truth.id))
    if (ids.size === 0) return []
    const known = (cited: string): boolean => (cited.endsWith("-*") ? [...ids].some((id) => id.startsWith(cited.slice(0, -1))) : ids.has(cited))
    const places = new Map<string, Set<string>>()
    for (const path of livingKnowledge(knowledge))
        for (const match of read(path).matchAll(DNA_ID)) {
            if (known(match[0])) continue
            const named = places.get(match[0]) ?? new Set()
            places.set(match[0], named.add(`contexts/${relative(knowledge, path).replaceAll("\\", "/")}`))
        }
    return [...places].map(([id, files]) => ({ kind: "dna-id-unknown" as const, subject: id, detail: `${id} is cited by ${[...files].join(", ")} and contexts/grammar/law/ has no such file: take the citation out and keep the fact` }))
}

/** What is wrong with the pick files, each on its file. */
export const judgePicks = (knowledge: string): KnowledgeFinding[] => pickFaults(knowledge).map((fault) => ({ kind: "pick-file" as const, subject: fault.file, detail: `${fault.file}: ${fault.detail}` }))
