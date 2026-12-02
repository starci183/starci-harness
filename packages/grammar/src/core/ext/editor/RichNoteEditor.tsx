"use client"

import { Extension, type Editor, type JSONContent } from "@tiptap/core"
import { Placeholder } from "@tiptap/extensions"
import { TextSelection } from "@tiptap/pm/state"
import { EditorContent, useEditor, useEditorState } from "@tiptap/react"
import { BubbleMenu } from "@tiptap/react/menus"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactElement } from "react"
import { createPortal } from "react-dom"
import { ListBox, type ListBoxItem } from "../../branch/ListBox/index.js"
import { Input } from "../../branch/Input/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import {
    TablerBold,
    TablerCheck,
    TablerDatabase,
    TablerFileText,
    TablerH1,
    TablerH2,
    TablerH3,
    TablerHash,
    TablerItalic,
    TablerLink,
    TablerList,
    TablerListCheck,
    TablerListNumbers,
    TablerQuote,
    TablerSeparatorHorizontal,
    TablerTable,
    TablerX,
} from "../../leaf/Icon/tabler.js"
import { resolveOverlayContainer } from "../../overlayScope.js"
import type { NoteLinkTarget } from "./links.js"
import { NoteDecorations, REFRESH_NOTE_DECORATIONS } from "./noteDecorations.js"
import { countNoteWords, noteLineTarget, parseNoteMarkdown, serializeNoteMarkdown } from "./noteMarkdown.js"
import { NotePickers, PickerStore, type BlockGlyph, type BlockMenuLabels, type PickerItem, type PickerKind, type PickerState } from "./notePickers.js"
import type { NoteEditorPickerLabels, NoteEditorSources } from "./pickers.js"
import { noteExtensions } from "./noteSchema.js"

/** The words of the rich editor, in the app's language; each has an English default. */
export type RichNoteEditorLabels = NoteEditorPickerLabels & {
    /** The editor's accessible name ("Nội dung ghi chú"). */
    readonly editor?: string
    /** The format menu over a selection and its actions. */
    readonly formatMenu?: string
    readonly bold?: string
    readonly italic?: string
    readonly heading?: string
    readonly bulletList?: string
    readonly link?: string
    /** The link field's label and its two actions. */
    readonly linkUrl?: string
    readonly linkApply?: string
    readonly linkRemove?: string
    /** The accessible names of the four pickers' lists. */
    readonly notesPicker?: string
    readonly recordsPicker?: string
    readonly tagsPicker?: string
    readonly blocksPicker?: string
    /** The block menu's entries ("/"). */
    readonly blocks?: BlockMenuLabels
    readonly blocksEmpty?: string
}

/** A line to bring into view: `line` is 1-based in the markdown `value`; a new `key` reveals again. */
export type RichNoteEditorReveal = { readonly line: number; readonly key: number }

export type RichNoteEditorProps = {
    /** The note's markdown, with the vault's link forms. Storage stays markdown: every change comes back as markdown (`onChange`). */
    readonly value: string
    /** Every change the person makes, as the note's markdown. A new `value` from outside never comes back here. */
    readonly onChange?: (markdown: string) => void
    /** Ctrl S (Command S on a Mac). */
    readonly onSave?: () => void
    /** A chip was pressed: a note (by id or by title) or a record. */
    readonly onOpenLink?: (target: NoteLinkTarget) => void
    /** True when a title link (`[[Some title]]`) names a note that exists; a missing one is a dashed neutral chip. Without it every title link reads as found. */
    readonly resolveTitle?: (title: string) => boolean
    /** The pickers' searches: `[[` notes, `@` records, `#` tags. */
    readonly sources?: NoteEditorSources
    readonly labels?: RichNoteEditorLabels
    readonly readOnly?: boolean
    /** The words an empty note shows. */
    readonly placeholder?: string
    /** Focus the editor when it mounts. */
    readonly autoFocus?: boolean
    /**
     * Bring a line into view (an outline heading, a passage, a backlink's line): whenever `key` changes, the block that markdown line falls
     * in (a list's item when it falls in a list) is scrolled near the top of the editor's own scroller, the caret put at its start and the
     * focus given. A line past the end goes to the last block.
     */
    readonly reveal?: RichNoteEditorReveal
    /** The note's word count, on mount and after every change (the status bar's "N từ"). */
    readonly onWordCount?: (words: number) => void
}

const BLOCK_GLYPHS: Readonly<Record<BlockGlyph, IconSource>> = {
    h1: TablerH1,
    h2: TablerH2,
    h3: TablerH3,
    bullet: TablerList,
    numbered: TablerListNumbers,
    check: TablerListCheck,
    table: TablerTable,
    quote: TablerQuote,
    divider: TablerSeparatorHorizontal,
    note: TablerFileText,
    record: TablerDatabase,
}

const PICKER_GLYPHS: Readonly<Record<Exclude<PickerKind, "blocks">, IconSource>> = { notes: TablerFileText, records: TablerDatabase, tags: TablerHash }

/** The words of the whole document as the status bar counts them, a chip by its label. */
const wordsOf = (editor: Editor): number =>
    countNoteWords(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", (leaf) => (leaf.type.spec.leafText?.(leaf) ?? (leaf.isText ? leaf.text ?? "" : leaf.textContent)) || " "))

/** The scroller the editor content stands in: the nearest ancestor that scrolls. */
const scrollerOf = (element: HTMLElement): HTMLElement | null => element.closest<HTMLElement>("[data-rich-note-scroller]")

/** The top-level block (or list item) a markdown line falls in, scrolled near the top of the scroller, the caret at its start. */
const revealLine = (editor: Editor, line: number): void => {
    const { doc } = editor.state
    if (doc.childCount === 0) return
    const target = noteLineTarget(editor.getJSON(), Number.isNaN(line) ? 1 : Math.max(1, Math.trunc(line)))
    const index = Math.min(target.block, doc.childCount - 1)
    let pos = 0
    for (let child = 0; child < index; child += 1) pos += doc.child(child).nodeSize
    const block = doc.child(index)
    if (target.item !== null && target.item < block.childCount) {
        pos += 1
        for (let child = 0; child < target.item; child += 1) pos += block.child(child).nodeSize
    }
    const selection = TextSelection.near(doc.resolve(Math.min(pos + 1, doc.content.size)))
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    editor.view.focus()
    const element = editor.view.nodeDOM(pos)
    const dom = element instanceof HTMLElement ? element : editor.view.domAtPos(selection.from).node.parentElement
    const scroller = scrollerOf(editor.view.dom)
    if (dom === null || scroller === null) return
    const margin = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0
    scroller.scrollTo({ top: dom.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - margin })
}

/** The keys of a note: Ctrl S saves; Shift Enter breaks the line inside a paragraph (markdown keeps it as a line break). */
const NoteKeys = Extension.create<{ onSave: () => void }>({
    name: "noteKeys",
    addOptions: () => ({ onSave: () => undefined }),
    addKeyboardShortcuts() {
        return {
            "Mod-s": () => {
                this.options.onSave()
                return true
            },
            "Shift-Enter": ({ editor }) => {
                const { $from, empty } = editor.state.selection
                if (!empty || $from.parent.type.name !== "paragraph") return false
                editor.view.dispatch(editor.state.tr.insertText("\n"))
                return true
            },
        }
    },
})

/** The open picker's list, drawn into the element the suggestion keeps at the caret. */
const PickerPanel = ({ state, labels }: { readonly state: NonNullable<PickerState>; readonly labels: RichNoteEditorLabels }): ReactElement => {
    const list = useRef<HTMLDivElement>(null)
    const active = state.items[state.active]
    useEffect(() => {
        if (active === undefined) return
        list.current?.querySelector(`[data-key="${CSS.escape(active.id)}"]`)?.scrollIntoView({ block: "nearest" })
    }, [active])
    const name = state.kind === "notes" ? labels.notesPicker ?? "Notes" : state.kind === "records" ? labels.recordsPicker ?? "Records" : state.kind === "tags" ? labels.tagsPicker ?? "Tags" : labels.blocksPicker ?? "Blocks"
    const empty = state.kind === "notes" ? labels.notesEmpty : state.kind === "records" ? labels.recordsEmpty : state.kind === "tags" ? labels.tagsEmpty : labels.blocksEmpty
    const items: ListBoxItem[] = state.items.map((item: PickerItem) => {
        const source = state.kind === "blocks" ? BLOCK_GLYPHS[item.glyph ?? "note"] : PICKER_GLYPHS[state.kind]
        return { id: item.id, label: item.label, ...(item.hint === undefined ? {} : { description: item.hint }), labelLeading: <Icon source={source} usage="text" /> }
    })
    if (state.items.length === 0 && !state.loading && empty === undefined) return <></>
    return (
        // the caret stays in the editor: a press on a row picks it without taking the focus first
        <div ref={list} className="starci-rich-note-picker-panel" data-kind={state.kind} onMouseDown={(event) => event.preventDefault()}>
            <ListBox
                label={name}
                items={items}
                size="md"
                descriptionLines={1}
                selectionMode="single"
                selectionIndicator="none"
                selectedIds={active === undefined ? [] : [active.id]}
                onSelectionChange={(ids) => {
                    const picked = state.items.find((item) => item.id === ids[0]) ?? active
                    if (picked !== undefined) state.pick(picked)
                }}
                isLoading={state.loading && state.items.length === 0}
                emptyContent={empty}
            />
        </div>
    )
}

/** The format menu over a text selection: bold, italic, heading, bulleted list, link (a field for the address). */
const FormatMenu = ({ editor, labels }: { readonly editor: Editor; readonly labels: RichNoteEditorLabels }): ReactElement => {
    const marks = useEditorState({
        editor,
        selector: ({ editor: now }) => ({
            bold: now.isActive("bold"),
            italic: now.isActive("italic"),
            heading: now.isActive("heading"),
            bullet: now.isActive("bulletList"),
            link: now.isActive("link"),
            href: (now.getAttributes("link")["href"] as string | undefined) ?? "",
        }),
    })
    const [linking, setLinking] = useState(false)
    const [address, setAddress] = useState("")
    const applyLink = () => {
        const href = address.trim()
        const chain = editor.chain().focus().extendMarkRange("link")
        if (href === "") chain.unsetLink().run()
        else chain.setLink({ href: /^[a-z][\w+.-]*:|^\//iu.test(href) ? href : `https://${href}` }).run()
        setLinking(false)
    }
    return (
        <BubbleMenu
            editor={editor}
            className="starci-rich-note-format"
            appendTo={() => (resolveOverlayContainer(editor.view.dom) as HTMLElement | null) ?? document.body}
            options={{ strategy: "fixed", placement: "top-start", offset: 8, flip: true, shift: { padding: 8 } }}
            shouldShow={({ editor: now, state }) => now.isEditable && state.selection instanceof TextSelection && !state.selection.empty && !now.isActive("codeBlock")}
        >
            {linking ? (
                <form
                    className="starci-rich-note-format-link"
                    onSubmit={(event: FormEvent) => {
                        event.preventDefault()
                        applyLink()
                    }}
                >
                    <Input id="starci-rich-note-link" name="href" label={labels.linkUrl ?? "Link address"} isLabelHidden kind="text" placeholder="https://" value={address} onValueChange={setAddress} autoFocus />
                    <IconButton label={labels.linkApply ?? "Apply link"} source={TablerCheck} variant="primary" onPress={applyLink} />
                    {marks?.link === true ? (
                        <IconButton
                            label={labels.linkRemove ?? "Remove link"}
                            source={TablerX}
                            onPress={() => {
                                editor.chain().focus().extendMarkRange("link").unsetLink().run()
                                setLinking(false)
                            }}
                        />
                    ) : null}
                </form>
            ) : (
                <div role="toolbar" aria-label={labels.formatMenu ?? "Format"} className="starci-rich-note-format-row">
                    <IconButton label={labels.bold ?? "Bold"} source={TablerBold} isActive={marks?.bold === true} onPress={() => editor.chain().focus().toggleBold().run()} />
                    <IconButton label={labels.italic ?? "Italic"} source={TablerItalic} isActive={marks?.italic === true} onPress={() => editor.chain().focus().toggleItalic().run()} />
                    <IconButton label={labels.heading ?? "Heading"} source={TablerH2} isActive={marks?.heading === true} onPress={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
                    <IconButton label={labels.bulletList ?? "Bulleted list"} source={TablerList} isActive={marks?.bullet === true} onPress={() => editor.chain().focus().toggleBulletList().run()} />
                    <IconButton
                        label={labels.link ?? "Link"}
                        source={TablerLink}
                        isActive={marks?.link === true}
                        onPress={() => {
                            setAddress(marks?.href ?? "")
                            setLinking(true)
                        }}
                    />
                </div>
            )}
        </BubbleMenu>
    )
}

/**
 * EXT (editor) - `RichNoteEditor` (0.64.50): the rich editor of a vault note, built on Tiptap (MIT packages only): it reads and writes
 * MARKDOWN (`value`, `onChange`) and shows the note the way a word processor does, with no markdown syntax on screen. Headings, bold,
 * italic, strike, inline code, links, bulleted, numbered and check lists, quotes and callouts, code blocks, dividers, tables and the
 * front matter's properties. The vault's links are chips: a note in the accent soft pair, a record in the success soft pair, a title no
 * note has dashed and neutral; a tag a tag chip. A selection opens the format menu (bold, italic, heading, bulleted list, link); "/" opens
 * the block menu; `[[`, `@` and `#` open the pickers of notes, records and tags, each searched by the app (`sources`). A press on a chip
 * opens its target (`onOpenLink`); Ctrl S saves (`onSave`). `reveal` brings a markdown line into view. The editor fills the pane it stands
 * in and scrolls inside itself (`flex: 1; min-height: 0`), so the page never scrolls. Composition input (Vietnamese Telex and VNI, CJK)
 * is ProseMirror's own: a picker never opens or picks mid-composition.
 * Contract: A11Y-2 (the editor and every menu named), FOCUS-2 (the pickers' rows keep the caret in the text), DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY
 * (Tiptap only inside this ext).
 */
export const RichNoteEditor = ({ value, onChange, onSave, onOpenLink, resolveTitle, sources, labels = {}, readOnly = false, placeholder, autoFocus = false, reveal, onWordCount }: RichNoteEditorProps): ReactElement => {
    const latest = useRef({ onChange, onSave, onOpenLink, resolveTitle, sources, labels, placeholder, onWordCount })
    latest.current = { onChange, onSave, onOpenLink, resolveTitle, sources, labels, placeholder, onWordCount }
    // the markdown the editor holds now (what it read, or what it last wrote), and whether it ends with a line break
    const held = useRef({ markdown: value, trailingNewline: value === "" || value.endsWith("\n") })
    const store = useMemo(() => new PickerStore(), [])
    // the document the editor starts from, read once
    const initial = useRef<JSONContent | null>(null)
    if (initial.current === null) initial.current = parseNoteMarkdown(value).doc
    const picker = useSyncExternalStore(store.subscribe, store.get, () => null)

    const extensions = useMemo(
        () => [
            ...noteExtensions(),
            Placeholder.configure({ placeholder: () => latest.current.placeholder ?? "", showOnlyWhenEditable: false }),
            NoteKeys.configure({ onSave: () => latest.current.onSave?.() }),
            NoteDecorations.configure({ resolveTitle: () => latest.current.resolveTitle }),
            NotePickers.configure({ config: { store, sources: () => latest.current.sources ?? {}, blockLabels: () => latest.current.labels.blocks ?? {} } }),
        ],
        [store],
    )

    const editor = useEditor({
        extensions,
        content: initial.current,
        editable: !readOnly,
        autofocus: autoFocus ? "start" : false,
        immediatelyRender: false,
        injectCSS: false,
        editorProps: {
            attributes: { "aria-label": labels.editor ?? "Note", "aria-multiline": "true", role: "textbox", class: "starci-rich-note-content" },
            handleClickOn: (_view, _pos, node, _nodePos, event) => {
                const open = latest.current.onOpenLink
                if (open === undefined || event.button !== 0) return false
                if (node.type.name === "noteLink") {
                    const id = node.attrs["id"] as string | null
                    open(id === null ? { kind: "title", title: (node.attrs["title"] as string | null) ?? "" } : { kind: "document", id })
                    return true
                }
                if (node.type.name === "recordMention") {
                    open({ kind: "record", typeKey: node.attrs["typeKey"] as string, id: node.attrs["id"] as string })
                    return true
                }
                return false
            },
        },
        onCreate: ({ editor: created }) => latest.current.onWordCount?.(wordsOf(created)),
        onUpdate: ({ editor: changed, transaction }) => {
            if (!transaction.docChanged) return
            const markdown = serializeNoteMarkdown(changed.getJSON() as JSONContent, held.current.trailingNewline)
            latest.current.onWordCount?.(wordsOf(changed))
            if (markdown === held.current.markdown) return
            held.current = { ...held.current, markdown }
            latest.current.onChange?.(markdown)
        },
    })

    // A new value from outside (another note opened, a save that reformatted it) replaces the document; the editor's own writing never comes back here.
    useEffect(() => {
        if (editor === null || value === held.current.markdown) return
        const parsed = parseNoteMarkdown(value)
        held.current = { markdown: value, trailingNewline: value === "" || parsed.trailingNewline }
        editor.commands.setContent(parsed.doc, { emitUpdate: false })
        latest.current.onWordCount?.(wordsOf(editor))
    }, [editor, value])
    useEffect(() => {
        editor?.setEditable(!readOnly, false)
    }, [editor, readOnly])
    useEffect(() => {
        editor?.view.dom.setAttribute("aria-label", labels.editor ?? "Note")
    }, [editor, labels.editor])
    // A new resolver redraws the title chips (found or missing).
    useEffect(() => {
        if (editor !== null) editor.view.dispatch(editor.state.tr.setMeta(REFRESH_NOTE_DECORATIONS, true))
    }, [editor, resolveTitle])
    // A reveal: the block of that markdown line near the top, the caret on its start, the focus in. Only a new key reveals.
    useEffect(() => {
        if (editor === null || reveal === undefined) return
        revealLine(editor, reveal.line)
    }, [editor, reveal?.key])

    return (
        <div className="starci-rich-note-editor" data-component="RichNoteEditor" data-contract="A11Y-2 FOCUS-2" data-readonly={readOnly ? "true" : "false"}>
            <div className="starci-rich-note-scroller" data-rich-note-scroller="true">
                <EditorContent editor={editor} className="starci-rich-note-body" />
            </div>
            {editor === null || readOnly ? null : <FormatMenu editor={editor} labels={labels} />}
            {picker === null ? null : createPortal(<PickerPanel state={picker} labels={labels} />, picker.element)}
        </div>
    )
}
