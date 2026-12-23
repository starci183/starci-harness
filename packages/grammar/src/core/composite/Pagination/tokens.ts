import type { PaginationToken } from "./index.js"

// Which pages a pagination shows: plain values, which a server component can read too.

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)

/** The page tokens drawn for one position: first, last, the current window and collapsed gaps. */
export const paginationTokens = (page: number, pageCount: number, siblingCount = 1): ReadonlyArray<PaginationToken> => {
    const count = Math.max(0, Math.floor(pageCount))
    const current = Math.min(Math.max(1, Math.floor(page)), Math.max(1, count))
    if (count <= siblingCount * 2 + 5) return range(1, count)
    const left = Math.max(current - siblingCount, 1)
    const right = Math.min(current + siblingCount, count)
    const showStart = left > 2
    const showEnd = right < count - 1
    const edge = 3 + siblingCount * 2
    if (!showStart && showEnd) return [...range(1, edge), "end-ellipsis", count]
    if (showStart && !showEnd) return [1, "start-ellipsis", ...range(count - edge + 1, count)]
    return [1, "start-ellipsis", ...range(left, right), "end-ellipsis", count]
}
