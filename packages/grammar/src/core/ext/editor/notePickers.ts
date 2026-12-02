import { Extension, type Editor, type Range } from "@tiptap/core"
import { PluginKey, type EditorState } from "@tiptap/pm/state"
import Suggestion, { type SuggestionKeyDownProps, type SuggestionOptions, type SuggestionProps } from "@tiptap/suggestion"
import { cleanLinkLabel } from "./links.js"
import type { NoteEditorSources } from "./pickers.js"

/**
 * The pickers of a rich note (0.64.50): four Tiptap suggestions, each opened by its trigger at the caret.
 *
 *   [[   the notes the app's `sources.notes` finds; the pick is a note chip (`[[doc:<id>|label]]`)
 *   @    the records `sources.records` finds (at a word's start); the pick is a record chip (`@[record:<type>/<id>|label]`)
 *   #    the tags `sources.tags` finds, once a letter follows "#" (so "# " still makes a heading); the pick is a tag chip
 *   /    the block menu (at a line's or a word's start): headings, lists, checklist, table, quote, divider, note link, record mention
 *
 * The app searches; the picker never filters what it is given (the block menu filters its own items by the words typed, accents
 * ignored). What the list shows lives in a `PickerStore` the React part draws from (`RichNoteEditor`), into the element the suggestion
 * mounts and keeps at the caret; the arrows, Enter, Tab and Escape stay in the editor, so the caret never leaves the text.
 */

/** Which picker is open. */
export type PickerKind = "notes" | "records" | "tags" | "blocks"

/** One choice of a picker: the words it shows and what a pick does with the trigger and query (`range`). */
export type PickerItem = {
    readonly id: string
    readonly label: string
    readonly hint?: string
    /** The block menu's glyph name (`blocks` only). */
    readonly glyph?: BlockGlyph
    readonly apply: (editor: Editor, range: Range) => void
}

/** The glyph of a block menu entry; the React part maps it to a Tabler glyph. */
export type BlockGlyph = "h1" | "h2" | "h3" | "bullet" | "numbered" | "check" | "table" | "quote" | "divider" | "note" | "record"

/** The words of the block menu, in the app's language. */
export type BlockMenuLabels = { readonly [key in BlockGlyph]?: string }

/** The open picker as the React part draws it; null while none is open. */
export type PickerState = {
    readonly kind: PickerKind
    readonly items: ReadonlyArray<PickerItem>
    readonly loading: boolean
    readonly active: number
    /** The element the suggestion mounted at the caret: the list is portalled into it. */
    readonly element: HTMLElement
    readonly pick: (item: PickerItem) => void
} | null

/** A tiny observable the suggestions write and the React part reads (`useSyncExternalStore`). */
export class PickerStore {
    private state: PickerState = null
    private readonly listeners = new Set<() => void>()
    readonly get = (): PickerState => this.state
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }
    readonly set = (next: PickerState): void => {
        this.state = next
        for (const listener of this.listeners) listener()
    }
    /** Moves the highlighted row by `step`, wrapping. */
    readonly move = (step: number): void => {
        const now = this.state
        if (now === null || now.items.length === 0) return
        this.set({ ...now, active: (now.active + step + now.items.length) % now.items.length })
    }
    readonly highlight = (index: number): void => {
        const now = this.state
        if (now !== null) this.set({ ...now, active: index })
    }
}

/** Folds a text for matching: lower case, accents and "đ" dropped. */
export const foldWords = (text: string): string => text.normalize("NFD").replace(/[̀-ͯ]/gu, "").replace(/đ/gu, "d").replace(/Đ/gu, "D").toLowerCase()

/** The default words of the block menu (English); an app passes its own (`labels.blocks`). */
const BLOCK_WORDS: Readonly<Record<BlockGlyph, string>> = {
    h1: "Heading 1",
    h2: "Heading 2",
    h3: "Heading 3",
    bullet: "Bulleted list",
    numbered: "Numbered list",
    check: "Checklist",
    table: "Table",
    quote: "Quote",
    divider: "Divider",
    note: "Link a note",
    record: "Mention a record",
}

/** The block menu: each entry replaces the typed "/query" with its block (or opens the notes or records picker). */
export const blockItems = (labels: BlockMenuLabels): PickerItem[] => {
    const entry = (glyph: BlockGlyph, apply: (editor: Editor, range: Range) => void): PickerItem => ({ id: glyph, glyph, label: labels[glyph] ?? BLOCK_WORDS[glyph], apply })
    const start = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range)
    return [
        entry("h1", (editor, range) => start(editor, range).setNode("heading", { level: 1 }).run()),
        entry("h2", (editor, range) => start(editor, range).setNode("heading", { level: 2 }).run()),
        entry("h3", (editor, range) => start(editor, range).setNode("heading", { level: 3 }).run()),
        entry("bullet", (editor, range) => start(editor, range).toggleBulletList().run()),
        entry("numbered", (editor, range) => start(editor, range).toggleOrderedList().run()),
        entry("check", (editor, range) => start(editor, range).toggleTaskList().run()),
        entry("table", (editor, range) => start(editor, range).insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()),
        entry("quote", (editor, range) => start(editor, range).toggleBlockquote().run()),
        entry("divider", (editor, range) => start(editor, range).setHorizontalRule().run()),
        // the two pickers open on their own trigger, typed for the person
        entry("note", (editor, range) => start(editor, range).insertContent("[[").run()),
        entry("record", (editor, range) => {
            const before = editor.state.doc.textBetween(Math.max(0, range.from - 1), range.from)
            start(editor, range).insertContent(before === "" || /\s/u.test(before) ? "@" : " @").run()
        }),
    ]
}

/** What the pickers read when they open: the app's searches and words, through a holder so the editor is built once. */
export type PickerConfig = {
    readonly store: PickerStore
    readonly sources: () => NoteEditorSources
    readonly blockLabels: () => BlockMenuLabels
}

/** The typed query of a range (the trigger dropped). */
const queryOf = (state: EditorState, range: Range, trigger: string): string => state.doc.textBetween(range.from, range.to).slice(trigger.length)

/** The renderer every picker shares: it mounts one element at the caret and drives the store; the React part draws into the element. */
const renderer = (kind: PickerKind, store: PickerStore) => (): ReturnType<NonNullable<SuggestionOptions<PickerItem, PickerItem>["render"]>> => {
    let unmount: (() => void) | undefined
    let element: HTMLElement | undefined
    const show = (props: SuggestionProps<PickerItem, PickerItem>) => {
        if (element === undefined) return
        const now = store.get()
        const keep = now !== null && now.kind === kind ? Math.min(now.active, Math.max(props.items.length - 1, 0)) : 0
        store.set({ kind, items: props.items, loading: props.loading, active: keep, element, pick: (item) => props.command(item) })
    }
    return {
        onStart: (props) => {
            element = document.createElement("div")
            element.className = "starci-rich-note-picker"
            element.setAttribute("data-picker", kind)
            unmount = props.mount(element)
            show(props)
        },
        onUpdate: (props) => show(props),
        onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            const now = store.get()
            if (now === null || now.kind !== kind) return false
            if (event.key === "Escape") return true
            if (event.key === "ArrowDown") {
                store.move(1)
                return true
            }
            if (event.key === "ArrowUp") {
                store.move(-1)
                return true
            }
            if (event.key === "Enter" || event.key === "Tab") {
                const item = now.items[now.active]
                if (item === undefined) return event.key === "Tab"
                now.pick(item)
                return true
            }
            return false
        },
        onExit: () => {
            unmount?.()
            unmount = undefined
            element = undefined
            if (store.get()?.kind === kind) store.set(null)
        },
    }
}

/** The four suggestions, as one extension. `config` is read on every keystroke, so new sources and words apply at once. */
export const NotePickers = Extension.create<{ config: PickerConfig | null }>({
    name: "notePickers",
    addOptions: () => ({ config: null }),
    addProseMirrorPlugins() {
        const config = this.options.config
        if (config === null) return []
        const { store } = config
        const editor = this.editor
        const common = {
            editor,
            command: ({ editor: target, range, props }: { editor: Editor; range: Range; props: PickerItem }) => props.apply(target, range),
            decorationClass: "starci-rich-note-query",
            container: ".grammar-common-root",
            placement: "bottom-start" as const,
        }
        return [
            Suggestion<PickerItem, PickerItem>({
                ...common,
                pluginKey: new PluginKey("noteLinkPicker"),
                char: "[[",
                allowSpaces: true,
                allowedPrefixes: null,
                allow: ({ state, range }) => {
                    const query = queryOf(state, range, "[[")
                    return !query.startsWith("doc:") && !query.includes("]") && query.length <= 60
                },
                items: async ({ query }) => {
                    const notes = config.sources().notes
                    if (notes === undefined) return []
                    return (await notes(query)).map((note) => ({
                        id: note.id,
                        label: note.label,
                        ...(note.hint === undefined ? {} : { hint: note.hint }),
                        apply: (target: Editor, range: Range) => {
                            // a "]]" the text already holds after the query is taken in too
                            const after = target.state.doc.textBetween(range.to, Math.min(range.to + 2, target.state.doc.content.size))
                            target.chain().focus().insertContentAt({ from: range.from, to: after === "]]" ? range.to + 2 : range.to }, [{ type: "noteLink", attrs: { id: note.id, title: null, label: cleanLinkLabel(note.label) } }, { type: "text", text: " " }]).run()
                        },
                    }))
                },
                render: renderer("notes", store),
            }),
            Suggestion<PickerItem, PickerItem>({
                ...common,
                pluginKey: new PluginKey("noteRecordPicker"),
                char: "@",
                allowSpaces: true,
                allowedPrefixes: [" ", "("],
                allow: ({ state, range }) => {
                    const query = queryOf(state, range, "@")
                    return !query.startsWith(" ") && !query.startsWith("[") && query.length <= 40
                },
                items: async ({ query }) => {
                    const records = config.sources().records
                    if (records === undefined) return []
                    return (await records(query)).map((record) => ({
                        id: `${record.typeKey}/${record.id}`,
                        label: record.label,
                        ...(record.hint === undefined ? {} : { hint: record.hint }),
                        apply: (target: Editor, range: Range) =>
                            target.chain().focus().insertContentAt(range, [{ type: "recordMention", attrs: { typeKey: record.typeKey, id: record.id, label: cleanLinkLabel(record.label) } }, { type: "text", text: " " }]).run(),
                    }))
                },
                render: renderer("records", store),
            }),
            Suggestion<PickerItem, PickerItem>({
                ...common,
                pluginKey: new PluginKey("noteTagPicker"),
                char: "#",
                allowedPrefixes: [" ", "("],
                // "#" alone may open a heading: tags are offered once a letter follows it
                allow: ({ state, range }) => queryOf(state, range, "#").length > 0,
                items: async ({ query }) => {
                    const tags = config.sources().tags
                    if (tags === undefined) return []
                    return (await tags(query)).map((tag) => {
                        const name = tag.replace(/^#/u, "").replace(/\s+/gu, "-")
                        return { id: name, label: name, apply: (target: Editor, range: Range) => target.chain().focus().insertContentAt(range, [{ type: "noteTag", attrs: { tag: name } }, { type: "text", text: " " }]).run() }
                    })
                },
                render: renderer("tags", store),
            }),
            Suggestion<PickerItem, PickerItem>({
                ...common,
                pluginKey: new PluginKey("noteBlockMenu"),
                char: "/",
                allowedPrefixes: [" "],
                allow: ({ state, range }) => {
                    const $from = state.doc.resolve(range.from)
                    return $from.parent.type.name !== "codeBlock"
                },
                items: ({ query }) => {
                    const words = foldWords(query)
                    return blockItems(config.blockLabels()).filter((item) => words === "" || foldWords(item.label).includes(words) || item.id.includes(words))
                },
                render: renderer("blocks", store),
            }),
        ]
    },
})
