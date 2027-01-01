// What the build writes of one shape for its frame, and what the frame tells the book. Types only: the builder and the frame both read them.
import type { ShapeKind } from "../shape.ts"

export interface Action {
    readonly click?: string
    readonly eval?: string
    readonly press?: string
    readonly type?: string
    readonly into?: string
    readonly optional?: boolean
    readonly timeout?: number
    readonly settle?: number
}

export interface RestAnswer {
    readonly match: string
    readonly status?: number
    readonly json?: unknown
}

export interface Job {
    readonly id: string
    readonly kind: ShapeKind
    readonly component: string
    readonly select: string | null
    readonly route: { readonly pathname: string; readonly search: string; readonly params: Readonly<Record<string, string | readonly string[]>>; readonly segments: readonly string[] }
    /** Null when the frame draws a layout, the place of the page is striped; and when no page answers the address, `missing` is drawn. */
    readonly page: string | null
    readonly layouts: readonly string[]
    /** The `error` files drawn in place of what throws under them. */
    readonly errors: readonly string[]
    /** Drawn in place of everything, the providers too, when no file of `errors` catches: the first, and the next when that one throws. */
    readonly outer: readonly string[]
    /** Drawn in place of the page when it calls `notFound()`, in its own layouts; a bare one without the app's providers. */
    readonly missing: { readonly page: string; readonly layouts: readonly string[]; readonly errors: readonly string[]; readonly isBare: boolean } | null
    /** Drawn in place of the page because the record is one of that file. `isTried`: the page has its turn first, and its own throw that reaches the file wins. */
    readonly special: {
        readonly kind: "error" | "global-error" | "loading" | "not-found"
        readonly page: string
        readonly layouts: readonly string[]
        readonly errors: readonly string[]
        readonly isBare: boolean
        readonly isTried: boolean
        readonly hasDigest: boolean
    } | null
    /** It may stand for a wait, which may have no words. */
    readonly isLoading: boolean
    readonly now: string | null
    readonly guest: boolean
    /** What the browser remembers when the app starts; words as they are, any other value as JSON. */
    readonly storage: Readonly<Record<string, unknown>>
    readonly waitFor: string | null
    readonly actions: readonly Action[]
    readonly rest: readonly RestAnswer[]
    /** The shape's own answers; `answers.json` lies under them. */
    readonly mock: Readonly<Record<string, unknown>>
    readonly user: { readonly id: string; readonly email: string; readonly name: string }
    /** Paths of this origin the frame may read. */
    readonly assets: readonly string[]
}

export interface Box {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** What a frame posts to the page round it. */
export type FrameMessage =
    | { readonly t: "shape"; readonly phase: "size"; readonly want: number }
    /** The content stands and may be shown; the frame goes on until it is done. */
    | { readonly t: "shape"; readonly phase: "paint"; readonly box: Box; readonly ground: string }
    | { readonly t: "shape"; readonly phase: "done"; readonly ok: true; readonly box: Box; readonly ground: string; readonly warn: readonly string[]; readonly ms: number }
    | { readonly t: "shape"; readonly phase: "done"; readonly ok: false; readonly why: string; readonly ms: number }
