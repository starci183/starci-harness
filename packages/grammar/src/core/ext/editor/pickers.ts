import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete"
import type { EditorView } from "@codemirror/view"
import { formatDocumentLink, formatRecordLink, formatTag } from "./links.js"

/** Where the pickers find what they offer: the app's searches, each given what was typed after its trigger. */
export type NoteEditorSources = {
    /** After `[[`: the notes whose title matches. The pick inserts `[[doc:<id>|<label>]]`. */
    readonly notes?: (query: string) => Promise<ReadonlyArray<{ readonly id: string; readonly label: string; readonly hint?: string }>>
    /** After `@`: the records whose name matches. The pick inserts `@[record:<typeKey>/<id>|<label>]`. */
    readonly records?: (query: string) => Promise<ReadonlyArray<{ readonly typeKey: string; readonly id: string; readonly label: string; readonly hint?: string }>>
    /** After `#`: the tags that match. The pick inserts `#tag`. */
    readonly tags?: (query: string) => Promise<ReadonlyArray<string>>
}

/** The words a picker shows when its search finds nothing. */
export type NoteEditorPickerLabels = {
    readonly notesEmpty?: string
    readonly recordsEmpty?: string
    readonly tagsEmpty?: string
}

/** Replaces the typed trigger and query with the link; a "]]" the editor already holds after the cursor is taken in too. */
const insert = (text: string) => (view: EditorView, _completion: Completion, from: number, to: number): void => {
    const end = view.state.sliceDoc(to, to + 2) === "]]" && text.endsWith("]]") ? to + 2 : to
    view.dispatch({ changes: { from, to: end, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.complete" })
}

/** An option that only says the search found nothing; choosing it does nothing. */
const emptyOption = (label: string | undefined): Completion[] => (label === undefined ? [] : [{ label, type: "empty", apply: () => undefined, boost: -99 }])

const NOTE_TRIGGER = /\[\[([^[\]|\n]*)$/u
const RECORD_TRIGGER = /(^|[\s(])@([^\s@[\]()][^@[\]\n]{0,40})?$/u
const TAG_TRIGGER = /(^|[\s(])#([\p{L}\p{N}_/-]*)$/u

/**
 * The completion source of a note: `[[` searches notes, `@` (at a word's start) records, `#` (at a word's start, not a heading's "# ") tags.
 * The app searches; the editor never filters what it is given.
 */
export const pickerSource =
    (sources: () => NoteEditorSources, labels: () => NoteEditorPickerLabels) =>
    async (context: CompletionContext): Promise<CompletionResult | null> => {
        const line = context.state.doc.lineAt(context.pos)
        const before = line.text.slice(0, context.pos - line.from)
        const { notes, records, tags } = sources()
        const words = labels()

        const note = NOTE_TRIGGER.exec(before)
        if (note !== null && notes !== undefined) {
            const query = note[1] ?? ""
            if (query.startsWith("doc:")) return null
            const found = await notes(query)
            if (context.aborted) return null
            const options: Completion[] = found.map((item) => ({ label: item.label, ...(item.hint === undefined ? {} : { detail: item.hint }), type: "note", apply: insert(formatDocumentLink(item.id, item.label)) }))
            return { from: context.pos - query.length - 2, to: context.pos, options: options.length === 0 ? emptyOption(words.notesEmpty) : options, filter: false }
        }

        const record = RECORD_TRIGGER.exec(before)
        if (record !== null && records !== undefined) {
            const query = record[2] ?? ""
            const found = await records(query)
            if (context.aborted) return null
            const options: Completion[] = found.map((item) => ({ label: item.label, ...(item.hint === undefined ? {} : { detail: item.hint }), type: "record", apply: insert(formatRecordLink(item.typeKey, item.id, item.label)) }))
            return { from: context.pos - query.length - 1, to: context.pos, options: options.length === 0 ? emptyOption(words.recordsEmpty) : options, filter: false }
        }

        const tag = TAG_TRIGGER.exec(before)
        if (tag !== null && tags !== undefined) {
            const query = tag[2] ?? ""
            // "#" alone at a line's start may open a heading: offer tags only once a letter follows it.
            if (query === "" && (tag.index ?? 0) === 0 && (tag[1] ?? "") === "") return null
            const found = await tags(query)
            if (context.aborted) return null
            const options: Completion[] = found.map((name) => ({ label: formatTag(name), type: "tag", apply: insert(formatTag(name)) }))
            return { from: context.pos - query.length - 1, to: context.pos, options: options.length === 0 ? emptyOption(words.tagsEmpty) : options, filter: false }
        }
        return null
    }
