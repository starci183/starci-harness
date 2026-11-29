"use client"

import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type CSSProperties, type PointerEvent, type ReactElement } from "react"
import { Badge, Button, IconTile, Progress, Skeleton as Bone, Tabs, Text } from "../../../index.js"
import type { ToneSlot } from "../../../toneSlot.js"
import { useLayoutDirection } from "../shared/phone.js"
import { arrowPath } from "../shared/StepEdge.js"
import { byReadyFirst, isReady, prerequisitesOf, stepsOf, unlocksOf } from "./lanes.js"
import type { KnowledgeCluster, KnowledgeLanesItem, KnowledgeLanesProps, KnowledgeLanesWords } from "./types.js"

/**
 * The plate of a ready chip's number: the success tone itself under its foreground, so the round 20 tile reads as a solid mark on the chip's own soft
 * success ground (the soft pair would vanish into it). Grammar tokens only, so it follows the theme in light and dark.
 */
const NUMBER_PLATE: ToneSlot = { soft: "var(--success)", ink: "var(--success-foreground)" }

/**
 * How far a wire stops short of the chip it points at: the graphs' open V is drawn with its point on the chip's edge and the wire runs on into the V,
 * as a line of the knowledge map does (the routing law, rule 5).
 */
const HEAD_INSET = 0.75

/** The two toggle values: every item, or only the ready ones (those with a `number`). */
type Filter = "all" | "ready"

/** How a chip stands to the active item: the item itself, one of its prerequisites, or one it unlocks. */
type Relation = "me" | "pre" | "next"

/** One wire of the overlay, in the grid's own pixels: from the right edge of `from`'s chip to the left edge of `to`'s, and which way it reads. */
interface Wire {
    readonly key: string
    readonly relation: "pre" | "next"
    readonly d: string
    /** Where the arrowhead's point stands and the angle (degrees) it points along. */
    readonly head: { readonly x: number; readonly y: number; readonly angle: number }
}

/** Everything the roadmap derives from its props once: the steps, both link directions, each cluster's items and counts. */
interface Model {
    readonly byId: ReadonlyMap<string, KnowledgeLanesItem>
    readonly steps: ReadonlyMap<string, number>
    readonly before: ReadonlyMap<string, readonly string[]>
    readonly after: ReadonlyMap<string, readonly string[]>
    /** The last step column (0 when every item stands at step 0). */
    readonly maxStep: number
    /** Each cluster's items, ready first (by number) and then as given; an item of an unknown cluster is in none. */
    readonly rows: readonly { readonly cluster: KnowledgeCluster; readonly items: readonly KnowledgeLanesItem[]; readonly ready: number }[]
}

const modelOf = (clusters: readonly KnowledgeCluster[], items: readonly KnowledgeLanesItem[], links: KnowledgeLanesProps["links"]): Model => {
    const steps = stepsOf(items, links)
    const maxStep = items.reduce((most, item) => Math.max(most, steps.get(item.id) ?? 0), 0)
    const rows = clusters.map((cluster) => {
        const own = items.filter((item) => item.clusterId === cluster.id).sort(byReadyFirst)
        return { cluster, items: own, ready: own.filter(isReady).length }
    })
    return { byId: new Map(items.map((item) => [item.id, item] as const)), steps, before: prerequisitesOf(items, links), after: unlocksOf(items, links), maxStep, rows }
}

/** The words of one chip for assistive technology, all from the app: "number name, kind, step, soon". */
const describe = (item: KnowledgeLanesItem, step: number, words: KnowledgeLanesWords, kindLabels: KnowledgeLanesProps["kindLabels"]): string =>
    [item.number === undefined ? item.name : `${String(item.number)} ${item.name}`, kindLabels?.[item.kind], words.step(step), item.disabled === true ? words.soon : undefined]
        .filter((part): part is string => part !== undefined && part !== "")
        .join(", ")

/** A chip's lead: a ready item's number in the round 20 IconTile (owner law: a number is always the round 20 tile), else the kind glyph in a 20 box. */
const Lead = ({ item }: { readonly item: KnowledgeLanesItem }): ReactElement =>
    item.number === undefined
        ? h("span", { className: "starci-knowledge-lanes-kind", "data-kind": item.kind, "aria-hidden": true })
        : h(IconTile, { step: item.number, size: "item", tone: NUMBER_PLATE, ariaLabel: String(item.number) })

/** What one chip needs beyond its item: its step, how it stands to the active item, and the handlers the roadmap gives every chip. */
interface ChipProps {
    readonly item: KnowledgeLanesItem
    readonly step: number
    readonly relation: Relation | undefined
    readonly dim: boolean
    readonly selected: boolean
    /** A phone's list draws the step under the name (there are no step columns there). */
    readonly showStep: boolean
    readonly words: KnowledgeLanesWords
    readonly kindLabels: KnowledgeLanesProps["kindLabels"]
    readonly register: (id: string, element: HTMLButtonElement | null) => void
    readonly onPoint: (id: string | undefined) => void
    readonly onFocusChip: (id: string | undefined) => void
    readonly onPick: (id: string) => void
}

/**
 * One item: a button in reading order. A ready item is success-tinted (the soft rule: the hue-50 ground, the hue-800 words, the regular weight) and leads
 * with its number; any other item is muted and leads with its kind's glyph. A disabled item still selects (its card says `soon`), it only never opens.
 */
const Chip = (props: ChipProps): ReactElement => {
    const { item, step, words } = props
    return h(
        "button",
        {
            type: "button",
            ref: (element: HTMLButtonElement | null) => {
                props.register(item.id, element)
            },
            className: "starci-knowledge-lanes-chip",
            "data-id": item.id,
            "data-ready": isReady(item) ? "true" : undefined,
            "data-disabled": item.disabled === true ? "true" : undefined,
            "data-relation": props.relation,
            "data-dim": props.dim ? "true" : undefined,
            "aria-pressed": props.selected,
            "aria-label": describe(item, step, words, props.kindLabels),
            onClick: () => {
                props.onPick(item.id)
            },
            onPointerEnter: (event: PointerEvent) => {
                if (event.pointerType === "mouse") props.onPoint(item.id)
            },
            onPointerLeave: () => {
                props.onPoint(undefined)
            },
            onFocus: () => {
                props.onFocusChip(item.id)
            },
            onBlur: () => {
                props.onFocusChip(undefined)
            },
        },
        h(Lead, { item }),
        h(
            "span",
            { className: "starci-knowledge-lanes-chip-text" },
            // The whole name, wrapped over as many lines as it needs: a roadmap's names are never cut.
            h("span", { className: "starci-knowledge-lanes-chip-name" }, item.name),
            props.showStep ? h("span", { className: "starci-knowledge-lanes-chip-step" }, words.step(step)) : null,
        ),
    )
}

/** A cluster's head: its name, then how many of its items are ready, in words and as a small success bar (the core's Progress). */
const ClusterHead = ({ cluster, ready, total, words }: { readonly cluster: KnowledgeCluster; readonly ready: number; readonly total: number; readonly words: KnowledgeLanesWords }): ReactElement =>
    h(
        "div",
        { className: "starci-knowledge-lanes-cluster" },
        h(Text, { role: "label.item", overflow: "wrap" }, cluster.name),
        h(
            "span",
            { className: "starci-knowledge-lanes-count" },
            h("span", { className: "starci-knowledge-lanes-meter" }, h(Progress, { label: cluster.name, value: total === 0 ? 0 : (100 * ready) / total, valueText: words.count(ready, total), tone: "success" })),
            h(Text, { role: "caption", tabular: true }, words.count(ready, total)),
        ),
    )

/** One chip of the detail card's `requires` or `unlocks` list: the related item's name in that list's tone; pressing it selects that item. */
const RelatedChip = ({ item, relation, onPick }: { readonly item: KnowledgeLanesItem; readonly relation: "pre" | "next"; readonly onPick: (id: string) => void }): ReactElement =>
    h(
        "button",
        {
            type: "button",
            className: "starci-knowledge-lanes-related",
            "data-relation": relation,
            onClick: () => {
                onPick(item.id)
            },
        },
        item.name,
    )

/** One list of the detail card: its words, then a chip per related item, or `none`. */
const Relations = ({ title, ids, relation, model, words, onPick }: { readonly title: string; readonly ids: readonly string[]; readonly relation: "pre" | "next"; readonly model: Model; readonly words: KnowledgeLanesWords; readonly onPick: (id: string) => void }): ReactElement => {
    const related = ids.map((id) => model.byId.get(id)).filter((item): item is KnowledgeLanesItem => item !== undefined)
    return h(
        "div",
        { className: "starci-knowledge-lanes-relations" },
        h(Text, { role: "caption", tone: "muted" }, title),
        related.length === 0 ? h(Text, { role: "caption" }, words.none) : related.map((item) => h(RelatedChip, { key: item.id, item, relation, onPick })),
    )
}

/**
 * The sticky card under the roadmap: the active item's name with its number (the round 20 tile) or the `soon` badge, its cluster and step, its
 * description, what to learn first and what it unlocks (each a chip that selects it), and the `open` button of an item that opens. With nothing
 * active, the `hint`.
 */
const Detail = ({ item, model, props, onPick }: { readonly item: KnowledgeLanesItem | undefined; readonly model: Model; readonly props: KnowledgeLanesProps; readonly onPick: (id: string) => void }): ReactElement => {
    const { words, kindLabels, onOpen } = props
    if (item === undefined) return h("div", { className: "starci-knowledge-lanes-detail", "data-empty": "true" }, h(Text, { role: "body", tone: "muted" }, words.hint))
    const step = model.steps.get(item.id) ?? 0
    const cluster = model.rows.find((row) => row.cluster.id === item.clusterId)?.cluster
    const meta = [cluster?.name, words.step(step), kindLabels?.[item.kind]].filter((part): part is string => part !== undefined && part !== "").join(" · ")
    const opens = item.disabled !== true && onOpen !== undefined
    return h(
        "div",
        { className: "starci-knowledge-lanes-detail", "data-id": item.id },
        h(
            "div",
            { className: "starci-knowledge-lanes-detail-body" },
            h(
                "div",
                { className: "starci-knowledge-lanes-detail-head" },
                item.number === undefined ? null : h(IconTile, { step: item.number, size: "item", tone: NUMBER_PLATE, ariaLabel: String(item.number) }),
                h(Text, { role: "label.item", isStrong: true, overflow: "wrap" }, item.name),
                item.disabled === true ? h(Badge, { tone: "neutral" }, words.soon) : null,
            ),
            h(Text, { role: "caption", tone: "muted" }, meta),
            item.description === undefined ? null : h(Text, { role: "body", overflow: "wrap" }, item.description),
            h(Relations, { title: words.requires, ids: model.before.get(item.id) ?? [], relation: "pre", model, words, onPick }),
            h(Relations, { title: words.unlocks, ids: model.after.get(item.id) ?? [], relation: "next", model, words, onPick }),
        ),
        opens
            ? h(
                  "div",
                  { className: "starci-knowledge-lanes-detail-action" },
                  h(Button, {
                      variant: "primary",
                      size: "sm",
                      endArrow: true,
                      onPress: () => {
                          onOpen(item.id)
                      },
                      children: words.open,
                  }),
              )
            : null,
    )
}

/** Loading: the grid's shape in bones (a cluster head and a few chips per row), no text. */
const LanesSkeleton = (): ReactElement =>
    h(
        "div",
        { className: "starci-knowledge-lanes-skeleton", "aria-hidden": true },
        [0, 1, 2, 3].map((row) =>
            h(
                "div",
                { key: row, className: "starci-knowledge-lanes-skeleton-row" },
                h(Bone, { shape: "text" }),
                [0, 1, 2, 3].map((cell) => h(Bone, { key: cell, shape: "field" })),
            ),
        ),
    )

/** The curve of one wire: out of the right edge of the first chip, into the left edge of the second, its two handles level with its ends. */
const wireOf = (key: string, relation: "pre" | "next", from: DOMRect, to: DOMRect, box: DOMRect): Wire => {
    const x1 = from.right - box.left
    const y1 = from.top + from.height / 2 - box.top
    const x2 = to.left - box.left
    const y2 = to.top + to.height / 2 - box.top
    const mx = (x1 + x2) / 2
    // The tangent at the end runs from the second handle (mx, y2) to the end: level, pointing right (or left for a wire that runs back).
    const angle = x2 >= mx ? 0 : 180
    const inset = angle === 0 ? -HEAD_INSET : HEAD_INSET
    return { key, relation, d: `M${String(x1)} ${String(y1)}C${String(mx)} ${String(y1)} ${String(mx)} ${String(y2)} ${String(x2 + inset)} ${String(y2)}`, head: { x: x2, y: y2, angle } }
}

/** Whether the reader asked for less motion: a jump to a chip then scrolls at once. */
const reducedMotion = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * A learning roadmap as lanes: one ROW per cluster, one COLUMN per learning step (`stepsOf`: 0 with no prerequisite, else one past its highest
 * prerequisite), every item a chip in its cell, ready items (with a `number`) first. Pointing at, focusing or tapping a chip dims the rest, marks its
 * prerequisites and the items it unlocks and draws curved arrows to and from it (the graphs' open V) in an overlay measured from the page; a click or
 * Enter selects it, a click on an empty spot or Escape clears. A sticky card under the grid tells the active item (its description, its two lists, the
 * `open` button). A toggle shows all items or the ready ones only. On a phone each cluster is a section with its items listed by step, no arrows. Every
 * word is the app's.
 */
export const KnowledgeLanes = (props: KnowledgeLanesProps): ReactElement => {
    const { clusters, items, links, words, label, isLoading = false, emptyLabel, kindLabels, onSelect } = props
    const phone = useLayoutDirection<"wide" | "phone">("wide", "phone") === "phone"
    const model = useMemo(() => modelOf(clusters, items, links), [clusters, items, links])
    const [filter, setFilter] = useState<Filter>("all")
    // The selected item (pinned by a click, Enter or the app's `selectedId`), and the chips the mouse points at and the keyboard focus stands on.
    const [pinned, setPinned] = useState<string | undefined>(props.selectedId)
    const [pointed, setPointed] = useState<string | undefined>(undefined)
    const [focused, setFocused] = useState<string | undefined>(undefined)
    const [wires, setWires] = useState<readonly Wire[]>([])
    // Bumped by the grid's ResizeObserver, so the wires are measured again when the grid changes size.
    const [resized, setResized] = useState(0)
    const grid = useRef<HTMLDivElement>(null)
    const chips = useRef(new Map<string, HTMLButtonElement>())

    const register = (id: string, element: HTMLButtonElement | null): void => {
        if (element === null) chips.current.delete(id)
        else chips.current.set(id, element)
    }
    /** Scroll an item's chip into view (its row and its column), when it is drawn. */
    const reveal = (id: string, block: ScrollLogicalPosition): void => {
        chips.current.get(id)?.scrollIntoView({ block, inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" })
    }
    /** The reader's selection: kept, then told to the app. */
    const select = (id: string | undefined): void => {
        setPinned(id)
        onSelect?.(id)
    }

    // The app's selection (`selectedId`): selected and scrolled into view whenever it changes.
    const asked = props.selectedId
    useEffect(() => {
        if (asked === undefined) return
        setPinned(asked)
        chips.current.get(asked)?.scrollIntoView({ block: "center", inline: "center", behavior: reducedMotion() ? "auto" : "smooth" })
    }, [asked])

    // The item the reader is on: pointed at, else focused, else the selected one. It decides the highlight, the wires and the detail card.
    const active = pointed ?? focused ?? pinned
    const activeItem = active === undefined ? undefined : model.byId.get(active)
    const pre = new Set(active === undefined ? [] : (model.before.get(active) ?? []))
    const next = new Set(active === undefined ? [] : (model.after.get(active) ?? []))
    const relationOf = (id: string): Relation | undefined => (id === active ? "me" : pre.has(id) ? "pre" : next.has(id) ? "next" : undefined)
    const shown = (item: KnowledgeLanesItem): boolean => filter === "all" || isReady(item)

    // The grid's size: every change measures the wires again (a wrapped name moves every chip under it).
    useLayoutEffect(() => {
        const element = grid.current
        if (element === null || typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(() => {
            setResized((count) => count + 1)
        })
        observer.observe(element)
        return () => {
            observer.disconnect()
        }
    }, [phone, isLoading, items.length])

    // The wires of the active item, measured from the drawn chips: into it from each prerequisite, out of it to each item it unlocks. None on a phone.
    useLayoutEffect(() => {
        const element = grid.current
        const me = active === undefined ? undefined : chips.current.get(active)
        if (phone || element === null || active === undefined || me === undefined) {
            setWires((now) => (now.length === 0 ? now : []))
            return
        }
        const box = element.getBoundingClientRect()
        const mine = me.getBoundingClientRect()
        const drawn: Wire[] = []
        for (const id of model.before.get(active) ?? []) {
            const chip = chips.current.get(id)
            if (chip !== undefined) drawn.push(wireOf(`${id}>${active}`, "pre", chip.getBoundingClientRect(), mine, box))
        }
        for (const id of model.after.get(active) ?? []) {
            const chip = chips.current.get(id)
            if (chip !== undefined) drawn.push(wireOf(`${active}>${id}`, "next", mine, chip.getBoundingClientRect(), box))
        }
        setWires(drawn)
    }, [active, filter, model, phone, resized])

    const classes = props.className === undefined ? "starci-knowledge-lanes" : `starci-knowledge-lanes ${props.className}`
    const frame = { className: classes, role: "region", "aria-label": label }
    if (isLoading) return h("div", { ...frame, "aria-busy": true }, h(LanesSkeleton))
    if (items.length === 0) return h("div", { ...frame, "data-empty": "true" }, emptyLabel === undefined ? null : h("p", { className: "starci-knowledge-lanes-empty" }, emptyLabel))

    const chipOf = (item: KnowledgeLanesItem, showStep: boolean): ReactElement => {
        const relation = relationOf(item.id)
        return h(Chip, {
            key: item.id,
            item,
            step: model.steps.get(item.id) ?? 0,
            relation,
            dim: active !== undefined && relation === undefined,
            selected: pinned === item.id,
            showStep,
            words,
            kindLabels,
            register,
            onPoint: setPointed,
            onFocusChip: setFocused,
            onPick: select,
        })
    }
    /** A pick from the detail card: select it and bring its chip into view. */
    const pickRelated = (id: string): void => {
        select(id)
        reveal(id, "nearest")
    }
    // A click that lands on no chip (an empty cell, a head, the gaps) clears the selection.
    const onEmptyClick = (event: MouseEvent<HTMLDivElement>): void => {
        if ((event.target as Element).closest(".starci-knowledge-lanes-chip") === null && pinned !== undefined) select(undefined)
    }
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key !== "Escape" || (pinned === undefined && focused === undefined && pointed === undefined)) return
        setFocused(undefined)
        setPointed(undefined)
        if (pinned !== undefined) select(undefined)
    }
    const steps = Array.from({ length: model.maxStep + 1 }, (_, step) => step)

    const body = phone
        ? // A phone: no grid and no wires; each cluster is a section, its items one list sorted by step (ready first within a step), the step under each name.
          h(
              "div",
              { className: "starci-knowledge-lanes-phone", onClick: onEmptyClick },
              model.rows.map((row) => {
                  const list = row.items.filter(shown).sort((a, b) => (model.steps.get(a.id) ?? 0) - (model.steps.get(b.id) ?? 0) || byReadyFirst(a, b))
                  return h(
                      "section",
                      { key: row.cluster.id, className: "starci-knowledge-lanes-section", "aria-label": row.cluster.name },
                      h(ClusterHead, { cluster: row.cluster, ready: row.ready, total: row.items.length, words }),
                      list.length === 0 ? null : h("ul", { className: "starci-knowledge-lanes-list" }, list.map((item) => h("li", { key: item.id }, chipOf(item, true)))),
                  )
              }),
          )
        : // Wide: the bordered grid, scrolling sideways when its columns would fall under their least width; the wires overlay it.
          h(
              "div",
              { className: "starci-knowledge-lanes-frame" },
              h(
                  "div",
                  {
                      ref: grid,
                      className: "starci-knowledge-lanes-grid",
                      "data-focus": active === undefined ? undefined : "true",
                      // The column count rides on a custom property; the columns themselves are the stylesheet's.
                      style: { "--starci-knowledge-lanes-steps": String(steps.length) } as CSSProperties,
                      onClick: onEmptyClick,
                  },
                  h("div", { className: "starci-knowledge-lanes-head", "data-first": "true" }, h(Text, { role: "caption", tone: "muted" }, words.cluster)),
                  steps.map((step) => h("div", { key: `step:${String(step)}`, className: "starci-knowledge-lanes-head" }, h(Text, { role: "caption", tone: "muted" }, words.step(step)))),
                  model.rows.flatMap((row) => [
                      h("div", { key: `cluster:${row.cluster.id}`, className: "starci-knowledge-lanes-label" }, h(ClusterHead, { cluster: row.cluster, ready: row.ready, total: row.items.length, words })),
                      ...steps.map((step) =>
                          h(
                              "div",
                              { key: `cell:${row.cluster.id}:${String(step)}`, className: "starci-knowledge-lanes-cell" },
                              row.items.filter((item) => shown(item) && (model.steps.get(item.id) ?? 0) === step).map((item) => chipOf(item, false)),
                          ),
                      ),
                  ]),
                  h(
                      "svg",
                      { className: "starci-knowledge-lanes-wires", "aria-hidden": true },
                      wires.map((wire) =>
                          h(
                              "g",
                              { key: wire.key, "data-relation": wire.relation },
                              h("path", { className: "starci-knowledge-lanes-wire", d: wire.d }),
                              h("path", { className: "starci-knowledge-lanes-wire-head", d: arrowPath("open"), transform: `translate(${String(wire.head.x)} ${String(wire.head.y)}) rotate(${String(wire.head.angle)})` }),
                          ),
                      ),
                  ),
              ),
          )

    return h(
        "div",
        { ...frame, onKeyDown },
        h(
            "div",
            { className: "starci-knowledge-lanes-bar" },
            h(Tabs, {
                appearance: "primary",
                label,
                items: [
                    { id: "all", label: words.all },
                    { id: "ready", label: words.readyOnly },
                ],
                selectedKey: filter,
                onSelect: (key: string) => {
                    setFilter(key === "ready" ? "ready" : "all")
                },
            }),
        ),
        body,
        h(Detail, { item: activeItem, model, props, onPick: pickRelated }),
    )
}
