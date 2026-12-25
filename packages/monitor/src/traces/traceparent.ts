const FORM = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/u
const NOTHING = /^0+$/u

/** The two ids of a `traceparent`. */
export interface TraceParent {
    readonly traceId: string
    readonly spanId: string
}

/** Reads a `traceparent` that came in; anything that is none answers nothing. Its flag is not read: whether a trace is kept is decided here. */
export const parseTraceparent = (text: string | undefined): TraceParent | undefined => {
    const [, traceId, spanId] = FORM.exec(text ?? "") ?? []
    if (traceId === undefined || spanId === undefined || NOTHING.test(traceId) || NOTHING.test(spanId)) return undefined
    return { traceId, spanId }
}
