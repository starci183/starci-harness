import type { QuietLog } from "./host.ts"
import type { OpenSpan, Tracer } from "./ports.ts"

/** A tracer whose failures end in the log: what runs under a span is a request or a job, and neither may fail for it. `off` is what a span is made of when none could be opened. */
export const guardTracer = (tracer: Tracer, log: QuietLog, off: Tracer): Tracer => {
    const inner = new WeakMap<OpenSpan, OpenSpan>()
    const guard = (work: () => void): void => { log.guard("traces", work) }
    const wrap = (span: OpenSpan): OpenSpan => {
        const wrapped: OpenSpan = {
            traceparent: span.traceparent,
            rename: (name) => { guard(() => { span.rename(name) }) },
            set: (key, value) => { guard(() => { span.set(key, value) }) },
            end: (failed) => { guard(() => { span.end(failed) }) },
        }
        inner.set(wrapped, span)
        return wrapped
    }
    return {
        start: (input) => {
            let span: OpenSpan | undefined
            guard(() => { span = wrap(tracer.start(input)) })
            return span ?? off.start(input)
        },
        run: (span, work) => {
            const own = inner.get(span)
            return own === undefined ? work() : tracer.run(own, work)
        },
        enter: (span) => {
            const own = inner.get(span)
            if (own !== undefined) guard(() => { tracer.enter(own) })
        },
        traceparent: () => tracer.traceparent(),
        fields: () => {
            try {
                return tracer.fields()
            } catch {
                return undefined
            }
        },
        shutdown: async (timeoutMs) => {
            try {
                await tracer.shutdown(timeoutMs)
            } catch {
                // what could not be sent any more is lost, and the process ends all the same
            }
        },
    }
}
