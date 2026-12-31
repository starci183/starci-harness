import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { slugOf } from "../contributing.js"
import { Refusal } from "../errors.js"

/**
 * The pages of the harness and the check over them (`contexts anchor`): contexts/ holds exactly the pages the table of AGENTS.md
 * names, each short, and the models a Grammar page names; a relative link of a page or of a document round them names something; a command they give is one the CLI has.
 */

/** What the check needs of a verb of the registry. */
export interface KnownVerb {
    readonly path: readonly string[]
    readonly flags: Readonly<Record<string, { readonly kind: string; readonly positional?: true }>>
    /** An @starci/hfs verb: its words and flags are that package's. */
    readonly forward?: true
}

export interface PageFinding {
    readonly code: "PAGE_UNKNOWN" | "PAGE_MISSING" | "PAGE_LONG" | "MODEL_UNNAMED" | "MODEL_PART" | "MODEL_MANY" | "LINK_DEAD" | "COMMAND_UNKNOWN"
    readonly file: string
    readonly line?: number
    readonly detail: string
}

export interface PageReport {
    readonly pages: number
    readonly findings: readonly PageFinding[]
}

const PAGE_WORDS = 700
/** The pages whose job takes more. */
const LONGER: Readonly<Record<string, number>> = { "contexts/work/release.md": 900, "contexts/machine/server.md": 900 }
/** A model page of a Grammar: its two pictures and the page they were taken of, named in a table of `contexts/grammar/<family>.md`. */
const MODEL = /^contexts\/grammar\/([a-z-]+)\/models\/([a-z0-9-]+)\.(1440\.webp|390\.webp|html)$/
const MODEL_PARTS = ["1440.webp", "390.webp", "html"]
/** More than these and nobody finds the nearest one: a new model takes the place of an old one. */
const MODELS = 16
/** The documents beside the pages whose links are judged too; skills/ is added whole. */
const DOCUMENTS = ["AGENTS.md", "CONTRIBUTING.md", "README.md", "cli/README.md", "packages/README.md"]
/** The documents whose commands are judged, beside the pages. */
const COMMANDING: ReadonlySet<string> = new Set(["AGENTS.md", "CONTRIBUTING.md"])
/** The flags every command takes. */
const COMMON_FLAGS: ReadonlySet<string> = new Set(["json", "cwd", "help"])

const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n")

const filesUnder = (root: string, folder: string): string[] => {
    if (!existsSync(join(root, folder))) return []
    return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .sort((left, right) => left.localeCompare(right, "en"))
}

/** The lines of a Markdown text, each said to be of a fenced block or not; the fences themselves are left out. */
const linesOf = (text: string): { readonly text: string; readonly line: number; readonly code: boolean }[] => {
    let code = false
    return text.split("\n").flatMap((one, at) => {
        if (/^\s*(?:```|~~~)/.test(one)) {
            code = !code
            return []
        }
        return [{ text: one, line: at + 1, code }]
    })
}

/** The pages the table of AGENTS.md names. */
const tablePages = (root: string): ReadonlySet<string> => {
    if (!existsSync(join(root, "AGENTS.md"))) throw new Refusal("PAGES_NOT_FOUND", `no AGENTS.md under ${root}: its table names the pages of contexts/`)
    const rows = read(root, "AGENTS.md").split("\n").filter((line) => line.startsWith("|")).join("\n")
    return new Set([...rows.matchAll(/\]\((contexts\/[^)#\s]+\.md)\)/g)].map((match) => match[1] ?? ""))
}

const anchorsOf = (text: string): ReadonlySet<string> => new Set(linesOf(text).flatMap((one) => (one.code ? [] : (/^#{1,6}[ \t]+(.+?)\s*$/.exec(one.text)?.[1] ?? []))).map(slugOf))

/** Why a link of `file` names nothing, or undefined when it names something. */
const deadLink = (root: string, file: string, link: string): string | undefined => {
    const [path = "", anchor] = link.split("#")
    const target = path === "" ? join(root, file) : resolve(root, dirname(file), decodeURIComponent(path))
    if (!existsSync(target)) return "no such file"
    if (anchor === undefined || /^L\d+/.test(anchor) || !target.endsWith(".md") || !statSync(target).isFile()) return undefined
    return anchorsOf(readFileSync(target, "utf8").replaceAll("\r\n", "\n")).has(anchor) ? undefined : "no such heading"
}

const linkFindings = (root: string, file: string, text: string): PageFinding[] =>
    linesOf(text).flatMap(({ text: line, line: at, code }) => {
        if (code) return []
        return [...line.replace(/`[^`]*`/g, "").matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)].flatMap((match) => {
            const link = match[1] ?? ""
            const why = /^[a-z][a-z0-9+.-]*:/i.test(link) ? undefined : deadLink(root, file, link)
            return why === undefined ? [] : [{ code: "LINK_DEAD" as const, file, line: at, detail: `the link ${link} leads nowhere (${why}): name a file and a heading that are there` }]
        })
    })

/** Each command a document gives: in backticks, or a line of a fenced block, without what a shell or a reader adds after it. */
const commandsOf = (text: string): { readonly said: string; readonly line: number }[] =>
    linesOf(text).flatMap(({ text: line, line: at, code }) => {
        const spans = code ? [line.trim().replace(/^\$\s+/, "")] : [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "")
        return spans.flatMap((span) => {
            const said = /^(?:npx )?starci\s+(.+)$/.exec(span)?.[1]?.split(/\s#|;|&&|\s\|\s/)[0]?.trim()
            return said === undefined || said === "" ? [] : [{ said, line: at }]
        })
    })

/** What the registry has not of a command, or nothing: its verb, a word the verb has no place for, a flag. */
const commandFaults = (said: string, verbs: ReadonlyMap<string, KnownVerb>): string[] => {
    const words = said.replace(/<[^>]*>/g, "<x>").split(/\s+/)
    const end = words.indexOf("--")
    const own = end < 0 ? words : words.slice(0, end)
    const stop = own.findIndex((word) => !/^[a-z][a-z0-9|-]*$/.test(word))
    const named = stop < 0 ? own : own.slice(0, stop)
    const flags = own.flatMap((word) => /^\[?--([a-z][a-z0-9-]*)/.exec(word)?.[1] ?? [])
    // `up|down` names each of the two
    const paths = named.reduce<string[][]>((all, word) => all.flatMap((path) => word.split("|").map((one) => [...path, one])), [[]])
    return paths.flatMap((path) => {
        if (path.length === 0) return []
        const found = [3, 2, 1].filter((length) => length <= path.length).map((length) => verbs.get(path.slice(0, length).join(" "))).find((verb) => verb !== undefined)
        if (found === undefined) return [...verbs.keys()].some((name) => name.startsWith(`${path.join(" ")} `)) ? [] : [`there is no command \`starci ${path.join(" ")}\``]
        if (found.forward === true) return []
        const takesWords = Object.values(found.flags).some(({ kind, positional }) => positional === true || kind === "rest")
        const extra = path.length > found.path.length && !takesWords ? [`\`starci ${found.path.join(" ")}\` has no command or word \`${path.slice(found.path.length).join(" ")}\``] : []
        return [...extra, ...flags.filter((flag) => !COMMON_FLAGS.has(flag) && !(flag in found.flags)).map((flag) => `\`starci ${found.path.join(" ")}\` has no --${flag}`)]
    })
}

/** The models of the Grammars against the tables that name them. */
const modelFindings = (root: string, files: readonly string[]): PageFinding[] => {
    const there = files.flatMap((file) => {
        const match = MODEL.exec(file)
        return match === null ? [] : [{ folder: dirname(file), page: `contexts/grammar/${match[1] ?? ""}.md`, name: match[2] ?? "" }]
    })
    const pages = files.filter((file) => /^contexts\/grammar\/[a-z-]+\.md$/.test(file))
    return pages.flatMap((page) => {
        const named = new Set([...read(root, page).matchAll(/^\|.*\|\s*([a-z0-9-]+)\s*\|$/gm)].flatMap((match) => (/[a-z]/.test(match[1] ?? "") ? [match[1] ?? ""] : [])))
        const folder = page.replace(/\.md$/, "/models")
        const drawn = new Set(there.filter((one) => one.page === page).map((one) => one.name))
        const many = drawn.size > MODELS ? [{ code: "MODEL_MANY" as const, file: page, detail: `has ${String(drawn.size)} models and may have ${String(MODELS)}: a new one takes the place of an old one` }] : []
        const unnamed = [...drawn].filter((name) => !named.has(name)).map((name) => ({ code: "MODEL_UNNAMED" as const, file: `${folder}/${name}.html`, detail: `is in no row of the table of ${page}, so nobody finds it` }))
        const parts = [...new Set([...drawn, ...(drawn.size === 0 ? [] : named)])]
            .flatMap((name) => MODEL_PARTS.map((part) => `${folder}/${name}.${part}`))
            .filter((file) => !existsSync(join(root, file)))
            .map((file) => ({ code: "MODEL_PART" as const, file, detail: "is not there: a model is a page and its two pictures" }))
        return [...many, ...unnamed, ...parts]
    })
}

/** Judges the harness at `root` against the verbs of the CLI. */
export const judgePages = (root: string, verbs: readonly KnownVerb[]): PageReport => {
    const named = tablePages(root)
    const byPath = new Map(verbs.map((verb) => [verb.path.join(" "), verb]))
    const pages = filesUnder(root, "contexts")
    const findings: PageFinding[] = []
    for (const file of pages) if (!named.has(file) && !MODEL.test(file)) findings.push({ code: "PAGE_UNKNOWN", file, detail: "is no page of the table of AGENTS.md: contexts/ holds those pages alone, so move it to its reader or name it in the table" })
    findings.push(...modelFindings(root, pages))
    for (const file of named) if (!existsSync(join(root, file))) findings.push({ code: "PAGE_MISSING", file, detail: "the table of AGENTS.md names it and it is not there" })
    for (const file of pages.filter((one) => named.has(one))) {
        const count = read(root, file).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
        const most = LONGER[file] ?? PAGE_WORDS
        if (count > most) findings.push({ code: "PAGE_LONG", file, detail: `has ${String(count)} words and may have ${String(most)}: take something out for what you add` })
    }
    const documents = [...pages.filter((file) => file.endsWith(".md")), ...DOCUMENTS.filter((file) => existsSync(join(root, file))), ...filesUnder(root, "skills").filter((file) => file.endsWith(".md"))]
    for (const file of documents) {
        const text = read(root, file)
        findings.push(...linkFindings(root, file, text))
        if (!file.startsWith("contexts/") && !COMMANDING.has(file)) continue
        for (const { said, line } of commandsOf(text)) findings.push(...commandFaults(said, byPath).map((fault) => ({ code: "COMMAND_UNKNOWN" as const, file, line, detail: `\`starci ${said}\`: ${fault}; --help says the commands and their flags` })))
    }
    return { pages: named.size, findings }
}

/** One finding as one line. */
export const pageLine = ({ code, file, line, detail }: PageFinding): string => `${code} ${file}${line === undefined ? "" : `:${String(line)}`} ${detail}`
