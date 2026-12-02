"use client"

import { createElement as h, type ReactElement, type ReactNode } from "react"
import { Icon, Text } from "../../../index.js"
import type { LayoutPort, LinkEnds, SizedNode } from "../layout.js"
import { STEP_CARD } from "../StepCard.js"
import { HeroArrowUturnLeft } from "./glyphs.js"

/**
 * THE JUMP of a step graph (owner 2026-12-02, decision 4): a road that goes back to an earlier step and is no loop (a wait's timeout returning to a
 * Studio step, a refusal sent back to the draft) is never drawn as a long wire running back up round the graph. Its branch ends in a jump pill: a dashed
 * bordered pill with the return glyph and the app's words ("Quay lại: Soạn báo giá"); pressing it fires `onJump(targetId)` and the app scrolls to the
 * target and highlights it. The target says how many ways come back to it with its `returns` marker ("1 lối quay về"). `splitJumps` turns a step
 * graph's back links into jumps before the layout.
 *
 * The box of a jump: a card's width, so it stands in its column like any step, and one 36px line.
 */
export const STEP_JUMP = { width: STEP_CARD.width, height: 36 } as const

/** The id prefix `splitJumps` gives a jump node: `jump:<link id>`. */
export const JUMP_PREFIX = "jump:"

/**
 * The port of a jump: one `in`, at its top-mid (`NORTH`, the default: the branch drops into it) or its left-mid (`WEST`: a side road that runs across into
 * it), the `LayoutPort` `layoutLayered` takes (FIXED_POS). A jump has no way out.
 */
export const stepJumpPorts = (side: "NORTH" | "WEST" = "NORTH"): readonly LayoutPort[] => [
    side === "NORTH" ? { id: "in", side, at: { x: STEP_JUMP.width / 2, y: 0 } } : { id: "in", side, at: { x: 0, y: STEP_JUMP.height / 2 } },
]

export interface StepJumpProps {
    /** The step the road goes back to, given back by `onJump`. */
    readonly targetId: string
    /** The app's words ("Quay lại: Soạn báo giá"): one line, cut with an ellipsis (the whole words are its tooltip and its accessible name). */
    readonly label: string
    /** Fires with `targetId` when the pill is pressed (click, Enter or Space): the app scrolls to the target step and highlights it. */
    readonly onJump?: (targetId: string) => void
    /** The run: `taken` the road the run went back along (its border success green), `untaken` one it did not take (faded). Left out, the line colour. */
    readonly run?: "taken" | "untaken"
    /** A jump the run did not reach: it fades like the wires round it. */
    readonly dimmed?: boolean
    /** The side its `in` port stands on (`stepJumpPorts`): `NORTH` (default) or `WEST`. */
    readonly enter?: "NORTH" | "WEST"
    /** The app's handle at its port (`StepPort`, or an xyflow `Handle` with the port's id). */
    readonly renderPort?: (port: LayoutPort) => ReactNode
}

/**
 * A jump pill, drawn at `STEP_JUMP`: a dashed bordered pill on the surface with the return glyph and the app's words, the whole pill one button
 * (`nodrag nopan`, so a press never drags the canvas). Its one port takes the short wire of its branch.
 */
export const StepJump = ({ targetId, label, onJump, run, dimmed, enter, renderPort }: StepJumpProps): ReactElement =>
    h(
        "span",
        { className: "starci-step-jump", "data-run": run, "data-dimmed": dimmed === true || run === "untaken" ? "true" : undefined, style: { inlineSize: STEP_JUMP.width, blockSize: STEP_JUMP.height } },
        h(
            "button",
            { type: "button", className: "starci-step-jump-pill nodrag nopan", title: label, "aria-label": label, "data-target": targetId, onClick: onJump === undefined ? undefined : () => onJump(targetId) },
            h("span", { className: "starci-step-jump-glyph", "aria-hidden": true }, h(Icon, { source: HeroArrowUturnLeft, usage: "text" })),
            h(Text, { role: "label.field", overflow: "truncate" }, label),
        ),
        renderPort === undefined ? null : stepJumpPorts(enter).map((port) => h("span", { key: port.id, className: "starci-step-shape-port", style: { insetInlineStart: port.at?.x, insetBlockStart: port.at?.y } }, renderPort(port))),
    )

/** A jump `splitJumps` made: its node id, the step it goes back to, and the back link it stands for (the app's, as given). */
export interface StepJumpNode<L extends LinkEnds = LinkEnds> {
    readonly id: string
    readonly targetId: string
    readonly link: L
}

export interface SplitJumpsOptions<L extends LinkEnds> {
    /**
     * Which links go back to an earlier step. Left out: a link flagged `back` (`LinkEnds.back`), or one the walk from the starts (the nodes no link
     * enters, in the order given) meets as a back edge (its target is still open on the walk: an ancestor of its source).
     */
    readonly isBack?: (link: L) => boolean
    /** The side a jump is entered by (`stepJumpPorts`); default `NORTH`. */
    readonly enter?: "NORTH" | "WEST"
}

export interface SplitJumps<L extends LinkEnds> {
    /** The nodes with one jump node (`STEP_JUMP`, `stepJumpPorts`) after them for each back link, in the source's container. */
    readonly nodes: readonly SizedNode[]
    /** The links with each back link turned into a short one into its jump (the same id, words and source port; `targetPort: "in"`, no `back`). */
    readonly links: readonly L[]
    /** The jumps, in the order of their links. */
    readonly jumps: readonly StepJumpNode<L>[]
    /** Per target step, how many jumps go back to it: the app's `returns` words come from it ("2 lối quay về"). */
    readonly returns: Readonly<Record<string, number>>
}

/** The back links a walk from the starts meets: a link into a node still open on the walk (depth first, links in the order given). */
const walkBack = <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[]): ReadonlySet<L> => {
    const out = new Map<string, L[]>()
    for (const link of links) out.set(link.source, [...(out.get(link.source) ?? []), link])
    const entered = new Set(links.map((link) => link.target))
    const state = new Map<string, "open" | "done">()
    const back = new Set<L>()
    const visit = (id: string): void => {
        state.set(id, "open")
        for (const link of out.get(id) ?? []) {
            const seen = state.get(link.target)
            if (seen === "open") back.add(link)
            else if (seen === undefined) visit(link.target)
        }
        state.set(id, "done")
    }
    // The starts first, then any node a cycle alone reaches, so every link is met once.
    for (const node of [...nodes.filter((item) => !entered.has(item.id)), ...nodes]) if (!state.has(node.id)) visit(node.id)
    return back
}

/**
 * Rewrites a step graph's back links into jumps (owner 2026-12-02, decision 4), before `layoutLayered`: each back link (`options.isBack`, else its `back`
 * flag or the walk's back edge) is pointed at a new jump node `jump:<link id>` (`STEP_JUMP`, its `in` port), so the branch ends in a jump pill right
 * under its source instead of a wire back up the graph; `returns` counts the jumps per target for the target's marker. Pure: the given arrays are not
 * changed. A NodeLoop is no back link (a loop is one compact node), so a step graph that has one keeps it.
 */
export const splitJumps = <L extends LinkEnds>(nodes: readonly SizedNode[], links: readonly L[], options: SplitJumpsOptions<L> = {}): SplitJumps<L> => {
    const walked = options.isBack === undefined ? walkBack(nodes, links) : undefined
    const isBack = options.isBack ?? ((link: L): boolean => link.back === true || walked?.has(link) === true)
    const parents = new Map(nodes.map((node) => [node.id, node.parentId] as const))
    const jumps: StepJumpNode<L>[] = []
    const returns: Record<string, number> = {}
    const rewritten = links.map((link, index): L => {
        if (!isBack(link)) return link
        const id = `${JUMP_PREFIX}${link.id ?? `e${String(index)}`}`
        jumps.push({ id, targetId: link.target, link })
        returns[link.target] = (returns[link.target] ?? 0) + 1
        const { back: _back, ...rest } = link
        return { ...rest, target: id, targetPort: "in" } as L
    })
    const jumpNodes = jumps.map((jump): SizedNode => {
        const parentId = parents.get(jump.link.source)
        return { id: jump.id, ...STEP_JUMP, ports: stepJumpPorts(options.enter), ...(parentId === undefined ? {} : { parentId }) }
    })
    return { nodes: [...nodes, ...jumpNodes], links: rewritten, jumps, returns }
}
