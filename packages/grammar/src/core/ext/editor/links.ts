/**
 * The link forms of a vault note (0.64.43), as the text stores them, and their pure parse and format. A note's text links:
 *
 *   [[doc:<id>|label]]               a note, by its id (the label is what the chip reads)
 *   @[record:<typeKey>/<id>|label]   a record of the app's data, by its type and id
 *   [[Some title]]  [[Title|alias]]  a note by its title (resolved by the app; a missing one draws a dashed chip)
 *   #tag  #nested/tag                a tag (after a space or at the start of a line; a heading's "# " is not a tag)
 *
 * and may open with a YAML front matter block (`---` lines) read as `key: value` properties. No React, no DOM, no CodeMirror.
 */

/** What a link points at: the payload of `onOpenLink`. */
export type NoteLinkTarget =
    | { readonly kind: "document"; readonly id: string }
    | { readonly kind: "title"; readonly title: string }
    | { readonly kind: "record"; readonly typeKey: string; readonly id: string }

/** One link found in a text: its target, the words its chip reads, and where it stands (`from` inclusive, `to` exclusive). */
export type NoteLink = NoteLinkTarget & { readonly label: string; readonly from: number; readonly to: number }

/** One tag found in a text, without its "#". */
export type NoteTag = { readonly tag: string; readonly from: number; readonly to: number }

export const DOCUMENT_LINK = /\[\[doc:([^|\]\n]+)\|([^\]\n]*)\]\]/gu
export const RECORD_LINK = /@\[record:([^/|\]\n]+)\/([^|\]\n]+)\|([^\]\n]*)\]/gu
export const TITLE_LINK = /\[\[(?!doc:)([^|\]\n[]+)(?:\|([^\]\n]*))?\]\]/gu
/** A tag: "#", then letters, digits, "_", "-" or "/", at least one of them not a digit; after the line's start, a space or "(". */
export const TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu

/** A label as a link can hold it: no "]", "|" or line break. */
export const cleanLinkLabel = (label: string): string => label.replace(/[\]|\n\r]/gu, " ").replace(/\s+/gu, " ").trim()

export const formatDocumentLink = (id: string, label: string): string => `[[doc:${id}|${cleanLinkLabel(label)}]]`
export const formatRecordLink = (typeKey: string, id: string, label: string): string => `@[record:${typeKey}/${id}|${cleanLinkLabel(label)}]`
export const formatTag = (tag: string): string => `#${tag.replace(/^#/u, "").replace(/\s+/gu, "-")}`

/** Every link of a text, in order. A title link inside a document link is never read twice. */
export const parseNoteLinks = (text: string, offset = 0): NoteLink[] => {
    const links: NoteLink[] = []
    for (const match of text.matchAll(RECORD_LINK)) {
        const at = (match.index ?? 0) + offset
        links.push({ kind: "record", typeKey: match[1] ?? "", id: match[2] ?? "", label: match[3] ?? "", from: at, to: at + match[0].length })
    }
    for (const match of text.matchAll(DOCUMENT_LINK)) {
        const at = (match.index ?? 0) + offset
        links.push({ kind: "document", id: match[1] ?? "", label: match[2] ?? "", from: at, to: at + match[0].length })
    }
    for (const match of text.matchAll(TITLE_LINK)) {
        const at = (match.index ?? 0) + offset
        const title = (match[1] ?? "").trim()
        if (title === "") continue
        links.push({ kind: "title", title, label: (match[2] ?? "").trim() || title, from: at, to: at + match[0].length })
    }
    links.sort((a, b) => a.from - b.from)
    // Keep the first of any two that overlap.
    return links.filter((link, index) => index === 0 || link.from >= (links[index - 1]?.to ?? 0))
}

/** Every tag of a text, in order. */
export const parseNoteTags = (text: string, offset = 0): NoteTag[] =>
    [...text.matchAll(TAG)].map((match) => {
        const at = (match.index ?? 0) + (match[1] ?? "").length + offset
        const tag = match[2] ?? ""
        return { tag, from: at, to: at + tag.length + 1 }
    })

/** The target of a link (without its place and label). */
export const linkTarget = (link: NoteLink): NoteLinkTarget =>
    link.kind === "document" ? { kind: "document", id: link.id } : link.kind === "record" ? { kind: "record", typeKey: link.typeKey, id: link.id } : { kind: "title", title: link.title }

/** A front matter block: where it stands (the whole block, fences included) and its properties in order. */
export type NoteFrontmatter = {
    readonly from: number
    readonly to: number
    /** The line number (1-based) of the closing fence. */
    readonly endLine: number
    readonly entries: ReadonlyArray<readonly [key: string, value: string]>
}

const unquote = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/u, "$2")

/**
 * The front matter at the very top of a text: a first line `---`, then `key: value` lines (a list under a key as `- item` lines, an inline
 * `[a, b]` list), up to a closing `---` or `...` line. Null when the text does not open with one.
 */
export const parseFrontmatter = (text: string): NoteFrontmatter | null => {
    const lines = text.split("\n")
    if ((lines[0] ?? "").trimEnd() !== "---") return null
    let end = -1
    for (let index = 1; index < lines.length; index += 1) {
        const line = (lines[index] ?? "").trimEnd()
        if (line === "---" || line === "...") {
            end = index
            break
        }
    }
    if (end < 0) return null
    const entries: Array<[string, string]> = []
    for (const raw of lines.slice(1, end)) {
        const item = /^\s+-\s*(.*)$/u.exec(raw) ?? /^-\s+(.*)$/u.exec(raw)
        const last = entries.at(-1)
        if (item !== null && last !== undefined) {
            last[1] = last[1] === "" ? unquote(item[1] ?? "") : `${last[1]}, ${unquote(item[1] ?? "")}`
            continue
        }
        const pair = /^([^:#\s][^:]*):\s*(.*)$/u.exec(raw)
        if (pair === null) continue
        const value = (pair[2] ?? "").trim()
        const list = /^\[(.*)\]$/u.exec(value)
        entries.push([(pair[1] ?? "").trim(), list === null ? unquote(value) : (list[1] ?? "").split(",").map(unquote).filter((each) => each !== "").join(", ")])
    }
    const to = lines.slice(0, end + 1).join("\n").length
    return { from: 0, to, endLine: end + 1, entries }
}

/** The callout a quote's first line opens (`> [!note] Title`), or null. `kind` is lower case; `title` may be empty. */
export const parseCalloutHead = (line: string): { readonly kind: string; readonly title: string; readonly headEnd: number } | null => {
    const match = /^(\s*>\s*)\[!([\w-]+)\][+-]?\s*/u.exec(line)
    if (match === null) return null
    return { kind: (match[2] ?? "").toLowerCase(), title: line.slice(match[0].length).trim(), headEnd: match[0].length }
}
