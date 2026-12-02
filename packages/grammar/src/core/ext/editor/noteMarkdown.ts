import type { JSONContent } from "@tiptap/core"
import { MarkdownManager } from "@tiptap/markdown"
import { parseFrontmatter } from "./links.js"
import { noteExtensions } from "./noteSchema.js"

/**
 * The markdown of a rich vault note (0.64.50): read into the editor's document and written back, so storage stays markdown.
 *
 * The note is read BLOCK BY BLOCK: the markdown lexer splits it into its top-level blocks, each is read on its own (Tiptap's markdown
 * reader with the vault's link rules, `noteSchema.ts`), and the blank lines between two blocks are remembered on the later one (`tight`:
 * none). Writing joins the blocks back the same way, so a note nobody edited writes back as it was read, and each top-level block knows
 * the markdown line it starts on (the outline's and a passage's reveal).
 *
 * The round trip is exact for the vault's link forms (`[[doc:<id>|label]]`, `[[Title]]`, `[[Title|alias]]`,
 * `@[record:<type>/<id-or-key=value>|label]`, `#tag`), headings, paragraphs (a line break inside one stays a line break), bullet, numbered
 * and task lists, quotes and callouts, rules, code, tables and the front matter. What it normalises (`normaliseNoteMarkdown`): CRLF line
 * ends, the whitespace at a line's end and at the note's end, and runs of three or more blank lines; outside the seed notes' forms the
 * writer also picks one spelling where markdown has several (`-` bullets, `**` bold, `*` italic, two-space list indents, `---` rules).
 *
 * Text is escaped only where it would read back as something else: "*", "_" at a word's edge, "`", "~~", "<" before a tag, the link
 * openers "[[", "]]", "](" and "@[", and a line opener ("#", "-", "+", "1.", ">") at a line's start. A lone "[" (`[HOTLINE]`) stays as typed.
 */

/** The writer's escape of a text run: only what would read back as markdown syntax. */
const escapeText = (text: string, atLineStart: boolean): string => {
    let out = text
        .replace(/\\(?=[!-/:-@[-`{-~])/gu, "\\\\")
        .replace(/`/gu, "\\`")
        // a "*" with a space (or the run's edge) on both sides (2 * 3) opens no emphasis; any other might
        .replace(/\*/gu, (mark, offset: number, whole: string) => (/^\s?$/u.test(whole.charAt(offset - 1)) && /^\s?$/u.test(whole.charAt(offset + 1)) && whole.length > 1 ? mark : "\\*"))
        .replace(/(^|[^\p{L}\p{N}])_|_(?=$|[^\p{L}\p{N}])/gu, (match) => match.replace("_", "\\_"))
        .replace(/~~/gu, "\\~\\~")
        .replace(/<(?=[A-Za-z/!?])/gu, "\\<")
        .replace(/\[\[/gu, "\\[\\[")
        .replace(/\]\]/gu, "\\]\\]")
        .replace(/\]\(/gu, "\\](")
        .replace(/@\[/gu, "@\\[")
    const opener = (line: string): string => line.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+*](?=\s)|\d+(?=[.)]\s)|>)/u, (_match, space: string, mark: string) => `${space}${/^\d/u.test(mark) ? `${mark}\\` : `\\${mark}`}`)
    // a line opener is escaped where the text starts a line ("1. " becomes "1\. ", "# " becomes "\# ")
    out = out
        .split("\n")
        .map((line, index) => (index > 0 || atLineStart ? opener(line) : line))
        .join("\n")
    return out
}

/** The parent types whose first text run starts a markdown line. */
const LINE_PARENTS = new Set(["paragraph", "heading", "tableCell", "tableHeader"])

type TextEncoder = (text: string, node: JSONContent, parentNode?: JSONContent) => string
type ManagerInternals = { encodeTextForMarkdown: TextEncoder; codeTypes: Set<string> }

let shared: MarkdownManager | null = null

/**
 * The one markdown reader and writer of rich notes. Tiptap's MarkdownManager with the note's extensions; its text encoder is replaced
 * (the stock one escapes every "[", "]", "_" and encodes "&", which would rewrite `[HOTLINE]` and "Spa & Nail" on every save). The
 * manager registers the link rules on the `marked` instance it was built with, once, here.
 */
export const noteMarkdownManager = (): MarkdownManager => {
    if (shared !== null) return shared
    const manager = new MarkdownManager({ extensions: noteExtensions(), indentation: { style: "space", size: 2 } })
    const internals = manager as unknown as ManagerInternals
    const codeTypes = internals.codeTypes
    internals.encodeTextForMarkdown = (text, node, parentNode) => {
        const inCode = (parentNode?.type !== undefined && codeTypes.has(parentNode.type)) || (node.marks ?? []).some((mark) => codeTypes.has(mark.type))
        if (inCode) return text
        const first = parentNode?.content?.[0] === node && parentNode.type !== undefined && LINE_PARENTS.has(parentNode.type)
        return escapeText(text, first)
    }
    shared = manager
    return manager
}

/** A note read: the document (`doc`) and whether the markdown ended with a line break. */
export type ParsedNote = { readonly doc: JSONContent; readonly trailingNewline: boolean }

const countNewlines = (text: string): number => (text.match(/\n/gu) ?? []).length

/** The empty document: one empty paragraph. */
const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] }

/** Sets `tight` on a block (true: written on the very next line after the block before). */
const withTight = (node: JSONContent, tight: boolean): JSONContent => (tight ? { ...node, attrs: { ...(node.attrs ?? {}), tight: true } } : node)

/** Reads a note's markdown into the editor's document (block by block; see the file's header). */
export const parseNoteMarkdown = (markdown: string): ParsedNote => {
    const text = markdown.replace(/\r\n?/gu, "\n")
    const trailingNewline = text.endsWith("\n")
    const manager = noteMarkdownManager()
    const content: JSONContent[] = []
    let rest = text
    // the front matter, kept verbatim: the lexer would read its fences as rules and its last line as a heading
    const front = parseFrontmatter(text)
    if (front !== null) {
        content.push({ type: "frontmatter", attrs: { raw: text.slice(0, front.to) } })
        rest = text.slice(front.to)
    }
    const lexer = new manager.instance.Lexer(manager.instance.defaults)
    const tokens = lexer.lex(rest)
    // newlines seen since the end of the last block's own text (the front matter's closing fence ends without one)
    let gap = front === null ? -1 : 0
    for (const token of tokens) {
        const raw = token.raw
        if (token.type === "space" || raw.trim() === "") {
            gap += countNewlines(raw)
            continue
        }
        const body = raw.replace(/\n+$/u, "")
        const leading = raw.length - raw.trimStart().length
        const blanksBefore = gap + countNewlines(raw.slice(0, leading))
        const nodes = (manager.parse(body.trimStart()).content ?? []).filter((node) => node.type !== undefined)
        if (gap >= 0 && blanksBefore > 2) {
            for (let index = 0; index < Math.floor((blanksBefore - 2) / 2); index += 1) content.push({ type: "paragraph" })
        }
        nodes.forEach((node, index) => content.push(withTight(node, index === 0 && gap >= 0 && blanksBefore <= 1)))
        gap = countNewlines(raw.slice(body.length))
    }
    return { doc: content.length === 0 ? EMPTY_DOC : { type: "doc", content }, trailingNewline }
}

/** True for a block that writes nothing (an empty paragraph). */
const isEmptyParagraph = (node: JSONContent): boolean => node.type === "paragraph" && (node.content === undefined || node.content.length === 0)

/** A table cell's words on one line: its paragraphs joined by a space, a "|" escaped. */
const writeCell = (cell: JSONContent): string =>
    (cell.content ?? [])
        .map((block) => noteMarkdownManager().serialize({ type: "doc", content: [block] }).replace(/\n+/gu, " "))
        .join(" ")
        .replace(/(?<!\\)\|/gu, "\\|")
        .trim()

/** A table in its compact form: `| a | b |`, then `| --- | :---: |` (the column's alignment), then the rows; no padding. */
const writeTable = (table: JSONContent): string => {
    const rows = (table.content ?? []).map((row) => row.content ?? [])
    const head = rows[0] ?? []
    const align = head.map((cell) => {
        const value = cell.attrs?.["align"]
        return value === "left" ? ":---" : value === "right" ? "---:" : value === "center" ? ":---:" : "---"
    })
    const line = (cells: ReadonlyArray<string>): string => `| ${cells.join(" | ")} |`
    return [line(head.map(writeCell)), line(align), ...rows.slice(1).map((row) => line(row.map(writeCell)))].join("\n")
}

/** One block written: its markdown alone. */
const writeBlock = (node: JSONContent): string => {
    if (isEmptyParagraph(node)) return ""
    if (node.type === "table") return writeTable(node)
    return noteMarkdownManager().serialize({ type: "doc", content: [node] })
}

/** A note written: the markdown and the line (1-based) each top-level block of the document starts on. */
export type SerializedNote = { readonly markdown: string; readonly lines: ReadonlyArray<number> }

/** Writes the editor's document back to markdown (block by block; see the file's header), with each top-level block's line. */
export const serializeNoteMarkdownWithLines = (doc: JSONContent, trailingNewline = true): SerializedNote => {
    const blocks = doc.content ?? []
    const lines: number[] = []
    let markdown = ""
    let line = 1
    blocks.forEach((node, index) => {
        if (index > 0) {
            const separator = node.attrs?.["tight"] === true ? "\n" : "\n\n"
            markdown += separator
            line += countNewlines(separator)
        }
        lines.push(line)
        const written = writeBlock(node)
        markdown += written
        line += countNewlines(written)
    })
    // a note that is only empty paragraphs is empty
    if (markdown.trim() === "") return { markdown: "", lines: blocks.map(() => 1) }
    return { markdown: trailingNewline ? `${markdown.replace(/\n+$/u, "")}\n` : markdown.replace(/\n+$/u, ""), lines }
}

/** Writes the editor's document back to markdown. */
export const serializeNoteMarkdown = (doc: JSONContent, trailingNewline = true): string => serializeNoteMarkdownWithLines(doc, trailingNewline).markdown

/**
 * The normal form two markdown texts are compared in (the round trip's test): LF line ends, no whitespace at a line's end, at most one
 * blank line in a row, none at the start or the end, and one final line break.
 */
export const normaliseNoteMarkdown = (markdown: string): string => {
    const lines = markdown
        .replace(/\r\n?/gu, "\n")
        .split("\n")
        .map((line) => line.replace(/[ \t]+$/u, ""))
    const out: string[] = []
    for (const line of lines) {
        if (line === "" && (out.length === 0 || out.at(-1) === "")) continue
        out.push(line)
    }
    while (out.at(-1) === "") out.pop()
    return out.length === 0 ? "" : `${out.join("\n")}\n`
}

/** Reads then writes a note: the identity on every note the editor can hold, up to `normaliseNoteMarkdown`. */
export const roundTripNoteMarkdown = (markdown: string): string => {
    const parsed = parseNoteMarkdown(markdown)
    return serializeNoteMarkdown(parsed.doc, parsed.trailingNewline)
}

const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"])

/** Where a markdown line stands in the document: the top-level block it falls in and, in a list, the item. */
export type NoteLineTarget = { readonly block: number; readonly item: number | null }

/**
 * The block (and list item) a 1-based markdown line of the note falls in, as `serializeNoteMarkdown` writes the document: the reveal of
 * an outline heading or a passage, which the app finds as a line of the markdown it holds. A line past the end is the last block.
 */
export const noteLineTarget = (doc: JSONContent, line: number): NoteLineTarget => {
    const { lines } = serializeNoteMarkdownWithLines(doc)
    let block = 0
    lines.forEach((start, index) => {
        if (start <= line) block = index
    })
    const node = doc.content?.[block]
    if (node === undefined || node.type === undefined || !LIST_TYPES.has(node.type)) return { block, item: null }
    const offset = line - (lines[block] ?? 1)
    const items = node.content ?? []
    let item = 0
    for (let index = 1; index < items.length; index += 1) {
        const before = writeBlock({ ...node, content: items.slice(0, index) })
        if (countNewlines(before) + 1 > offset) break
        item = index
    }
    return { block, item }
}

/** The words of a text as the status bar counts them: runs of letters or digits (a chip counts its label's words). */
export const countNoteWords = (text: string): number => (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length
