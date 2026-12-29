/** A bounded request for the first page or the page after an opaque cursor. */
export interface PageArgs {
    /** Number of rows to show, excluding the extra row used to detect another page. */
    readonly first: number
    /** Omitted or null for the first page. */
    readonly after?: string | null
}

/** Continuation details for the visible rows of a page. */
export interface PageInfo {
    /** The last visible position, or null for an empty page. */
    readonly endCursor: string | null
    /** Whether the database returned another row after the visible ones. */
    readonly hasNextPage: boolean
}

/** Both ordering keys of a newest-first list, even when multiple rows share a timestamp. */
export interface CursorPosition {
    /** Creation instant at database millisecond precision. */
    readonly createdAt: Date
    /** UUID used to break timestamp ties. */
    readonly id: string
}

/** No position when a cursor cannot be decoded for the requested list. */
export type CursorLookup = CursorPosition | null
