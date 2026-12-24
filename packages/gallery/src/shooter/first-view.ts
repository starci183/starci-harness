// The rendered half of (contexts/ui/structure/fold/part-place.yaml): what stands open in the first view of a page, measured on the drawn page at 1440 by 900.
// `collectFirstView` runs inside the page, so it may use nothing from this module; `judgeFirstView` is pure. What a region means (is it wrong now, does it
// wait on the reader, does it answer a question) is the reader's judgement and is recorded in screen.yaml, never guessed here.

/** At most this many regions stand open in the first view. */
export const MAX_OPEN_REGIONS = 4
/** At most this many primary commands show in the first view. */
export const MAX_PRIMARIES = 1
/** Up to this many fields may stand open on a page that is no form: a quick note, one inline value. */
export const MAX_LOOSE_FIELDS = 2

/** A white surface may end in this much empty height, in px; more is a slab nobody asked for (contexts/ui/structure/surface/bare-or-surface.yaml). */
export const MAX_BLANK = 240

export interface FirstViewFacts {
    /** The names of the regions that stand open, top to bottom. */
    readonly regions: readonly string[]
    /** The labels of the primary commands in view. */
    readonly primaries: readonly string[]
    /** The names of the fields that stand open, outside toolbars, tables and search; empty when an overlay is on top, whose job is to edit. */
    readonly fields: readonly string[]
    /** The titles of accordion rows that show no answer; an accordion of `kind="faq"` has none. */
    readonly silentRows: readonly string[]
    /** The painted surfaces (a card, a pane, a list) whose content ends long before they do, and the empty height under it. */
    readonly blanks: readonly { readonly name: string; readonly px: number }[]
    /** The chips of every repeated row in view (a list row, a table row, a list box item): the row's name and each chip's words and tone (`state` when it draws a run state). */
    readonly chipRows?: readonly { readonly name: string; readonly chips: readonly { readonly words: string; readonly tone: string }[] }[]
}

export interface FirstViewExemptions {
    /** Why the page is a working surface (an editor, a board, a chat): its regions are not counted. */
    readonly workspace?: string
    /** Why the page's job is to be filled in: its fields are not counted. */
    readonly form?: string
}

/** Reads the first view of the top layer: the open dialog or drawer when there is one, else the page's main region. */
export function collectFirstView(): FirstViewFacts {
    const REGIONS = ["Section", "SurfaceCard", "DataTable", "Alert", "EmptyNotice", "Form", "Fieldset", "Accordion"].map((name) => `[data-component="${name}"]`).join(",")
    const FIELDS = ["Input", "Textarea", "Select", "ComboBox", "DatePicker", "DateRangePicker", "NumberField", "RadioGroup", "CheckboxGroup", "FileDropzone"].map((name) => `[data-component="${name}"]`).join(",")
    const ASIDE = `[data-component="PageHeader"],[data-component="PageToolbar"],[data-component="SearchField"],[data-component="DataTable"],[role="toolbar"],[role="search"],[data-grammar-select-appearance="pill"],[data-grammar-select-appearance="compact"]`
    const shown = (element: Element): boolean => {
        const box = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        if (style.visibility === "hidden" || style.display === "none" || box.width < 8) return false
        // a sliver of the next region at the bottom edge invites the scroll; it is not read yet
        return Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0) >= Math.min(48, box.height) && box.height > 0
    }
    const words = (element: Element): string => {
        const heading = element.querySelector("h1,h2,h3,h4,legend,label")
        const named = element.querySelector("[aria-label]")
        const label = element.getAttribute("aria-label") ?? heading?.textContent ?? (element.querySelector("select") === null ? element.textContent : named?.getAttribute("aria-label") ?? "")
        return label.trim().replace(/\s+/gu, " ").slice(0, 48)
    }
    const overlays = Array.from(document.querySelectorAll(`[data-grammar-overlay-surface="dialog"],[data-grammar-overlay-surface="drawer"]`)).filter(shown)
    const overlay = overlays.at(-1)
    const root = overlay ?? document.querySelector("main") ?? document.body

    const all = Array.from(root.querySelectorAll(REGIONS)).filter((element) => shown(element) && element.closest(`[data-component="PageHeader"],[data-component="PageToolbar"]`) === null)
    const within = (element: Element): Element[] => all.filter((other) => other !== element && element.contains(other))
    const topOf = (list: Element[]): Element[] => list.filter((element) => !list.some((other) => other !== element && other.contains(element)))
    // a section that only groups further sections is their frame: its parts are what the reader sees
    const split = (element: Element): Element[] => {
        if (element.getAttribute("data-component") !== "Section") return [element]
        const parts = topOf(within(element).filter((other) => ["Section", "SurfaceCard"].includes(other.getAttribute("data-component") ?? "")))
        return parts.length < 2 ? [element] : parts.flatMap(split)
    }
    const regions = topOf(all).flatMap(split).map(words)

    const primaries = Array.from(root.querySelectorAll(`[data-component="Button"][data-grammar-variant="primary"]`)).filter(shown).map(words)
    const fields = overlay === undefined
        ? topOf(Array.from(root.querySelectorAll(FIELDS)).filter((element) => shown(element) && element.closest(ASIDE) === null)).map(words)
        : []
    const silentRows = Array.from(root.querySelectorAll("[data-grammar-accordion-trigger]"))
        .filter((element) => shown(element) && element.getAttribute("aria-describedby") === null && element.closest('[data-grammar-accordion-kind="faq"]') === null)
        .map(words)
    const blanks = Array.from(root.querySelectorAll(`[data-component="Pane"],[data-component="SurfaceCard"],.starci-core-pane,.starci-core-section-list`))
        .filter((element) => shown(element) && !["rgba(0, 0, 0, 0)", "transparent"].includes(getComputedStyle(element).backgroundColor))
        .map((element) => {
            const box = element.getBoundingClientRect()
            const ends = Array.from(element.querySelectorAll("*"))
                .filter((part) => part.matches("img,svg,canvas,video,input,textarea,button") || Array.from(part.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== ""))
                .map((part) => part.getBoundingClientRect().bottom)
            return { name: words(element), px: Math.round(Math.min(box.bottom, window.innerHeight) - Math.max(box.top, ...ends)) }
        })
    const chipRows = Array.from(root.querySelectorAll(`[data-grammar-row="true"],[data-component="DataTable"] tbody tr,[data-grammar-table-card="true"],[data-component="ListBox"] [role="option"]`))
        .filter((element) => shown(element) && element.closest('[data-loading="true"]') === null)
        .map((element) => ({
            name: words(element),
            chips: Array.from(element.querySelectorAll(`[data-component="Badge"]:not([data-kind="count"]):not([data-grammar-badge-host])`))
                .filter(shown)
                .map((chip) => ({ words: chip.textContent.trim(), tone: chip.querySelector('[data-component="InlineStatus"]') === null ? chip.getAttribute("data-tone") ?? "neutral" : "state" })),
        }))
    return { regions, primaries, fields, silentRows, blanks, chipRows }
}

const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(", ")

/** The breaches of contexts/ui/structure/fold/part-place.yaml a drawn first view shows; empty when it stands. */
export function judgeFirstView(facts: FirstViewFacts, exemptions: FirstViewExemptions = {}): readonly string[] {
    const problems: string[] = []
    if (exemptions.workspace === undefined && facts.regions.length > MAX_OPEN_REGIONS) {
        problems.push(`${String(facts.regions.length)} regions stand open in the first view, at most ${String(MAX_OPEN_REGIONS)}: ${quoted(facts.regions)}. Give each its place (contexts/ui/structure/fold/part-place.yaml); a different job is its own tab or page`)
    }
    if (facts.primaries.length > MAX_PRIMARIES) {
        problems.push(`${String(facts.primaries.length)} primary commands in the first view, at most ${String(MAX_PRIMARIES)}: ${quoted(facts.primaries)}. Keep the one that is the page's next step (contexts/ui/structure/action/primary-count.yaml)`)
    }
    if (exemptions.form === undefined && facts.fields.length > MAX_LOOSE_FIELDS) {
        problems.push(`${String(facts.fields.length)} fields stand open on a page that is no form: ${quoted(facts.fields)}. Show each as a settings row with its value and open the editor from it (contexts/ui/structure/fold/part-place.yaml), or record \`form: <reason>\` in screen.yaml`)
    }
    if (facts.silentRows.length > 0) {
        problems.push(`closed rows that do not say their answer: ${quoted(facts.silentRows)}. Give each accordion item a \`summary\` (contexts/ui/structure/fold/part-place.yaml)`)
    }
    const slabs = facts.blanks.filter((blank) => blank.px > MAX_BLANK)
    if (exemptions.workspace === undefined && slabs.length > 0) {
        problems.push(`empty white slabs: ${slabs.map((blank) => `"${blank.name}" ends ${String(blank.px)}px before its surface does`).join(", ")}. A surface is as tall as its content, and what is only read stands on the ground (contexts/ui/structure/surface/bare-or-surface.yaml); a \`Pane\` is for a working area or regions side by side`)
    }
    problems.push(...judgeChips(facts.chipRows ?? []))
    return problems
}

/** At most this many chips stand on one repeated row. */
export const MAX_ROW_CHIPS = 1
/** From this many rows on, one chip repeated on every row says nothing. */
export const MIN_SAME_ROWS = 3

/** The breaches of `chip.choose.repeat` in the rows of a drawn view: two chips on a row, one word on every row, a chip in no state's colour. */
export function judgeChips(rows: NonNullable<FirstViewFacts["chipRows"]>): readonly string[] {
    const problems: string[] = []
    const crowded = rows.filter((row) => row.chips.length > MAX_ROW_CHIPS)
    if (crowded.length > 0) {
        problems.push(`CHIP: more than one chip on a row: ${quoted(crowded.map((row) => row.chips.map((chip) => chip.words).join(" + ")))}. Keep the state of the work, say the rest as text (chip.choose.repeat)`)
    }
    const worn = rows.flatMap((row) => row.chips)
    const [first] = worn
    if (first !== undefined && rows.length >= MIN_SAME_ROWS && worn.length >= rows.length && worn.every((chip) => chip.words === first.words)) {
        problems.push(`CHIP: every row wears "${first.words}". Say it once above the rows, or say only the exception (chip.choose.repeat)`)
    }
    const traits = [...new Set(worn.filter((chip) => chip.tone === "neutral" || chip.tone === "accent").map((chip) => chip.words))]
    if (traits.length > 0) {
        problems.push(`CHIP: a chip that states no progress: ${quoted(traits)}. A kind, a level or a plan is plain text; a paused or stopped state takes \`Badge state\` (chip.choose.repeat)`)
    }
    return problems
}
