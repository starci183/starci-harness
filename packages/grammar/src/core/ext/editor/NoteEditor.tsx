"use client"

import { autocompletion, closeCompletion, completionKeymap } from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown"
import { Compartment, EditorState } from "@codemirror/state"
import { EditorView, keymap, placeholder as placeholderText, type ViewUpdate } from "@codemirror/view"
import { useEffect, useRef, type ReactElement } from "react"
import type { NoteLinkTarget } from "./links.js"
import { editorFocus, linkAt, livePreview, previewHandlers, refreshPreview, setEditorFocus, type PreviewHandlers } from "./livePreview.js"
import { pickerSource, type NoteEditorPickerLabels, type NoteEditorSources } from "./pickers.js"

/** The words of the editor, in the app's language. */
export type NoteEditorLabels = NoteEditorPickerLabels & {
    /** The editor's accessible name ("Nội dung ghi chú"). */
    readonly editor?: string
}

export type NoteEditorProps = {
    /** The note's text (markdown with the vault's link forms). */
    readonly value: string
    /** Every change of the text. */
    readonly onChange?: (text: string) => void
    /** Ctrl S (Command S on a Mac). */
    readonly onSave?: () => void
    /** A chip was pressed (or a raw link Ctrl or Command clicked). */
    readonly onOpenLink?: (target: NoteLinkTarget) => void
    /** True when a title link (`[[Some title]]`) names a note that exists; a missing one is a dashed neutral chip. Without it every title link reads as found. */
    readonly resolveTitle?: (title: string) => boolean
    /** The pickers' searches: `[[` notes, `@` records, `#` tags. */
    readonly sources?: NoteEditorSources
    readonly labels?: NoteEditorLabels
    readonly readOnly?: boolean
    /** The words an empty note shows. */
    readonly placeholder?: string
    /** Focus the editor when it mounts. */
    readonly autoFocus?: boolean
}

/**
 * EXT (editor) - `NoteEditor` (0.64.43): the editor of a vault note, CodeMirror 6 with a live preview: the markdown is drawn in place
 * (headings sized, bold, italic, lists, quotes, inline code, links) and its raw syntax shows only on the lines the cursor is on. The vault's
 * links are chips (a note in the accent soft pair, a record in the success soft pair, a title no note has dashed and neutral), a tag a tag
 * chip, a callout (`> [!note] Title`; note, tip, warning, danger and their kin) a tinted box with its glyph, the front matter a table of
 * properties. `[[` opens a picker of notes, `@` of records, `#` of tags, each searched by the app (`sources`). A press on a chip opens its
 * target (`onOpenLink`); Ctrl S saves (`onSave`). Its look is the Grammar's tokens, light and dark.
 * Contract: A11Y-2 (the editor named), DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY (CodeMirror only inside this ext).
 */
export const NoteEditor = ({ value, onChange, onSave, onOpenLink, resolveTitle, sources, labels, readOnly = false, placeholder, autoFocus = false }: NoteEditorProps): ReactElement => {
    const host = useRef<HTMLDivElement>(null)
    const view = useRef<EditorView | null>(null)
    const latest = useRef({ onChange, onSave, sources, labels })
    latest.current = { onChange, onSave, sources, labels }
    const handlers = useRef<{ current: PreviewHandlers }>({ current: { openLink: () => undefined, resolveTitle } })
    handlers.current.current = { openLink: (target) => onOpenLink?.(target), resolveTitle }
    const editable = useRef(new Compartment())
    const hint = useRef(new Compartment())
    const named = useRef(new Compartment())

    useEffect(() => {
        const parent = host.current
        if (parent === null) return undefined
        const created = new EditorView({
            parent,
            state: EditorState.create({
                doc: value,
                extensions: [
                    previewHandlers.of(handlers.current),
                    history(),
                    EditorView.lineWrapping,
                    markdown({ base: markdownLanguage, addKeymap: true }),
                    editorFocus,
                    livePreview,
                    autocompletion({
                        override: [pickerSource(() => latest.current.sources ?? {}, () => latest.current.labels ?? {})],
                        icons: false,
                    }),
                    keymap.of([
                        {
                            key: "Mod-s",
                            preventDefault: true,
                            run: () => {
                                latest.current.onSave?.()
                                return true
                            },
                        },
                        ...completionKeymap,
                        ...markdownKeymap,
                        ...historyKeymap,
                        ...defaultKeymap,
                        indentWithTab,
                    ]),
                    EditorView.updateListener.of((update: ViewUpdate) => {
                        if (update.docChanged) latest.current.onChange?.(update.state.doc.toString())
                    }),
                    EditorView.domEventHandlers({
                        mousedown: (event, editor) => {
                            if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false
                            const pos = editor.posAtCoords({ x: event.clientX, y: event.clientY })
                            const link = pos === null ? undefined : linkAt(editor.state, pos)
                            if (link === undefined) return false
                            event.preventDefault()
                            editor.state.facet(previewHandlers).current.openLink(link.kind === "document" ? { kind: "document", id: link.id } : link.kind === "record" ? { kind: "record", typeKey: link.typeKey, id: link.id } : { kind: "title", title: link.title })
                            return true
                        },
                        focus: (_event, editor) => {
                            editor.dispatch({ effects: setEditorFocus.of(true) })
                            return false
                        },
                        blur: (_event, editor) => {
                            closeCompletion(editor)
                            editor.dispatch({ effects: setEditorFocus.of(false) })
                            return false
                        },
                    }),
                    editable.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
                    hint.current.of(placeholder === undefined ? [] : placeholderText(placeholder)),
                    named.current.of(EditorView.contentAttributes.of({ "aria-label": labels?.editor ?? "Note", "aria-multiline": "true" })),
                ],
            }),
        })
        view.current = created
        if (autoFocus) created.focus()
        return () => {
            created.destroy()
            view.current = null
        }
        // The editor is built once; the props reach it through the refs above and the effects below.
    }, [])

    // A new value from outside (another note opened, a save that reformatted it) replaces the text; the editor's own typing never comes back here.
    useEffect(() => {
        const editor = view.current
        if (editor === null) return
        const now = editor.state.doc.toString()
        if (now === value) return
        const head = Math.min(editor.state.selection.main.head, value.length)
        editor.dispatch({ changes: { from: 0, to: now.length, insert: value }, selection: { anchor: head } })
    }, [value])
    useEffect(() => {
        view.current?.dispatch({ effects: editable.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) })
    }, [readOnly])
    useEffect(() => {
        view.current?.dispatch({ effects: hint.current.reconfigure(placeholder === undefined ? [] : placeholderText(placeholder)) })
    }, [placeholder])
    useEffect(() => {
        view.current?.dispatch({ effects: named.current.reconfigure(EditorView.contentAttributes.of({ "aria-label": labels?.editor ?? "Note", "aria-multiline": "true" })) })
    }, [labels?.editor])
    // A new resolver redraws the title chips (found or missing).
    useEffect(() => {
        view.current?.dispatch({ effects: refreshPreview.of(null) })
    }, [resolveTitle])

    return <div ref={host} className="starci-note-editor" data-component="NoteEditor" data-contract="A11Y-2" data-readonly={readOnly ? "true" : "false"} />
}
