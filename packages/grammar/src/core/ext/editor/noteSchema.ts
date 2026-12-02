import { Extension, Node, mergeAttributes, type AnyExtension, type JSONContent, type MarkdownToken } from "@tiptap/core"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { TableKit } from "@tiptap/extension-table"
import StarterKit from "@tiptap/starter-kit"
import { TablerDatabase, TablerFileText } from "../../leaf/Icon/tabler.js"
import { cleanLinkLabel, parseFrontmatter } from "./links.js"

/**
 * The schema of a rich vault note (0.64.50): Tiptap's StarterKit (paragraphs, headings, lists, quotes, code, rules, bold, italic, strike,
 * links), task lists, tables, and the vault's own inline atoms, each with the markdown rule that reads it and the one that writes it back:
 *
 *   noteLink       [[doc:<id>|label]]  [[Title]]  [[Title|alias]]     an accent chip (a title no note has: dashed and neutral)
 *   recordMention  @[record:<typeKey>/<id-or-key=value>|label]        a success chip
 *   noteTag        #tag  #nested/tag                                  a tag chip
 *   frontmatter    the `---` block at the very top, kept verbatim     a properties table
 *
 * Every block carries `tight`: true when the markdown put it on the very next line after the block before (a heading followed at once by
 * its list), so an untouched note writes back byte for byte. No DOM is needed to build it: the markdown round trip runs in Node too.
 */

/** A node rendered as `[tag, attrs, ...children]`, the DOMOutputSpec Tiptap takes from `renderHTML`. */
type Spec = readonly [string, Record<string, string>, ...unknown[]]

const SVG = "http://www.w3.org/2000/svg"

/** A Tabler glyph as a DOMOutputSpec (the SVG namespace on the tag), sized and stroked by the stylesheet. */
const glyph = (paths: readonly string[]): Spec => [
    `${SVG} svg`,
    { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "starci-rich-note-glyph" },
    ...paths.map((d) => [`${SVG} path`, { d }]),
]

/** The characters a link's id, title or label may hold. */
const DOCUMENT_TOKEN = /^\[\[doc:([^|\]\n]+)\|([^\]\n]*)\]\]/u
const TITLE_TOKEN = /^\[\[(?!doc:)([^|\]\n[]+)(?:\|([^\]\n]*))?\]\]/u
const RECORD_TOKEN = /^@\[record:([^/|\]\n]+)\/([^|\]\n]+)\|([^\]\n]*)\]/u
const TAG_TOKEN = /^#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/u
/** Where a tag may start in a run of inline text: the text's start, after a space or after "(". */
const TAG_START = /(^|[\s(])#[\p{L}\p{N}_/-]*[\p{L}_/-]/u

/** The last character the inline lexer has already read: a tag may follow only a space, "(" or nothing. */
const lastChar = (tokens: ReadonlyArray<MarkdownToken>): string => {
    const raw = tokens.at(-1)?.raw ?? ""
    return raw.slice(-1)
}

/** A note link: by id (`[[doc:<id>|label]]`) or by title (`[[Title]]`, `[[Title|alias]]`). Inline, atomic, one chip. */
export const NoteLink = Node.create({
    name: "noteLink",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({
        id: { default: null, rendered: false },
        title: { default: null, rendered: false },
        label: { default: null, rendered: false },
    }),
    parseHTML: () => [
        {
            tag: "span[data-note-link]",
            getAttrs: (element) => ({
                id: element.getAttribute("data-id"),
                title: element.getAttribute("data-title"),
                label: element.getAttribute("data-label"),
            }),
        },
    ],
    renderHTML: ({ node, HTMLAttributes }) => {
        const id = node.attrs["id"] as string | null
        const title = node.attrs["title"] as string | null
        const label = node.attrs["label"] as string | null
        const words = label ?? title ?? ""
        return [
            "span",
            mergeAttributes(HTMLAttributes, {
                class: "starci-rich-note-chip",
                "data-note-link": "true",
                "data-kind": id === null ? "title" : "document",
                ...(id === null ? {} : { "data-id": id }),
                ...(title === null ? {} : { "data-title": title }),
                ...(label === null ? {} : { "data-label": label }),
                contenteditable: "false",
            }),
            glyph(TablerFileText.paths),
            ["span", { class: "starci-rich-note-chip-label" }, words],
        ]
    },
    renderText: ({ node }) => (node.attrs["label"] as string | null) ?? (node.attrs["title"] as string | null) ?? "",
    markdownTokenName: "noteLink",
    markdownTokenizer: {
        name: "noteLink",
        level: "inline",
        start: (src: string) => src.indexOf("[["),
        tokenize: (src: string) => {
            const byId = DOCUMENT_TOKEN.exec(src)
            if (byId !== null) return { type: "noteLink", raw: byId[0], id: byId[1] ?? "", label: byId[2] ?? "" }
            const byTitle = TITLE_TOKEN.exec(src)
            if (byTitle !== null && (byTitle[1] ?? "").trim() !== "") return { type: "noteLink", raw: byTitle[0], title: byTitle[1] ?? "", ...(byTitle[2] === undefined ? {} : { label: byTitle[2] }) }
            return undefined
        },
    },
    parseMarkdown: (token, helpers) =>
        helpers.createNode("noteLink", {
            id: typeof token["id"] === "string" ? token["id"] : null,
            title: typeof token["title"] === "string" ? token["title"] : null,
            label: typeof token["label"] === "string" ? token["label"] : null,
        }),
    renderMarkdown: (node: JSONContent) => {
        const attrs = node.attrs ?? {}
        const id = attrs["id"] as string | null
        const title = attrs["title"] as string | null
        const label = attrs["label"] as string | null
        if (id !== null) return `[[doc:${id}|${cleanLinkLabel(label ?? "")}]]`
        return label === null ? `[[${title ?? ""}]]` : `[[${title ?? ""}|${cleanLinkLabel(label)}]]`
    },
})

/** A record of the app's data: `@[record:<typeKey>/<id>|label]` (the id may be a natural key, `key=value`). Inline, atomic, one chip. */
export const RecordMention = Node.create({
    name: "recordMention",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({
        typeKey: { default: "", rendered: false },
        id: { default: "", rendered: false },
        label: { default: "", rendered: false },
    }),
    parseHTML: () => [
        {
            tag: "span[data-record-mention]",
            getAttrs: (element) => ({ typeKey: element.getAttribute("data-type-key") ?? "", id: element.getAttribute("data-id") ?? "", label: element.getAttribute("data-label") ?? "" }),
        },
    ],
    renderHTML: ({ node, HTMLAttributes }) => [
        "span",
        mergeAttributes(HTMLAttributes, {
            class: "starci-rich-note-chip",
            "data-record-mention": "true",
            "data-kind": "record",
            "data-type-key": node.attrs["typeKey"] as string,
            "data-id": node.attrs["id"] as string,
            "data-label": node.attrs["label"] as string,
            contenteditable: "false",
        }),
        glyph(TablerDatabase.paths),
        ["span", { class: "starci-rich-note-chip-label" }, node.attrs["label"] as string],
    ],
    renderText: ({ node }) => node.attrs["label"] as string,
    markdownTokenName: "recordMention",
    markdownTokenizer: {
        name: "recordMention",
        level: "inline",
        start: (src: string) => src.indexOf("@[record:"),
        tokenize: (src: string) => {
            const match = RECORD_TOKEN.exec(src)
            return match === null ? undefined : { type: "recordMention", raw: match[0], typeKey: match[1] ?? "", id: match[2] ?? "", label: match[3] ?? "" }
        },
    },
    parseMarkdown: (token, helpers) => helpers.createNode("recordMention", { typeKey: token["typeKey"], id: token["id"], label: token["label"] }),
    renderMarkdown: (node: JSONContent) => {
        const attrs = node.attrs ?? {}
        return `@[record:${String(attrs["typeKey"] ?? "")}/${String(attrs["id"] ?? "")}|${cleanLinkLabel(String(attrs["label"] ?? ""))}]`
    },
})

/** A tag, `#tag` or `#nested/tag`, after a space, "(" or a line's start (a heading's "# " is a heading, `#1` is a number). */
export const NoteTag = Node.create({
    name: "noteTag",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({ tag: { default: "", rendered: false } }),
    parseHTML: () => [{ tag: "span[data-note-tag]", getAttrs: (element) => ({ tag: element.getAttribute("data-tag") ?? "" }) }],
    renderHTML: ({ node, HTMLAttributes }) => [
        "span",
        mergeAttributes(HTMLAttributes, { class: "starci-rich-note-tag", "data-note-tag": "true", "data-tag": node.attrs["tag"] as string, contenteditable: "false" }),
        `#${node.attrs["tag"] as string}`,
    ],
    renderText: ({ node }) => `#${node.attrs["tag"] as string}`,
    markdownTokenName: "noteTag",
    markdownTokenizer: {
        name: "noteTag",
        level: "inline",
        start: (src: string) => {
            const match = TAG_START.exec(src)
            return match === null ? -1 : match.index + (match[1] ?? "").length
        },
        tokenize: (src: string, tokens: MarkdownToken[]) => {
            const before = lastChar(tokens)
            if (before !== "" && !/[\s(]/u.test(before)) return undefined
            const match = TAG_TOKEN.exec(src)
            return match === null ? undefined : { type: "noteTag", raw: match[0], tag: match[1] ?? "" }
        },
    },
    parseMarkdown: (token, helpers) => helpers.createNode("noteTag", { tag: token["tag"] }),
    renderMarkdown: (node: JSONContent) => `#${String(node.attrs?.["tag"] ?? "")}`,
})

/** The front matter at the very top of a note, kept verbatim (`raw`, fences included) and drawn as a properties table. */
export const Frontmatter = Node.create({
    name: "frontmatter",
    group: "block",
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes: () => ({ raw: { default: "---\n---", rendered: false } }),
    parseHTML: () => [{ tag: "div[data-frontmatter]", getAttrs: (element) => ({ raw: element.getAttribute("data-raw") ?? "---\n---" }) }],
    renderHTML: ({ node }) => {
        const raw = node.attrs["raw"] as string
        const entries = parseFrontmatter(raw)?.entries ?? []
        return [
            "div",
            { class: "starci-rich-note-properties", "data-frontmatter": "true", "data-raw": raw, contenteditable: "false" },
            ...entries.flatMap(([key, value]) => [
                ["span", { class: "starci-rich-note-property-key" }, key],
                ["span", { class: "starci-rich-note-property-value" }, value],
            ]),
        ]
    },
    renderMarkdown: (node: JSONContent) => String(node.attrs?.["raw"] ?? ""),
})

/** The block types a note holds at its top level: each may be `tight` to the block before it. */
export const NOTE_BLOCK_TYPES = ["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "horizontalRule", "table", "frontmatter"] as const

/** `tight`: the markdown wrote this block on the line right after the block before (no blank line); kept so a note writes back as it was. */
export const BlockSpacing = Extension.create({
    name: "noteBlockSpacing",
    addGlobalAttributes: () => [
        {
            types: [...NOTE_BLOCK_TYPES],
            attributes: { tight: { default: false, rendered: false, keepOnSplit: false } },
        },
    ],
})

/**
 * The extensions of a rich note, without the editor-only ones (placeholder, pickers, menus): the schema the markdown reads into and the
 * editor edits. Underline is off (markdown has no underline).
 */
export const noteExtensions = (): AnyExtension[] => [
    StarterKit.configure({ underline: false, hardBreak: false, link: { openOnClick: false, autolink: true, linkOnPaste: true }, trailingNode: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    NoteLink,
    RecordMention,
    NoteTag,
    Frontmatter,
    BlockSpacing,
]
