import type { CommandPaletteEntry, CommandPaletteGroup, CommandPaletteItem } from "./data.js"
import { fuzzyScore } from "../../fuzzy.js"

// Which entries a query finds: plain values, which a server component can read too.

const UNGROUPED = "\u0000"

/** The entries that match `query`, best first (the given order for an empty query), at most `max`, grouped by their `group` in the order the groups first appear. */
export const commandPaletteMatches = (items: ReadonlyArray<CommandPaletteEntry>, query: string, max: number): ReadonlyArray<CommandPaletteGroup> => {
    const scored = items
        .map((item, index) => ({ item, index, score: fuzzyScore(query, item.hint === undefined ? item.label : `${item.label} ${item.hint}`) }))
        .filter((entry): entry is { item: CommandPaletteEntry; index: number; score: number } => entry.score !== null)
    // The label alone ranks first: a hint (a folder) only lets an entry in.
    const ranked = query.trim() === "" ? scored : scored.map((entry) => ({ ...entry, score: entry.score + (fuzzyScore(query, entry.item.label) ?? -500) })).sort((a, b) => b.score - a.score || a.index - b.index)
    const groups = new Map<string, CommandPaletteItem[]>()
    for (const { item } of ranked.slice(0, max)) {
        const key = item.group ?? UNGROUPED
        const row: CommandPaletteItem = { id: item.id, label: item.label, ...(item.hint === undefined ? {} : { hint: item.hint }) }
        groups.set(key, [...(groups.get(key) ?? []), row])
    }
    return [...groups.entries()].map(([key, rows]) => ({ id: key === UNGROUPED ? "ungrouped" : `group:${key}`, label: key === UNGROUPED ? "" : key, items: rows }))
}
