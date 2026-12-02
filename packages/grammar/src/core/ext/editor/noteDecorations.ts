import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { parseCalloutHead } from "./links.js"

/**
 * The marks a rich note draws over its document (0.64.50), never stored: a title link (`[[Some title]]`) no note has is a dashed neutral
 * chip (`data-missing`), and a quote whose first line opens a callout (`> [!tip] Title`) is a tinted box in its tone (`data-callout`).
 * `refreshNoteDecorations` redraws them when the app's `resolveTitle` changes.
 */

/** The callout kinds and their tone; an unknown kind reads as `note` (info). */
const CALLOUT_TONES: Readonly<Record<string, string>> = {
    note: "info",
    info: "info",
    abstract: "info",
    summary: "info",
    todo: "info",
    tip: "success",
    hint: "success",
    success: "success",
    check: "success",
    done: "success",
    question: "warning",
    help: "warning",
    warning: "warning",
    caution: "warning",
    attention: "warning",
    danger: "danger",
    error: "danger",
    failure: "danger",
    bug: "danger",
    quote: "neutral",
    example: "neutral",
}

const KEY = new PluginKey<DecorationSet>("noteDecorations")

/** The meta a transaction carries to redraw the decorations without a change to the text. */
export const REFRESH_NOTE_DECORATIONS = "refreshNoteDecorations"

const build = (doc: ProseMirrorNode, resolveTitle: () => ((title: string) => boolean) | undefined): DecorationSet => {
    const found: Decoration[] = []
    const resolve = resolveTitle()
    doc.descendants((node, pos) => {
        if (node.type.name === "noteLink" && node.attrs["id"] === null && resolve !== undefined) {
            const title = (node.attrs["title"] as string | null) ?? ""
            if (!resolve(title)) found.push(Decoration.node(pos, pos + node.nodeSize, { "data-missing": "true" }))
            return false
        }
        if (node.type.name === "blockquote") {
            const first = node.firstChild
            // one character per position: a chip counts as one, so offsets in this text are offsets in the paragraph
            const text = first === null || !first.isTextblock ? "" : first.textBetween(0, first.content.size, undefined, "￼")
            const line = text.split("\n")[0] ?? ""
            const head = parseCalloutHead(`> ${line}`)
            if (head !== null && first !== null) {
                found.push(Decoration.node(pos, pos + node.nodeSize, { "data-callout": head.kind, "data-tone": CALLOUT_TONES[head.kind] ?? "info" }))
                // the "[!kind]" marker reads as a small label, the rest of the first line as the callout's title
                const start = pos + 2
                const marker = head.headEnd - 2
                found.push(Decoration.inline(start, start + marker, { class: "starci-rich-note-callout-mark" }))
                if (line.length > marker) found.push(Decoration.inline(start + marker, start + line.length, { class: "starci-rich-note-callout-title" }))
            }
        }
        return true
    })
    return DecorationSet.create(doc, found)
}

/** The decorations, as one extension; `resolveTitle` is read through a holder so a new resolver applies on the next refresh. */
export const NoteDecorations = Extension.create<{ resolveTitle: () => ((title: string) => boolean) | undefined }>({
    name: "noteDecorations",
    addOptions: () => ({ resolveTitle: () => undefined }),
    addProseMirrorPlugins() {
        const resolveTitle = this.options.resolveTitle
        return [
            new Plugin<DecorationSet>({
                key: KEY,
                state: {
                    init: (_config, state) => build(state.doc, resolveTitle),
                    apply: (tr, set) => (tr.docChanged || tr.getMeta(REFRESH_NOTE_DECORATIONS) === true ? build(tr.doc, resolveTitle) : set.map(tr.mapping, tr.doc)),
                },
                props: { decorations: (state) => KEY.getState(state) ?? DecorationSet.empty },
            }),
        ]
    },
})
