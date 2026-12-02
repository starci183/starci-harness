import { syntaxTree } from "@codemirror/language"
import { Facet, StateEffect, StateField, type EditorState, type Range, type Text } from "@codemirror/state"
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view"
import { TablerAlertCircle, TablerAlertTriangle, TablerBulb, TablerCircleCheck, TablerDatabase, TablerFileText, TablerInfoCircle, TablerQuote } from "../../leaf/Icon/tabler.js"
import { linkTarget, parseCalloutHead, parseFrontmatter, parseNoteLinks, parseNoteTags, type NoteLink, type NoteLinkTarget } from "./links.js"

/**
 * The live preview of a vault note (0.64.43): the markdown is drawn in place and its raw syntax shows only on the lines the cursor is on.
 * Headings sized, bold, italic, struck, inline code, links, quotes, bullets and task boxes, rules; the vault's links as chips; tags as tag
 * chips; callouts as tinted boxes with their glyph; the front matter as a table of properties. One state field computes it all from the
 * syntax tree and the text, so block widgets (the properties table) are allowed and the parser's progress redraws it.
 */

/** What the preview calls out to: the app's callbacks, read through a stable holder so the editor is built once. */
export type PreviewHandlers = {
    readonly openLink: (target: NoteLinkTarget) => void
    /** True when a title link names a note that exists; a missing one draws a dashed neutral chip. */
    readonly resolveTitle: ((title: string) => boolean) | undefined
}

export const previewHandlers = Facet.define<{ readonly current: PreviewHandlers }, { readonly current: PreviewHandlers }>({
    combine: (values) => values[0] ?? { current: { openLink: () => undefined, resolveTitle: undefined } },
})

/** Redraws the preview without a change to the text (the app's `resolveTitle` changed). */
export const refreshPreview = StateEffect.define<null>()

/** The editor gained or lost the focus: an editor without the focus draws every line as preview, the cursor's line included. */
export const setEditorFocus = StateEffect.define<boolean>()

export const editorFocus = StateField.define<boolean>({
    create: () => false,
    update: (focused, tr) => tr.effects.reduce((now, effect) => (effect.is(setEditorFocus) ? effect.value : now), focused),
})

const SVG = "http://www.w3.org/2000/svg"

/** A Tabler glyph as DOM, for a widget that draws outside React; its size and stroke come from the stylesheet. */
const glyph = (paths: readonly string[]): SVGSVGElement => {
    const svg = document.createElementNS(SVG, "svg")
    svg.setAttribute("viewBox", "0 0 24 24")
    svg.setAttribute("fill", "none")
    svg.setAttribute("stroke", "currentColor")
    svg.setAttribute("stroke-linecap", "round")
    svg.setAttribute("stroke-linejoin", "round")
    svg.setAttribute("aria-hidden", "true")
    svg.setAttribute("class", "cm-np-glyph")
    for (const d of paths) {
        const path = document.createElementNS(SVG, "path")
        path.setAttribute("d", d)
        svg.append(path)
    }
    return svg
}

/** The callout kinds a note may open, their tone and glyph; an unknown kind reads as `note`. */
const CALLOUTS: Readonly<Record<string, { readonly tone: string; readonly paths: readonly string[] }>> = {
    note: { tone: "info", paths: TablerInfoCircle.paths },
    info: { tone: "info", paths: TablerInfoCircle.paths },
    abstract: { tone: "info", paths: TablerFileText.paths },
    summary: { tone: "info", paths: TablerFileText.paths },
    tip: { tone: "success", paths: TablerBulb.paths },
    hint: { tone: "success", paths: TablerBulb.paths },
    success: { tone: "success", paths: TablerCircleCheck.paths },
    check: { tone: "success", paths: TablerCircleCheck.paths },
    done: { tone: "success", paths: TablerCircleCheck.paths },
    question: { tone: "warning", paths: TablerAlertCircle.paths },
    warning: { tone: "warning", paths: TablerAlertTriangle.paths },
    caution: { tone: "warning", paths: TablerAlertTriangle.paths },
    attention: { tone: "warning", paths: TablerAlertTriangle.paths },
    danger: { tone: "danger", paths: TablerAlertCircle.paths },
    error: { tone: "danger", paths: TablerAlertCircle.paths },
    failure: { tone: "danger", paths: TablerAlertCircle.paths },
    bug: { tone: "danger", paths: TablerAlertCircle.paths },
    quote: { tone: "neutral", paths: TablerQuote.paths },
}
const calloutOf = (kind: string): { readonly tone: string; readonly paths: readonly string[] } => CALLOUTS[kind] ?? { tone: "info", paths: TablerInfoCircle.paths }

/** A link drawn as a chip: accent soft for a note, success soft for a record, dashed neutral for a title no note has. */
class ChipWidget extends WidgetType {
    constructor(
        readonly link: NoteLink,
        readonly missing: boolean,
    ) {
        super()
    }

    override eq(other: ChipWidget): boolean {
        return other.link.kind === this.link.kind && other.link.label === this.link.label && other.missing === this.missing && JSON.stringify(linkTarget(other.link)) === JSON.stringify(linkTarget(this.link))
    }

    override toDOM(view: EditorView): HTMLElement {
        const chip = document.createElement("span")
        chip.className = "cm-np-chip"
        chip.dataset["kind"] = this.link.kind === "record" ? "record" : "note"
        if (this.missing) chip.dataset["missing"] = "true"
        chip.setAttribute("role", "link")
        chip.append(glyph(this.link.kind === "record" ? TablerDatabase.paths : TablerFileText.paths))
        const words = document.createElement("span")
        words.className = "cm-np-chip-label"
        words.textContent = this.link.label
        chip.append(words)
        const target = linkTarget(this.link)
        chip.addEventListener("mousedown", (event) => {
            if (event.button !== 0) return
            event.preventDefault()
            view.state.facet(previewHandlers).current.openLink(target)
        })
        return chip
    }

    override ignoreEvent(): boolean {
        return true
    }
}

/** A bullet list's mark, drawn as a dot. */
class BulletWidget extends WidgetType {
    override eq(): boolean {
        return true
    }

    override toDOM(): HTMLElement {
        const dot = document.createElement("span")
        dot.className = "cm-np-bullet"
        dot.setAttribute("aria-hidden", "true")
        return dot
    }
}

/** A task's box: a press toggles `[ ]` and `[x]` in the text. */
class TaskWidget extends WidgetType {
    constructor(
        readonly checked: boolean,
        readonly at: number,
    ) {
        super()
    }

    override eq(other: TaskWidget): boolean {
        return other.checked === this.checked && other.at === this.at
    }

    override toDOM(view: EditorView): HTMLElement {
        const box = document.createElement("input")
        box.type = "checkbox"
        box.className = "cm-np-task"
        box.checked = this.checked
        box.addEventListener("mousedown", (event) => {
            event.preventDefault()
            if (view.state.readOnly) return
            view.dispatch({ changes: { from: this.at + 1, to: this.at + 2, insert: this.checked ? " " : "x" } })
        })
        return box
    }

    override ignoreEvent(): boolean {
        return true
    }
}

/** A thematic break, drawn as a hairline. */
class RuleWidget extends WidgetType {
    override eq(): boolean {
        return true
    }

    override toDOM(): HTMLElement {
        const rule = document.createElement("span")
        rule.className = "cm-np-rule"
        return rule
    }
}

/** A callout's head: its glyph and, when the line names none, the kind as its title. */
class CalloutHeadWidget extends WidgetType {
    constructor(
        readonly kind: string,
        readonly title: string,
    ) {
        super()
    }

    override eq(other: CalloutHeadWidget): boolean {
        return other.kind === this.kind && other.title === this.title
    }

    override toDOM(): HTMLElement {
        const head = document.createElement("span")
        head.className = "cm-np-callout-glyph"
        head.append(glyph(calloutOf(this.kind).paths))
        if (this.title !== "") {
            const words = document.createElement("span")
            words.className = "cm-np-callout-title"
            words.textContent = this.title
            head.append(words)
        }
        return head
    }
}

/** The front matter as a table of properties, drawn while the cursor is outside it. */
class PropertiesWidget extends WidgetType {
    constructor(readonly entries: ReadonlyArray<readonly [string, string]>) {
        super()
    }

    override eq(other: PropertiesWidget): boolean {
        return JSON.stringify(other.entries) === JSON.stringify(this.entries)
    }

    override toDOM(): HTMLElement {
        const table = document.createElement("div")
        table.className = "cm-np-properties"
        for (const [key, value] of this.entries) {
            const row = document.createElement("div")
            row.className = "cm-np-property"
            const name = document.createElement("span")
            name.className = "cm-np-property-key"
            name.textContent = key
            const text = document.createElement("span")
            text.className = "cm-np-property-value"
            text.textContent = value
            row.append(name, text)
            table.append(row)
        }
        return table
    }

    override ignoreEvent(): boolean {
        return false
    }
}

const hide = Decoration.replace({})
const lineClass = (className: string) => Decoration.line({ class: className })
const mark = (className: string) => Decoration.mark({ class: className })

/** The line numbers the selection touches: their raw syntax shows. */
const activeLines = (state: EditorState): Set<number> => {
    const lines = new Set<number>()
    if (state.field(editorFocus, false) === false) return lines
    for (const range of state.selection.ranges) {
        const first = state.doc.lineAt(range.from).number
        const last = state.doc.lineAt(range.to).number
        for (let line = first; line <= last; line += 1) lines.add(line)
    }
    return lines
}

const CODE_NODES = new Set(["InlineCode", "FencedCode", "CodeBlock", "CodeText", "URL", "Autolink", "HTMLBlock", "Comment"])

/** True when `pos` stands inside code, a URL or raw HTML, where neither a link nor a tag is read. */
const inCode = (state: EditorState, pos: number): boolean => {
    for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(pos, 1); node !== null; node = node.parent) {
        if (CODE_NODES.has(node.name)) return true
    }
    return false
}

const overlaps = (ranges: ReadonlyArray<readonly [number, number]>, from: number, to: number): boolean => ranges.some(([a, b]) => from < b && to > a)

/** Every decoration of the preview for this state. */
export const buildPreview = (state: EditorState): DecorationSet => {
    const doc: Text = state.doc
    const active = activeLines(state)
    const handlers = state.facet(previewHandlers).current
    const lineDecos: Range<Decoration>[] = []
    const marks: Range<Decoration>[] = []
    const replaced: Array<readonly [number, number]> = []
    const replace = (from: number, to: number, deco: Decoration = hide): void => {
        if (from >= to && !(deco.spec as { widget?: unknown }).widget) return
        if (overlaps(replaced, from, Math.max(to, from + 1))) return
        replaced.push([from, to])
        marks.push(deco.range(from, to))
    }
    const isActive = (pos: number): boolean => active.has(doc.lineAt(pos).number)

    // The front matter: a properties table while the cursor is outside it, its raw lines muted while inside.
    const front = parseFrontmatter(doc.sliceString(0, Math.min(doc.length, 20000)))
    let frontEnd = -1
    if (front !== null) {
        frontEnd = front.to
        let touched = false
        for (let line = 1; line <= front.endLine; line += 1) if (active.has(line)) touched = true
        if (touched) {
            for (let line = 1; line <= front.endLine; line += 1) lineDecos.push(lineClass("cm-np-frontmatter").range(doc.line(line).from))
        } else {
            replaced.push([0, front.to])
            marks.push(Decoration.replace({ widget: new PropertiesWidget(front.entries), block: true }).range(0, front.to))
        }
    }

    // The vault's links: chips off the cursor's lines, the raw form marked on them.
    for (let number = 1; number <= doc.lines; number += 1) {
        const line = doc.line(number)
        if (line.to <= frontEnd) continue
        for (const link of parseNoteLinks(line.text, line.from)) {
            if (inCode(state, link.from)) continue
            if (active.has(number)) {
                marks.push(mark("cm-np-link-raw").range(link.from, link.to))
                replaced.push([link.from, link.to])
            } else {
                const missing = link.kind === "title" && handlers.resolveTitle !== undefined && !handlers.resolveTitle(link.title)
                replace(link.from, link.to, Decoration.replace({ widget: new ChipWidget(link, missing) }))
            }
        }
        for (const tag of parseNoteTags(line.text, line.from)) {
            if (overlaps(replaced, tag.from, tag.to) || inCode(state, tag.from)) continue
            marks.push(mark("cm-np-tag").range(tag.from, tag.to))
        }
    }

    const calloutHeads = new Set<number>()
    syntaxTree(state).iterate({
        enter: (node) => {
            if (node.to <= frontEnd) return node.from === 0 ? undefined : false
            const name = node.name
            const heading = /^ATXHeading([1-6])$/u.exec(name)
            if (heading !== null) {
                lineDecos.push(lineClass(`cm-np-h cm-np-h${heading[1] ?? "1"}`).range(doc.lineAt(node.from).from))
                return undefined
            }
            switch (name) {
                case "HeaderMark": {
                    if (isActive(node.from)) return undefined
                    const after = doc.sliceString(node.to, node.to + 1)
                    // A closing run of "#" at a heading's end hides too; the opening one takes its space with it.
                    replace(node.from, after === " " ? node.to + 1 : node.to)
                    return undefined
                }
                case "StrongEmphasis":
                    marks.push(mark("cm-np-strong").range(node.from, node.to))
                    return undefined
                case "Emphasis":
                    marks.push(mark("cm-np-em").range(node.from, node.to))
                    return undefined
                case "Strikethrough":
                    marks.push(mark("cm-np-strike").range(node.from, node.to))
                    return undefined
                case "InlineCode":
                    marks.push(mark("cm-np-code").range(node.from, node.to))
                    return undefined
                case "EmphasisMark":
                case "StrikethroughMark":
                case "CodeMark": {
                    if (node.node.parent?.name === "FencedCode" || isActive(node.from)) return undefined
                    replace(node.from, node.to)
                    return undefined
                }
                case "Link":
                case "Image": {
                    if (overlaps(replaced, node.from, node.to)) return false
                    marks.push(mark("cm-np-md-link").range(node.from, node.to))
                    if (isActive(node.from)) return false
                    const cursor = node.node.cursor()
                    if (cursor.firstChild()) {
                        do {
                            if (cursor.name === "LinkMark" || cursor.name === "URL" || cursor.name === "LinkTitle") {
                                const text = doc.sliceString(cursor.from, cursor.to)
                                // The text between "[" and "]" stays; "[", "](", the URL, the title and ")" hide.
                                if (cursor.name === "LinkMark" && text === "]") {
                                    replace(cursor.from, node.to)
                                    break
                                }
                                replace(cursor.from, cursor.to)
                            }
                        } while (cursor.nextSibling())
                    }
                    return false
                }
                case "Blockquote": {
                    const first = doc.lineAt(node.from)
                    const last = doc.lineAt(node.to)
                    const head = parseCalloutHead(first.text)
                    if (head === null) {
                        for (let number = first.number; number <= last.number; number += 1) lineDecos.push(lineClass("cm-np-quote").range(doc.line(number).from))
                        return undefined
                    }
                    let touched = false
                    for (let number = first.number; number <= last.number; number += 1) if (active.has(number)) touched = true
                    const tone = calloutOf(head.kind).tone
                    for (let number = first.number; number <= last.number; number += 1) {
                        const edge = number === first.number ? " cm-np-callout-first" : ""
                        const end = number === last.number ? " cm-np-callout-last" : ""
                        lineDecos.push(Decoration.line({ class: `cm-np-callout${edge}${end}`, attributes: { "data-tone": tone } }).range(doc.line(number).from))
                    }
                    if (!touched) {
                        calloutHeads.add(first.number)
                        const title = head.title === "" ? head.kind.charAt(0).toUpperCase() + head.kind.slice(1) : ""
                        replace(first.from, first.from + head.headEnd, Decoration.replace({ widget: new CalloutHeadWidget(head.kind, title) }))
                        if (head.title !== "") marks.push(mark("cm-np-callout-title").range(first.from + head.headEnd, first.to))
                    }
                    for (let number = first.number; number <= last.number; number += 1) if (touched) lineDecos.push(lineClass("cm-np-callout-raw").range(doc.line(number).from))
                    return undefined
                }
                case "QuoteMark": {
                    const line = doc.lineAt(node.from)
                    if (active.has(line.number) || calloutHeads.has(line.number)) return undefined
                    replace(node.from, doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to)
                    return undefined
                }
                case "ListMark": {
                    if (isActive(node.from)) return undefined
                    const text = doc.sliceString(node.from, node.to)
                    const task = /^ \[[ xX]\]/u.test(doc.sliceString(node.to, node.to + 4))
                    if (task) replace(node.from, node.to + 1)
                    else if (text === "-" || text === "*" || text === "+") replace(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }))
                    return undefined
                }
                case "TaskMarker": {
                    if (isActive(node.from)) return undefined
                    const checked = /x/iu.test(doc.sliceString(node.from, node.to))
                    replace(node.from, node.to, Decoration.replace({ widget: new TaskWidget(checked, node.from) }))
                    if (checked) marks.push(mark("cm-np-task-done").range(node.to, doc.lineAt(node.to).to))
                    return undefined
                }
                case "FencedCode":
                case "CodeBlock": {
                    const first = doc.lineAt(node.from).number
                    const last = doc.lineAt(node.to).number
                    for (let number = first; number <= last; number += 1) {
                        const edge = number === first ? " cm-np-codeblock-first" : number === last ? " cm-np-codeblock-last" : ""
                        lineDecos.push(lineClass(`cm-np-codeblock${edge}`).range(doc.line(number).from))
                    }
                    return undefined
                }
                case "HorizontalRule":
                    if (!isActive(node.from)) replace(node.from, node.to, Decoration.replace({ widget: new RuleWidget() }))
                    return undefined
                default:
                    return undefined
            }
        },
    })
    return Decoration.set([...lineDecos, ...marks], true)
}

/** The preview as a state field: recomputed on a change of the text, the selection, the syntax tree or a `refreshPreview`. */
export const livePreview = StateField.define<DecorationSet>({
    create: (state) => buildPreview(state),
    update: (decorations, tr) => {
        if (tr.docChanged || tr.selection !== undefined || syntaxTree(tr.startState) !== syntaxTree(tr.state) || tr.effects.some((effect) => effect.is(refreshPreview) || effect.is(setEditorFocus))) return buildPreview(tr.state)
        return decorations
    },
    provide: (field) => EditorView.decorations.from(field),
})

/** The link under a position of the text (a Ctrl or Command click on the raw form opens it). */
export const linkAt = (state: EditorState, pos: number): NoteLink | undefined => {
    const line = state.doc.lineAt(pos)
    return parseNoteLinks(line.text, line.from).find((link) => pos >= link.from && pos <= link.to)
}
