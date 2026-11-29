import type { KnowledgeLanesItem, KnowledgeLink } from "./types.js"

/**
 * The pure model of `KnowledgeLanes`: which step (column) each item stands in and who unlocks whom. No React, no DOM, so an app can read the same steps
 * the roadmap draws (a step caption elsewhere, a sort order).
 */

/** The prerequisites of each item, from the links whose two ends are known items (a self link and a link to an unknown id are dropped), each once. */
export const prerequisitesOf = (items: readonly { readonly id: string }[], links: readonly KnowledgeLink[]): ReadonlyMap<string, readonly string[]> => {
    const known = new Set(items.map((item) => item.id))
    const before = new Map<string, string[]>(items.map((item) => [item.id, []] as const))
    for (const link of links) {
        if (link.from === link.to || !known.has(link.from) || !known.has(link.to)) continue
        const list = before.get(link.to)
        if (list !== undefined && !list.includes(link.from)) list.push(link.from)
    }
    return before
}

/** The items each item unlocks (the reverse of `prerequisitesOf`), in the order the items are given. */
export const unlocksOf = (items: readonly { readonly id: string }[], links: readonly KnowledgeLink[]): ReadonlyMap<string, readonly string[]> => {
    const before = prerequisitesOf(items, links)
    const after = new Map<string, string[]>(items.map((item) => [item.id, []] as const))
    for (const item of items) {
        for (const from of before.get(item.id) ?? []) after.get(from)?.push(item.id)
    }
    return after
}

/**
 * The learning step of every item: 0 with no prerequisites, else one more than the highest step of its prerequisites. Links to unknown ids are ignored.
 * Cycle-safe: a prerequisite met again while its own step is still being worked out (a link that closes a cycle) counts for nothing, so every item of a
 * cycle still gets a finite step and the walk ends.
 */
export const stepsOf = (items: readonly { readonly id: string }[], links: readonly KnowledgeLink[]): ReadonlyMap<string, number> => {
    const before = prerequisitesOf(items, links)
    const steps = new Map<string, number>()
    const walking = new Set<string>()
    const stepOf = (id: string): number => {
        const known = steps.get(id)
        if (known !== undefined) return known
        // A link back into the path being walked closes a cycle: it adds no step.
        if (walking.has(id)) return -1
        walking.add(id)
        let step = 0
        for (const from of before.get(id) ?? []) step = Math.max(step, stepOf(from) + 1)
        walking.delete(id)
        steps.set(id, step)
        return step
    }
    for (const item of items) stepOf(item.id)
    return steps
}

/** Whether an item is a "ready" one: it carries a lesson `number`. */
export const isReady = (item: KnowledgeLanesItem): boolean => item.number !== undefined

/** The order of the items in one cell (or one cluster's list on a phone): ready items first, by their number, then the rest as given. */
export const byReadyFirst = (a: KnowledgeLanesItem, b: KnowledgeLanesItem): number => {
    if (a.number !== undefined && b.number !== undefined) return a.number - b.number
    if (a.number !== undefined) return -1
    if (b.number !== undefined) return 1
    return 0
}
