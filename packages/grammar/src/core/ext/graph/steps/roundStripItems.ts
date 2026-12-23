import type { LoopRound, Item } from "./RoundStrip.js"

// Which rounds a strip shows: plain values, which a server component can read too.

/** The most rounds drawn one by one; a longer loop shows its first three, "…", the current one, "…" and its last. */
export const ROUND_STRIP_MAX = 9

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
