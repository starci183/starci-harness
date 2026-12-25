import type { OpenSpan, Tracer } from "../ports.ts"

const NO_SPAN: OpenSpan = { rename: () => undefined, set: () => undefined, end: () => undefined, traceparent: "" }

/** The tracer of an app without a collector: nothing is loaded, made or kept. */
export const NO_TRACER: Tracer = {
    start: () => NO_SPAN,
    run: (_span, work) => work(),
    enter: () => undefined,
    traceparent: () => undefined,
    fields: () => undefined,
    shutdown: () => Promise.resolve(),
}
