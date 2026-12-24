import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { choiceIds, fileLinks, headingAnchors, isAnchorId, linkFragments, parseHeading, slug } from "./anchors-parse.js"
import type { LinkFragment } from "./anchors-parse.js"
import { isPickIndex } from "../../command/contexts/pick-index.js"
import { SLICE_SIDES, sliceFile } from "./anatomy-render.js"
import { readTruthTree, truthIdOf } from "../../shared/truth-tree.js"

/** The scopes a search can be narrowed to: a folder of contexts/, or `harness` for the harness's own documents and data. */
export const SEARCH_SCOPES = ["ui", "grammar", "code", "hfs", "stack", "project", "harness"] as const
/** One search scope. */
export type SearchScope = (typeof SEARCH_SCOPES)[number]

/** Bumped whenever chunking changes, so an index built by another chunker reads as stale. */
export const CHUNKER_VERSION = 8

/** One searchable piece of the corpus: a Markdown section or a yaml entry, named by the anchor a worker cites. */
export interface Chunk {
    /**
     * The stable anchor id: an explicit anchor (`tabs.choose`), a rule id (`R12`, `DNA-CORE-LABEL-OUTSIDE`), else the fallback `<path>#<heading slug or yaml key>`. Unique over the corpus (`contexts anchor` with no id judges it).
     */
    readonly anchor: string
    /** The other forms the chunk resolves by: the fallback beside an explicit or rule id, a rule id beside an explicit anchor. */
    readonly aliases: readonly string[]
    readonly path: string
    readonly line: number
    readonly scope: SearchScope
    /** The headings (or yaml keys) above the chunk and its own, joined by " › ". */
    readonly title: string
    readonly text: string
    /** True for a section of a generated view: an anchor resolves and a link lands there, and a search ranks the truth it repeats instead. */
    readonly view?: true
}

/** A link fragment of one corpus file. */
export interface CorpusLink extends LinkFragment {
    readonly from: string
}

/** A link to a file that is not there. */
export interface MissingFile {
    readonly from: string
    readonly line: number
    readonly target: string
}

/** The corpus: every searched file with its content hash, the chunks, the link fragments and one hash over all of it. */
export interface Corpus {
    readonly hash: string
    readonly files: readonly string[]
    /** Each file's sha256, so a stale index names the files that changed. */
    readonly fileHashes: Readonly<Record<string, string>>
    readonly chunks: readonly Chunk[]
    /** Every Markdown link with a fragment into a corpus file, for the dangling-anchor check. */
    readonly links: readonly CorpusLink[]
    /** Every Markdown link to a Markdown or yaml file under contexts/ that is not there. */
    readonly missing: readonly MissingFile[]
    /** Every heading slug GitHub would render, `<path>#<slug>`, so a link GitHub resolves is never called dangling. */
    readonly renderedSlugs: ReadonlySet<string>
}

const byCodeUnit = (left: string, right: string): number => Number(left > right) - Number(left < right)

const filesUnder = (root: string, dir: string, pattern: RegExp): string[] =>
    existsSync(join(root, dir))
        ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile() && pattern.test(entry.name))
              .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        : []

const SLICES: ReadonlySet<string> = new Set(SLICE_SIDES.map((side) => `project/${sliceFile(side)}`))

/** Whether a file, relative to contexts/, repeats another one: the anatomy slices (slots.yaml) the indexes of choices (the pick files) the indexes of truths and the brief. */
const isRepeating = (file: string): boolean => SLICES.has(file) || isPickIndex(file) || /^(?:(?:grammar|update)\/.*index|brief\/.*)\.md$/.test(file)

/** The files searched, relative to the runtime root: contexts/, the data of infra/, the examples of .config/, the skills and the harness documents. */
export const corpusFiles = (root: string): string[] => {
    const docs = ["README.md", "CONTRIBUTING.md", "cli/README.md", "packages/README.md"].filter((file) => existsSync(join(root, file)))
    return [
        ...filesUnder(root, "contexts", /\.(md|ya?ml)$/),
        ...filesUnder(root, "infra", /\.(md|ya?ml)$/),
        ...filesUnder(root, ".config.example", /\.(md|ya?ml)$/),
        ...filesUnder(root, "skills", /\.md$/),
        ...docs,
    ]
        .filter((file) => !(file.startsWith("contexts/") && isRepeating(file.slice("contexts/".length))))
        .sort(byCodeUnit)
}

/** The scope of a corpus file. */
export const scopeOf = (path: string): SearchScope => {
    // The pages for the moment of a Grammar change belong to the Grammar's scope: a search of `ui,grammar` has to find them.
    if (path.startsWith("contexts/update/grammar/") || path === "contexts/update/app/take-grammar-version.md") return "grammar"
    const folder = /^contexts\/([^/]+)\//.exec(path)?.[1]
    const scope = SEARCH_SCOPES.find((item) => item === folder)
    return scope ?? "harness"
}

interface Section {
    /** The heading as written. */
    readonly raw: string
    /** The heading without its explicit anchor. */
    readonly heading: string
    readonly explicit: string | undefined
    readonly level: number
    readonly line: number
    readonly body: string[]
}

const FENCE = /^\s{0,3}(```|~~~)/
const HEADING = /^ {0,3}(#{1,6})\s+/

/** A heading's text: what follows its `#` run, without a closing `#` run and the blanks around it. */
const headingText = (rest: string): string => {
    let text = rest.trimEnd()
    while (text.endsWith("#")) text = text.slice(0, -1)
    return text.trimEnd()
}

/** Splits a Markdown file at its headings (outside code fences); the front matter and text before the first heading are a section of level 0. */
const markdownSections = (lines: readonly string[]): Section[] => {
    const start = lines[0] === "---" ? lines.indexOf("---", 1) + 1 : 0
    const sections: Section[] = [{ raw: "", heading: "", explicit: undefined, level: 0, line: 1, body: lines.slice(0, start).filter((line) => line !== "---") }]
    let fenced = false
    for (const [offset, line] of lines.slice(start).entries()) {
        if (FENCE.test(line)) fenced = !fenced
        const match = fenced ? null : HEADING.exec(line)
        if (match?.[1] === undefined) {
            sections.at(-1)?.body.push(line)
            continue
        }
        const raw = headingText(line.slice(match[0].length))
        const parsed = parseHeading(raw, lines[start + offset - 1] ?? "")
        sections.push({ raw, heading: parsed.text, explicit: parsed.explicit, level: match[1].length, line: start + offset + 1, body: [] })
    }
    return sections
}

/** A counter of the slugs a file has used: the first use keeps a slug, the n-th repeat gets `-n`, as GitHub numbers them. */
const slugCounter = (): ((base: string) => string) => {
    const seen = new Map<string, number>()
    return (base) => {
        const count = seen.get(base) ?? 0
        seen.set(base, count + 1)
        return count === 0 ? base : base + "-" + String(count)
    }
}

/** The GitHub slugs of a Markdown file's headings as written (an explicit `{#id}` included), each deduplicated as GitHub does. */
const renderedSlugsOf = (path: string, sections: readonly Section[]): string[] => {
    const numbered = slugCounter()
    return sections.filter((section) => section.level > 0).map((section) => `${path}#${numbered(slug(section.raw))}`)
}

/** The chunk of the text before a file's first heading (its front matter included), named `<path>#top`. */
const topChunk = (path: string, text: string, anchor: string): Chunk => ({ anchor, aliases: [], path, line: 1, scope: scopeOf(path), title: path, text })

/** The chunk of one heading's section: its anchor and the Choice ids its body declares, under the headings above it. */
const headingChunk = (path: string, section: Section, text: string, fallback: string, parents: readonly string[]): Chunk => {
    const named = headingAnchors(path, { text: section.heading, explicit: section.explicit }, fallback)
    return {
        anchor: named.anchor,
        aliases: [...new Set([...named.aliases, ...choiceIds(text)])],
        path,
        line: section.line,
        scope: scopeOf(path),
        title: [path, ...parents.filter((item) => item !== "")].join(" › "),
        text: `${"#".repeat(section.level)} ${section.heading}\n${text}`.trim(),
    }
}

const markdownChunks = (path: string, sections: readonly Section[]): Chunk[] => {
    const numbered = slugCounter()
    const parents: string[] = []
    const chunks: Chunk[] = []
    for (const section of sections) {
        const text = section.body.join("\n").trim()
        if (section.level === 0) {
            if (text !== "") chunks.push(topChunk(path, text, `${path}#${numbered("top")}`))
            continue
        }
        parents.length = Math.min(parents.length, section.level - 1)
        parents[section.level - 1] = section.heading
        chunks.push(headingChunk(path, section, text, numbered(slug(section.heading)), parents))
    }
    return chunks
}

const TOP_KEY = /^([A-Za-z_][\w.-]*):/
const ID_ITEM = /^(\s*)-\s+id:\s*["']?([^"'\s#]+)/
const SUB_KEY = /^ {2}([A-Za-z_][\w.@/-]*):/
// A top-level yaml block without id entries is split at its second-level keys once it is longer than this.
const SPLIT_CHARS = 2500

interface Cut {
    readonly line: number
    readonly key: string
    readonly id?: string
}

/** The second-level keys of a long top-level block, each a cut. */
const subKeyCuts = (block: readonly string[], top: { readonly line: number; readonly key: string }): Cut[] =>
    block.flatMap((line, offset) => {
        const sub = SUB_KEY.exec(line)?.[1]
        return sub === undefined ? [] : [{ line: top.line + offset, key: `${top.key}.${sub}` }]
    })

/** The lines where a yaml file is cut: each top-level key, each id entry at the shallowest id indent of its block, the sub-keys of a long block. */
const yamlCuts = (lines: readonly string[]): Cut[] => {
    const tops = lines.flatMap((line, index) => {
        const key = TOP_KEY.exec(line)?.[1]
        return key === undefined ? [] : [{ line: index, key }]
    })
    const cuts: Cut[] = []
    for (const [at, top] of tops.entries()) {
        const end = tops[at + 1]?.line ?? lines.length
        const block = lines.slice(top.line, end)
        const items = block.flatMap((line, offset) => {
            const match = ID_ITEM.exec(line)
            return match?.[1] === undefined || match[2] === undefined ? [] : [{ indent: match[1].length, line: top.line + offset, id: match[2] }]
        })
        // A one-line scalar (schema, version) stays with the chunk above it.
        if (end - top.line > 1) cuts.push({ line: top.line, key: top.key })
        if (items.length > 0) {
            const shallowest = Math.min(...items.map((item) => item.indent))
            for (const item of items.filter((entry) => entry.indent === shallowest)) cuts.push({ line: item.line, key: top.key, id: item.id })
        } else if (block.join("\n").length > SPLIT_CHARS) cuts.push(...subKeyCuts(block, top))
    }
    return cuts
}

/** A yaml cut's anchor: a rule id stands alone (isAnchorId); a record key (`button-group`) or a key is qualified by the file. */
const yamlAnchors = (path: string, cut: Cut): { readonly anchor: string; readonly aliases: readonly string[] } => {
    if (cut.id === undefined) return { anchor: `${path}#${cut.key}`, aliases: [] }
    const qualified = `${path}#${cut.key}.${cut.id}`
    return isAnchorId(cut.id) ? { anchor: cut.id, aliases: [qualified] } : { anchor: qualified, aliases: [] }
}

const COMMENT = /^(\s*)#/

/**
 * The first line of a cut's text: the comment block written directly above its key line, at the key's indent, documents
 * that key and belongs to its chunk, not to the one above. The file's leading comment block stays its header.
 */
const yamlStart = (lines: readonly string[], cut: Cut): number => {
    const indent = /^\s*/.exec(lines[cut.line] ?? "")?.[0].length ?? 0
    let start = cut.line
    while (start > 0 && COMMENT.exec(lines[start - 1] ?? "")?.[1]?.length === indent) start -= 1
    return start === 0 ? cut.line : start
}

const yamlChunks = (path: string, lines: readonly string[]): Chunk[] => {
    const scope = scopeOf(path)
    const cuts = yamlCuts(lines)
    const starts = cuts.map((cut) => yamlStart(lines, cut))
    const chunks: Chunk[] = []
    const header = lines.slice(0, starts[0] ?? lines.length).join("\n").trim()
    if (header !== "") chunks.push(topChunk(path, header, `${path}#top`))
    for (const [at, cut] of cuts.entries()) {
        const text = lines.slice(starts[at], starts[at + 1] ?? lines.length).join("\n").trim()
        chunks.push({
            ...yamlAnchors(path, cut),
            path,
            line: cut.line + 1,
            scope,
            title: [path, cut.key, ...(cut.id === undefined ? [] : [cut.id])].join(" › "),
            text,
        })
    }
    return chunks
}

/** A pick file (contexts/ui/pick/<job>/, contexts/grammar/<family>/pick/<job>/): one choice between components, a row a situation. */
const PICK_FILE = /^contexts\/(?:ui|grammar\/[^/]+)\/pick\/[^/]+\/[^/]+\.yaml$/
const PICK_HEAD = /^(id|answers):\s*(\S+)/
const PICK_ROW = /^ {2}- row:\s*([a-z0-9-]+)/

/**
 * The chunks of a pick file: the choice by its id (`select.choose.role`) and each row by `<id>:<row>`.
 * What one family answers to a shared row is named by its file, since the id is the shared row's.
 */
const pickChunks = (path: string, lines: readonly string[]): Chunk[] => {
    const head = lines.flatMap((line) => PICK_HEAD.exec(line)?.slice(1, 3) ?? [])
    const [kind, id = path] = head
    const starts = lines.flatMap((line, at) => (PICK_ROW.test(line) ? [at] : []))
    const text = (from: number, to: number | undefined): string => lines.slice(from, to).join("\n").trim()
    const scope = scopeOf(path)
    const owns = kind === "id"
    const choice: Chunk = { anchor: owns ? id : `${path}#top`, aliases: owns ? [`${path}#top`] : [], path, line: 1, scope, title: `${path} › ${id}`, text: text(0, starts[0]) }
    return [
        choice,
        ...starts.map((from, at) => {
            const row = PICK_ROW.exec(lines[from] ?? "")?.[1] ?? ""
            const place = `${path}#${row}`
            return { anchor: owns ? `${id}:${row}` : place, aliases: owns ? [place] : [], path, line: from + 1, scope, title: `${path} › ${id}:${row}`, text: text(from, starts[at + 1]) }
        }),
    ]
}

/** The chunk of one truth: the whole file, named by its id. */
const truthChunk = (path: string, id: string, text: string): Chunk => ({ anchor: id, aliases: [`${path}#top`], path, line: 1, scope: scopeOf(path), title: `${path} › ${id}`, text: text.trim() })

/** One file read: its chunks, its link fragments and the slugs GitHub renders for it. */
interface FileRead {
    readonly chunks: Chunk[]
    readonly links: CorpusLink[]
    readonly slugs: string[]
}

const readFile = (path: string, text: string): FileRead => {
    const lines = text.replaceAll("\r\n", "\n").split("\n")
    if (PICK_FILE.test(path)) return { chunks: pickChunks(path, lines), links: [], slugs: [] }
    const truth = truthIdOf(path.replace(/^contexts\//, ""))
    if (truth !== undefined) return { chunks: [truthChunk(path, truth, lines.join("\n"))], links: [], slugs: [] }
    if (!path.endsWith(".md")) return { chunks: yamlChunks(path, lines), links: [], slugs: [] }
    const sections = markdownSections(lines)
    return { chunks: markdownChunks(path, sections), links: linkFragments(path, lines).map((link) => ({ ...link, from: path })), slugs: renderedSlugsOf(path, sections) }
}

/** The chunks of one file of the corpus. */
export const chunksOf = (path: string, text: string): Chunk[] => readFile(path, text).chunks

/** Reads and chunks the corpus under `root`; the hash covers the chunker version, every path and every byte. */
export const readCorpus = (root: string): Corpus => {
    const files = corpusFiles(root)
    const hash = createHash("sha256").update(`chunker ${String(CHUNKER_VERSION)}\n`)
    const fileHashes: Record<string, string> = {}
    const chunks: Chunk[] = []
    const links: CorpusLink[] = []
    const renderedSlugs = new Set<string>()
    const missing: MissingFile[] = []
    const views = new Set(readTruthTree(join(root, "contexts")).pages.map((page) => `contexts/${page.file}`))
    for (const path of files) {
        const text = readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n")
        hash.update(`${path}\u0000${text}\u0000`)
        fileHashes[path] = createHash("sha256").update(text).digest("hex")
        const read = readFile(path, text)
        chunks.push(...(views.has(path) ? read.chunks.map((chunk) => ({ ...chunk, view: true as const })) : read.chunks))
        if (path.endsWith(".md")) missing.push(...fileLinks(path, text.split("\n")).filter((link) => link.target.startsWith("contexts/") && !existsSync(join(root, link.target))).map((link) => ({ ...link, from: path })))
        links.push(...read.links)
        for (const item of read.slugs) renderedSlugs.add(item)
    }
    return { hash: hash.digest("hex"), files, fileHashes, chunks, links, missing, renderedSlugs }
}
