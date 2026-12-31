import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { contractDir, grammarFamilies, readContractTree } from "../../shared/truth-tree.js"
import { unknownRoles } from "../check/dna-rules.js"

/** One finding of a knowledge gate: what is wrong, where. */
export interface KnowledgeFinding {
    readonly kind: "ui-names-family" | "contract" | "dna-id-unknown" | "look-place" | "look-long"
    readonly subject: string
    readonly detail: string
}

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")

const walk = (dir: string, accept: (name: string) => boolean, skip: (path: string) => boolean = () => false, into: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (skip(path)) continue
        if (entry.isDirectory()) walk(path, accept, skip, into)
        else if (accept(entry.name)) into.push(path)
    }
    return into
}

/** The knowledge that states what is true now: every file of contexts/ but the index, which is generated. */
const livingKnowledge = (knowledge: string): string[] => walk(knowledge, (name) => name.endsWith(".yaml"), (path) => path === join(knowledge, "index"))

/** A file of contexts/ui/screen.md: its path from the knowledge folder and its text. */
interface Page {
    readonly path: string
    readonly body: string
}

const CODE_SPAN = /`[^`\n]+`/g
/** A raw paint word; "white space" is mere emptiness. */
const PAINT = /\b(?:whites?(?![\s-]+space)|gr[ae]ys?|pinks?|violets?)\b/gi

/** A file of one family, named by its path. */
const FAMILY_FILE = /\bgrammar\/[a-z][a-z-]*\/dna\b/g

const uiPages = (knowledge: string, folder: string): Page[] => {
    const dir = join(knowledge, folder)
    if (!existsSync(dir)) return []
    return walk(dir, (name) => name.endsWith(".yaml"))
        .map((file) => ({ path: relative(knowledge, file).replaceAll("\\", "/"), body: read(file) }))
        .sort((left, right) => left.path.localeCompare(right.path))
}

/** Blanks a stretch of text, its line breaks kept so every later match still knows its line. */
const blank = (stretch: string): string => stretch.replace(/[^\n]/g, " ")
const lineAt = (body: string, index: number): number => body.slice(0, index).split("\n").length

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
    let names = page.body.replace(FAMILY_FILE, blank)
    for (const id of families) {
        // a sheet's path is one finding, not also the name inside it
        names = names.replace(familySheet(id), (sheet, index: number) => {
            add(index, sheet, id)
            return blank(sheet)
        })
        for (const match of names.matchAll(familyName(id))) add(match.index, match[0], id)
    }
    // a value or a token in code (`pink`, `--grammar-pink`) is a name
    for (const match of page.body.replace(CODE_SPAN, blank).matchAll(PAINT)) add(match.index, match[0])
    return found
}

/**
 * contexts/ui/screen.md holds what is true in every grammar: a truth there names no family but in the path of a file of its own, paints
 * nothing with a raw colour word and cites no family sheet. One finding per line.
 */
export const judgeUiFamilies = (knowledge: string): KnowledgeFinding[] => {
    const pages = uiPages(knowledge, "ui")
    if (pages.length === 0) return []
    const kind = "ui-names-family" as const
    const families = grammarFamilies(join(knowledge, "grammar"))
    if (families.length === 0) return [{ kind, subject: "contexts/ui/screen.md", detail: "contexts/ui/screen.md lists no `families`, so nothing can say which names contexts/ui/screen.md must not hold: list the families there" }]
    return pages.flatMap((page) =>
        [...familyWords(page, families)].sort(([left], [right]) => left - right).map(([line, row]) => {
            const subject = `contexts/${page.path}:${String(line)}`
            const owners = (row.families.size > 0 ? [...row.families] : families).map((id) => `contexts/ui/screen.md${id}/dna.yaml`).join(" and ")
            const words = [...row.words].map((word) => `"${word}"`).join(", ")
            return { kind, subject, detail: `${subject} says ${words}, and contexts/ui/screen.md holds only what is true in every grammar: how a family draws it belongs in ${owners}; keep the law here in neutral words (ground, surface, soft fill, raised) and name the path there` }
        }),
    )
}

const DNA_ID = /\bDNA(?:-[A-Z0-9]+)+(?:-\*)?/g

/**
 * A `DNA-*` id is evidence only while the contract's law/ holds it: a page that cites another one names a check nobody runs.
 * A family of ids is written `DNA-CORE-*`, and needs one id under that name.
 */
export const judgeDnaIds = (knowledge: string): KnowledgeFinding[] => {
    const ids = new Set(readContractTree(contractDir(join(knowledge, ".."))).truths.filter((truth) => truth.kind === "law").map((truth) => truth.short))
    if (ids.size === 0) return []
    const known = (cited: string): boolean => (cited.endsWith("-*") ? [...ids].some((id) => id.startsWith(cited.slice(0, -1))) : ids.has(cited))
    const places = new Map<string, Set<string>>()
    for (const path of livingKnowledge(knowledge))
        for (const match of read(path).matchAll(DNA_ID)) {
            if (known(match[0])) continue
            const named = places.get(match[0]) ?? new Set()
            places.set(match[0], named.add(`contexts/${relative(knowledge, path).replaceAll("\\", "/")}`))
        }
    return [...places].map(([id, files]) => ({ kind: "dna-id-unknown" as const, subject: id, detail: `${id} is cited by ${[...files].join(", ")} and the contract's law/ has no such file: take the citation out and keep the fact` }))
}

/** What is wrong with the Grammar's contract beside `knowledge`: a file that is not its form, and a law that names a role the contract lacks. */
export const judgeContract = (knowledge: string): KnowledgeFinding[] => {
    const { truths, faults } = readContractTree(contractDir(join(knowledge, "..")))
    const found = [...faults.map((fault) => ({ file: fault.file, detail: fault.detail })), ...unknownRoles(truths).map(({ file, role }) => ({ file, detail: `names the role ${role}, and role/ has no such file` }))]
    return found.map(({ file, detail }) => ({ kind: "contract" as const, subject: `packages/grammar/contract/${file}`, detail: `packages/grammar/contract/${file}: ${detail}` }))
}

/** The files contexts/ui/screen.md, contexts/ui/screen.md and CONTRIBUTING.md may hold; a family is a folder of contexts/ui/screen.md. */
const LOOK_PLACES: readonly RegExp[] = [
    /^ui\/(?:about|lines)\.yaml$/,
    /^ui\/words\/(?:about|write)\.yaml$/,
    /^grammar\/about\.yaml$/,
    /^grammar\/[^/]+\/(?:about|dna)\.yaml$/,
    /^update\/about\.yaml$/,
    /^update\/app\//,
]
/** The most lines of contexts/ui/screen.md, what every screen holds to. */
const LINES_MOST = 10

/**
 * The harness teaches a look only where an agent would choose wrong: what every screen holds to and how a family thinks. Everything else
 * stands beside its component or is nowhere.
 */
export const judgeLookPlaces = (knowledge: string): KnowledgeFinding[] => {
    const files = ["ui", "grammar", "update"].flatMap((folder) => (existsSync(join(knowledge, folder)) ? walk(join(knowledge, folder), () => true) : []))
    const stray = files
        .map((file) => relative(knowledge, file).replaceAll("\\", "/"))
        .filter((file) => !LOOK_PLACES.some((place) => place.test(file)))
        .sort((left, right) => left.localeCompare(right, "en"))
        .map((file) => ({ kind: "look-place" as const, subject: `contexts/${file}`, detail: `contexts/${file}: ${file.startsWith("update/") ? "how the harness is changed stands in CONTRIBUTING.md, and CONTRIBUTING.md holds only about.yaml and app/" : "how a component is used stands in its JSDoc; how a family thinks in its dna; nothing else about a look is written"}` }))
    const lines = join(knowledge, "ui", "lines.yaml")
    const count = existsSync(lines) ? read(lines).trimEnd().split("\n").length : 0
    const long = count <= LINES_MOST ? [] : [{ kind: "look-long" as const, subject: "contexts/ui/screen.md", detail: `contexts/ui/screen.md has ${String(count)} lines and may have ${String(LINES_MOST)}: what every screen holds to stays short, so take a line out for the one you add` }]
    return [...stray, ...long]
}
