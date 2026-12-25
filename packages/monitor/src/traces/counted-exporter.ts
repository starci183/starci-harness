import type { ReadableSpan, SpanExporter, SpanProcessor } from "@opentelemetry/sdk-trace"
import type { MonitorSeams } from "../ports.ts"

/** What the queue in front of the collector is built from. */
export interface CountedQueue {
    /** The exporter the batches are sent with. */
    readonly exporter: SpanExporter
    /** Puts the bound and the count in front of the batches. */
    readonly bounded: (batches: SpanProcessor) => SpanProcessor
}

/** Counts what became of each span: sent, failed, or dropped because `atMost` of them already wait. A sender does not watch itself. */
export const countedQueue = (exporter: SpanExporter, atMost: number, seams: MonitorSeams): CountedQueue => {
    let waiting = 0
    return {
        exporter: {
            export: (spans: ReadableSpan[], answer) => {
                seams.quietly(() => {
                    exporter.export(spans, (result) => {
                        waiting -= spans.length
                        const arrived = result.error === undefined && !result.code
                        seams.settled("traces", arrived ? "sent" : "failed", spans.length)
                        if (!arrived) seams.warn("monitor.traces.unreachable")
                        answer(result)
                    })
                })
            },
            shutdown: () => exporter.shutdown(),
        },
        bounded: (batches) => ({
            onStart: (span, context) => { batches.onStart(span, context) },
            onEnd: (span) => {
                if (waiting >= atMost) {
                    seams.settled("traces", "dropped", 1)
                    return
                }
                waiting += 1
                batches.onEnd(span)
            },
            forceFlush: () => batches.forceFlush(),
            shutdown: () => batches.shutdown(),
        }),
    }
}
