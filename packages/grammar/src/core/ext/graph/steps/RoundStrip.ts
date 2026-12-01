"use client"

import { createElement as h, type ReactElement } from "react"
import { IconTile, InlineStatus, Text } from "../../../index.js"
import { MARK_STATES, type MarkState } from "../../../statusMark.js"

/** One round of a loop: its number (from 1), its state and an optional word of the app's (a `forEach` round's item, "Gội đầu"; an `until` round's check, "chưa cọc"). */
export interface LoopRound {
    readonly index: number
    readonly state: MarkState
    readonly label?: string
}

/** The words of a round strip, all the app's. */
export interface RoundStripWords {
    /** The strip's name for assistive technology ("Các vòng của Báo giá từng dịch vụ"). */
    readonly label: string
    /** A round's name ("Vòng 3", "Lần 3"). */
    readonly round: (index: number) => string
    /** A count of rounds in one state ("Xong 30", "Lỗi 1"). */
    readonly count: (state: MarkState, n: number) => string
    /** The jump to the next failed round ("Tới vòng lỗi"); drawn only when a round failed. */
    readonly jumpToError?: string
    /** The name of a folded run of rounds for assistive technology ("các vòng giữa"); the strip draws "…". */
    readonly folded: string
}

export interface RoundStripProps {
    /** Every round the strip shows, in order: a `forEach` passes one per item (the rounds not run yet `notRun`), an `until` the rounds it ran. */
    readonly rounds: readonly LoopRound[]
    /** The round the run is at (or stopped at): it is never folded. */
    readonly current?: number
    /** The round the subgraph shows: outlined, and its word under the strip. */
    readonly selected?: number
    readonly onSelect: (index: number) => void
    readonly stateLabels: Readonly<Record<MarkState, string>>
    readonly words: RoundStripWords
    /** A muted tail after the last round, the app's words: what an `until` may still run ("còn tối đa 2 lần"). */
    readonly tail?: string
}

/** The most rounds drawn one by one; a longer loop shows its first three, "…", the current one, "…" and its last. */
export const ROUND_STRIP_MAX = 9

type Item = { readonly kind: "round"; readonly round: LoopRound } | { readonly kind: "gap"; readonly key: string }

/** The rounds a strip draws: all of them up to `ROUND_STRIP_MAX`, else the first three, the current (and the selected), the last, and a gap between. */
export const roundStripItems = (rounds: readonly LoopRound[], keep: readonly (number | undefined)[]): readonly Item[] => {
    if (rounds.length <= ROUND_STRIP_MAX) return rounds.map((round) => ({ kind: "round", round }))
    const first = rounds[0]?.index ?? 1
    const last = rounds[rounds.length - 1]?.index ?? first
    const shown = new Set<number>([first, first + 1, first + 2, last, ...keep.filter((index): index is number => index !== undefined)])
    const items: Item[] = []
    let gap = false
    for (const round of rounds) {
        if (shown.has(round.index)) {
            items.push({ kind: "round", round })
            gap = false
        } else if (!gap) {
            items.push({ kind: "gap", key: `gap:${String(round.index)}` })
            gap = true
        }
    }
    return items
}

/**
 * The rounds of a loop, the strip the app puts above the loop's body subgraph (owner 2026-12-02): one round 20 status tile per round (identity-mark (B)
 * at the item size: done, running, waiting, error, skipped, not run), numbered under it; the selected round outlined, a press selects a round
 * (`onSelect`). A long loop never draws every round: past `ROUND_STRIP_MAX` it shows the first three, "…", the current and the selected, "…", the last.
 * After the rounds, the counts by state ("Xong 30 · Lỗi 1") and, when a round failed, the jump to the next failed one; under them the selected round's
 * name and word as an inline status ("Vòng 3 · chưa cọc").
 */
export const RoundStrip = ({ rounds, current, selected, onSelect, stateLabels, words, tail }: RoundStripProps): ReactElement => {
    const items = roundStripItems(rounds, [current, selected])
    const counts = MARK_STATES.map((state) => [state, rounds.filter((round) => round.state === state).length] as const).filter(([, n]) => n > 0)
    const errors = rounds.filter((round) => round.state === "error").map((round) => round.index)
    const nextError = errors.find((index) => selected === undefined || index > selected) ?? errors[0]
    const chosen = rounds.find((round) => round.index === selected)
    return h(
        "div",
        { className: "starci-round-strip", role: "group", "aria-label": words.label },
        h(
            "div",
            { className: "starci-round-strip-line" },
            h(
                "ol",
                { className: "starci-round-strip-rounds" },
                items.map((item) =>
                    item.kind === "gap"
                        ? h("li", { key: item.key, className: "starci-round-strip-gap", "aria-label": words.folded }, "…")
                        : h(
                              "li",
                              { key: item.round.index },
                              h(
                                  "button",
                                  {
                                      type: "button",
                                      className: "starci-round-strip-round",
                                      "data-state": item.round.state,
                                      "data-current": item.round.index === current ? "true" : undefined,
                                      "aria-pressed": item.round.index === selected,
                                      "aria-label": `${words.round(item.round.index)}, ${stateLabels[item.round.state]}${item.round.label === undefined ? "" : `, ${item.round.label}`}`,
                                      title: item.round.label,
                                      onClick: () => onSelect(item.round.index),
                                  },
                                  h(IconTile, { state: item.round.state, size: "item" }),
                                  h("span", { className: "starci-round-strip-number starci-type-caption" }, String(item.round.index)),
                              ),
                          ),
                ),
            ),
            tail === undefined || tail === "" ? null : h("span", { className: "starci-round-strip-tail" }, h(Text, { role: "caption" }, tail)),
        ),
        h(
            "div",
            { className: "starci-round-strip-foot" },
            h("span", { className: "starci-round-strip-counts starci-type-caption" }, counts.map(([state, n]) => h("span", { key: state, className: "starci-round-strip-count" }, h(InlineStatus, { state, label: words.count(state, n) })))),
            nextError === undefined || words.jumpToError === undefined
                ? null
                : h("button", { type: "button", className: "starci-round-strip-jump starci-type-caption", onClick: () => onSelect(nextError) }, words.jumpToError),
        ),
        chosen === undefined
            ? null
            : h("span", { className: "starci-round-strip-chosen starci-type-caption" }, h(InlineStatus, { state: chosen.state, label: chosen.label === undefined ? words.round(chosen.index) : `${words.round(chosen.index)} · ${chosen.label}` })),
    )
}
