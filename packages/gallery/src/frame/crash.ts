// What is drawn when the app's code throws, as Next does it: the nearest `error` file above the throw, inside the layouts that stand over that file.
import type * as ReactModule from "react"
import type { ComponentClass, ComponentType, ReactNode } from "react"

const digestOf = (error: unknown): string => (error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : "")

/** What the stand-in of `next/navigation` throws for `notFound()`, by the mark Next gives it. */
export const isNotFound = (error: unknown): boolean => digestOf(error) === "NEXT_HTTP_ERROR_FALLBACK;404"

/** A throw that is no failure, `notFound()` or `redirect()`: no error file catches it. */
export const isSignal = (error: unknown): boolean => isNotFound(error) || digestOf(error).startsWith("NEXT_REDIRECT;")

/** What Next tells the browser of an error of the server: its own words stay there. */
const SERVED = "An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details. A digest property is included on this error instance which may provide additional details about the nature of the error."

/** An error a server component threw, as its error file gets it: with a `digest`, the same at each draw, and without its words. */
export function servedError(error: unknown): Error {
    if (error instanceof Error && digestOf(error) !== "") return error
    const cause = error instanceof Error ? error : new Error(String(error))
    let hash = 5381
    for (const letter of cause.message) hash = (Math.imul(hash, 33) ^ (letter.codePointAt(0) ?? 0)) >>> 0
    return Object.assign(new Error(SERVED, { cause }), { digest: String(hash) })
}

/** What an error says to the reader of the gallery: for one of the server, what was thrown there. */
export function reasonOf(error: unknown): string {
    if (!(error instanceof Error)) return String(error)
    return error.message === SERVED && error.cause instanceof Error ? error.cause.message : error.message
}

export interface Nested {
    readonly file: string
    readonly isError: boolean
}

const depthOf = (file: string): number => file.split("/").length

/** The layouts and error files round a page, the innermost first: the error file of a folder stands inside the layout of that folder, so it never catches that layout. */
export const nestOf = (layouts: readonly string[], errors: readonly string[]): Nested[] =>
    [...errors.map((file) => ({ file, isError: true })), ...layouts.map((file) => ({ file, isError: false }))].sort((one, other) => depthOf(other.file) - depthOf(one.file) || Number(other.isError) - Number(one.isError))

/** The props Next gives an error file. `retry` is the name since 16.3, 16.2 had `unstable_retry`; a frame has no server to ask again, so all three draw once more. */
export const errorProps = (error: unknown, again: () => void): Readonly<Record<string, unknown>> => ({ error, reset: again, retry: again, unstable_retry: again })

interface BoundaryProps {
    readonly file: ComponentType<Readonly<Record<string, unknown>>>
    readonly onCrash: (error: unknown) => void
    readonly children?: ReactNode
}

interface BoundaryState {
    readonly caught: { readonly error: unknown } | null
}

/** The boundary of an error file, made with the app's own React. */
export function boundaryOf(React: Pick<typeof ReactModule, "Component" | "createElement" | "Suspense">): ComponentClass<BoundaryProps, BoundaryState> {
    return class Boundary extends React.Component<BoundaryProps, BoundaryState> {
        override state: BoundaryState = { caught: null }

        static getDerivedStateFromError(error: unknown): BoundaryState {
            if (isSignal(error)) throw error
            return { caught: { error } }
        }

        override componentDidCatch(error: unknown): void {
            this.props.onCrash(error)
        }

        readonly again = (): void => {
            this.setState({ caught: null })
        }

        override render(): ReactNode {
            const { caught } = this.state
            if (caught === null) return this.props.children
            return React.createElement(React.Suspense, { fallback: null }, React.createElement(this.props.file, errorProps(caught.error, this.again)))
        }
    }
}
