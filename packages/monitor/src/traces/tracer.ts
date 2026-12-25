import { AsyncLocalStorage } from "node:async_hooks"
import type { Context, Span, SpanKind as ApiKind, SpanStatusCode } from "@opentelemetry/api"
import { nameOf } from "../errors/scrub.ts"
import type { MonitorSeams, OpenSpan, SpanKind, SpanStart, Tracer } from "../ports.ts"
import { countedQueue } from "./counted-exporter.ts"
import { NO_TRACER } from "./none.ts"
import { parseTraceparent } from "./traceparent.ts"

const DEFAULT_RATIO = 0.1

/** So many finished spans may wait for the collector; one more is dropped. */
const WAIT_AT_MOST = 2_048
const BATCH = 512
const BATCH_EVERY_MS = 2_000
const SEND_TIMEOUT_MS = 5_000

/** What a tracer is made for. */
export interface TracerOptions {
    /** The base address of the collector; without it nothing of OpenTelemetry is loaded. */
    readonly endpoint?: string | undefined
    /** The share of the traces that is kept, 0 to 1. */
    readonly ratio?: number | undefined
    readonly app: string
    readonly env: string
    readonly version: string
    /** The name of this process among those of the app; the app itself when it has one process. */
    readonly service?: string | undefined
}

const sampledFlag = (span: Span): string => ((span.spanContext().traceFlags & 1) === 1 ? "01" : "00")

const parentOf = (span: Span): string => {
    const { traceId, spanId } = span.spanContext()
    return `00-${traceId}-${spanId}-${sampledFlag(span)}`
}

/** A name of one or two words of the code, as `GET /orders/:id`. */
const spanNameOf = (name: string): string => name.split(" ", 2).map(nameOf).join(" ")

/** A span of the package with the context that work under it runs in. */
class RunningSpan implements OpenSpan {
    readonly #span: Span
    readonly #failed: SpanStatusCode
    readonly context: Context

    constructor(span: Span, context: Context, failed: SpanStatusCode) {
        this.#span = span
        this.context = context
        this.#failed = failed
    }

    get traceparent(): string {
        return parentOf(this.#span)
    }

    rename(name: string): void {
        if (this.#span.isRecording()) this.#span.updateName(spanNameOf(name))
    }

    set(key: string, value: string | number): void {
        if (this.#span.isRecording()) this.#span.setAttribute(key, typeof value === "string" ? nameOf(value) : value)
    }

    end(failed = false): void {
        // No message: what an error says stands in the tracker, scrubbed, and nowhere else.
        if (failed) this.#span.setStatus({ code: this.#failed })
        this.#span.end()
    }
}

/**
 * The tracer of an app with a collector. OpenTelemetry is loaded here and only here, and nothing is registered with it globally. Whether a
 * trace is kept follows from its id alone: both sides of a queue decide the same, and no caller from outside can ask for one.
 */
export const loadTracer = async (options: TracerOptions, seams: MonitorSeams): Promise<Tracer> => {
    if (options.endpoint === undefined) return NO_TRACER
    const [api, sdk, { resourceFromAttributes }, { OTLPTraceExporter }] = await Promise.all([
        import("@opentelemetry/api"),
        import("@opentelemetry/sdk-trace"),
        import("@opentelemetry/resources"),
        import("@opentelemetry/exporter-trace-otlp-http"),
    ])
    const queue = countedQueue(new OTLPTraceExporter({ url: `${options.endpoint.replace(/\/+$/u, "")}/v1/traces`, timeoutMillis: SEND_TIMEOUT_MS, concurrencyLimit: 2 }), WAIT_AT_MOST, seams)
    const batches = new sdk.BatchSpanProcessor({ exporter: queue.exporter, maxQueueSize: WAIT_AT_MOST, maxExportBatchSize: BATCH, scheduledDelayMillis: BATCH_EVERY_MS, exportTimeoutMillis: SEND_TIMEOUT_MS })
    const provider = new sdk.TracerProvider({
        sampler: new sdk.TraceIdRatioBasedSampler(options.ratio ?? DEFAULT_RATIO),
        resource: resourceFromAttributes({ "service.name": options.service ?? options.app, "service.namespace": options.app, "service.version": options.version, "deployment.environment.name": options.env }),
        spanProcessors: [queue.bounded(batches)],
    })
    const tracer = provider.getTracer("@starci/monitor")
    const scope = new AsyncLocalStorage<Context>()
    const kinds: Readonly<Record<SpanKind, ApiKind>> = {
        server: api.SpanKind.SERVER,
        client: api.SpanKind.CLIENT,
        producer: api.SpanKind.PRODUCER,
        consumer: api.SpanKind.CONSUMER,
        internal: api.SpanKind.INTERNAL,
    }
    const current = (): Span | undefined => {
        const context = scope.getStore()
        return context === undefined ? undefined : api.trace.getSpan(context)
    }
    const under = (parent: string | undefined): Context => {
        const from = parseTraceparent(parent)
        if (from === undefined) return scope.getStore() ?? api.ROOT_CONTEXT
        return api.trace.setSpanContext(api.ROOT_CONTEXT, { ...from, traceFlags: api.TraceFlags.NONE, isRemote: true })
    }
    return {
        start: ({ name, kind, attributes = {}, parent }: SpanStart) => {
            const context = under(parent)
            const span = tracer.startSpan(spanNameOf(name), { kind: kinds[kind] }, context)
            const running = new RunningSpan(span, api.trace.setSpan(context, span), api.SpanStatusCode.ERROR)
            for (const [key, value] of Object.entries(attributes)) running.set(key, value)
            return running
        },
        run: (span, work) => (span instanceof RunningSpan ? scope.run(span.context, work) : work()),
        enter: (span) => { if (span instanceof RunningSpan) scope.enterWith(span.context) },
        traceparent: () => {
            const span = current()
            return span === undefined ? undefined : parentOf(span)
        },
        fields: () => {
            const span = current()
            if (span === undefined) return undefined
            const { traceId, spanId } = span.spanContext()
            return { traceId, spanId }
        },
        shutdown: async (timeoutMs) => {
            let late: NodeJS.Timeout | undefined
            const over = new Promise<void>((resolve) => { late = setTimeout(resolve, timeoutMs) })
            await Promise.race([provider.shutdown().catch(() => undefined), over])
            clearTimeout(late)
        },
    }
}
