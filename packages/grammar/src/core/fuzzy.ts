/**
 * The vault's matching (0.64.43): a quick switcher, a command palette and the graph's filters find a word the way a person types it,
 * so the match ignores case and accents (a Vietnamese "bang gia" finds "Bảng giá", "d" finds "đ") and takes the letters in order with
 * gaps between them (a subsequence: "bgdv" finds "Bảng giá dịch vụ"). Pure: no React, no DOM.
 */

/** The text folded for matching: lower case, no combining marks, "đ" read as "d". */
export const foldAccents = (text: string): string =>
    text
        .normalize("NFD")
        .replace(/[̀-ͯ]/gu, "")
        .replace(/[đĐ]/gu, "d")
        .toLowerCase()

/** True when the character at `index` starts a word: the first one, or one after a space or a mark of punctuation. */
const startsWord = (text: string, index: number): boolean => index === 0 || /[\s\-_/.:,()[\]|#@]/u.test(text[index - 1] ?? " ")

/**
 * How well `query` matches `text`, or null when it does not: every letter of the query appears in the text in order (spaces in the
 * query are ignored). A higher score is a better match: letters in a row, letters at the start of a word and an early first letter count
 * for more; an empty query matches everything with score 0.
 */
export const fuzzyScore = (query: string, text: string): number | null => {
    const phrase = foldAccents(query).trim().replace(/\s+/gu, " ")
    const needle = phrase.replace(/ /gu, "")
    if (needle === "") return 0
    const hay = foldAccents(text)
    // A plain substring (spaces kept) is the best kind of match: ranked above every scattered one.
    const at = hay.indexOf(phrase)
    if (at >= 0) return 1000 - at + (startsWord(hay, at) ? 100 : 0) + phrase.length * 4
    let score = 0
    let from = 0
    let last = -2
    for (const letter of needle) {
        const index = hay.indexOf(letter, from)
        if (index < 0) return null
        score += 1
        if (index === last + 1) score += 5
        if (startsWord(hay, index)) score += 8
        last = index
        from = index + 1
    }
    const first = hay.indexOf(needle[0] ?? "")
    return score - Math.min(first, 20)
}

/** The items whose text matches the query, best first; equal scores keep the given order. An empty query keeps every item in order. */
export const fuzzyFilter = <T>(items: readonly T[], query: string, textOf: (item: T) => string): T[] => {
    if (query.trim() === "") return [...items]
    return items
        .map((item, index) => ({ item, index, score: fuzzyScore(query, textOf(item)) }))
        .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((entry) => entry.item)
}
