import type { Counter, Gauge, Histogram, LabelLists, LabelsOf, NoLabels } from "./metrics/definition.ts"

/** One value of a gauge that is read when the metrics are asked for. */
export interface GaugeSample<L extends LabelLists = LabelLists> {
    readonly labels: LabelsOf<L>
    readonly value: number
}

/** Reads a gauge; `undefined` leaves it out this time. */
export type GaugeRead<L extends LabelLists = LabelLists> = () => readonly GaugeSample<L>[] | undefined | Promise<readonly GaugeSample<L>[] | undefined>

/** The arguments after the metric: the labels may be left out only when it has none. */
export type CountArguments<L extends LabelLists> = L extends NoLabels ? [labels?: LabelsOf<L>, by?: number] : [labels: LabelsOf<L>, by?: number]

/** What a fault that was caught is reported with. */
export interface ReportContext {
    /** A name of the code, as `purchase.receipt-failed`; never a sentence. */
    readonly event: string
}

/** What the code of an app monitors with. Nothing here throws, and nothing waits for a server. */
export interface Monitor {
    /** Adds to a counter, one unless `by` says more. */
    count<L extends LabelLists>(metric: Counter<L>, ...rest: CountArguments<L>): void
    /** Sets a gauge. */
    set<L extends LabelLists>(metric: Gauge<L>, labels: LabelsOf<L>, value: number): void
    /** Records one value of a histogram. */
    observe<L extends LabelLists>(metric: Histogram<L>, labels: LabelsOf<L>, value: number): void
    /** Hands over the read of a gauge, once, when the app starts. It runs only when the metrics are asked for. */
    read<L extends LabelLists>(metric: Gauge<L>, read: GaugeRead<L>): void
    /** Runs a call to somebody else and measures it under a name of the business. Its answer and its failure pass through unchanged. */
    outbound<T>(peer: string, operation: string, work: () => Promise<T>): Promise<T>
    /** Reports a fault that was caught and must still be known. */
    report(cause: unknown, context: ReportContext): void
}

/** Where a fault was seen. */
export const ERROR_SOURCES = ["request", "graphql", "job", "event", "process", "reported"] as const

/** One of `ERROR_SOURCES`. */
export type ErrorSource = (typeof ERROR_SOURCES)[number]

/** What is known of the moment of a fault. */
export interface ErrorContext {
    readonly source: ErrorSource
    /** The template of the route, the field, the job or the event. */
    readonly name?: string
    /** The queue of a job. */
    readonly queue?: string
    /** The event `report` was given. */
    readonly event?: string
    readonly correlationId?: string
    readonly traceId?: string
    /** Sent even when it is a refusal: the app asked for it. */
    readonly forced?: true
    /** The internal id of the account, and nothing else of a person. */
    readonly accountId?: string
}

/** What became of a fault: handed to the sender, a refusal, already seen, over the limit of a minute, or nobody to send it to. */
export type CaptureOutcome = "sent" | "refusal" | "seen" | "limited" | "off"

/** Sends faults to the tracker. */
export interface ErrorReporter {
    /** Never throws and never waits. */
    capture(cause: unknown, context: ErrorContext): CaptureOutcome
    /** Waits until what was captured has left, or the time is over. */
    flush(timeoutMs: number): Promise<void>
}

/** Which side of a call a span stands on. */
export type SpanKind = "server" | "client" | "producer" | "consumer" | "internal"

/** What a span starts with. */
export interface SpanStart {
    readonly name: string
    readonly kind: SpanKind
    readonly attributes?: Readonly<Record<string, string | number>>
    /** The `traceparent` that came in. */
    readonly parent?: string
}

/** A span that runs. */
export interface OpenSpan {
    /** Gives it the name that is known only at the end, as the route. */
    rename(name: string): void
    set(key: string, value: string | number): void
    end(failed?: boolean): void
    /** What goes out with a call made under it. */
    readonly traceparent: string
}

/** Opens spans. Without an endpoint it does nothing at all. */
export interface Tracer {
    start(input: SpanStart): OpenSpan
    /** Runs `work` under the span. */
    run<T>(span: OpenSpan, work: () => T): T
    /** Puts everything that follows in this asynchronous scope under the span. */
    enter(span: OpenSpan): void
    /** The `traceparent` of the running span. */
    traceparent(): string | undefined
    fields(): { readonly traceId: string; readonly spanId: string } | undefined
    shutdown(timeoutMs: number): Promise<void>
}

/** A part of the package that sends something. */
export const MONITOR_PARTS = ["errors", "traces", "vitals"] as const

/** One of `MONITOR_PARTS`. */
export type MonitorPart = (typeof MONITOR_PARTS)[number]

/** What became of something a part had to send. */
export const PART_OUTCOMES = ["sent", "dropped", "failed"] as const

/** One of `PART_OUTCOMES`. */
export type PartOutcome = (typeof PART_OUTCOMES)[number]

/** What the parts that send take from the rest of the package. */
export interface MonitorSeams {
    /** The time, in milliseconds. */
    now(): number
    /** Counts what became of something a part had to send. */
    settled(part: MonitorPart, outcome: PartOutcome, count: number): void
    /** One line in the log of the app, at most once a minute for each event. */
    warn(event: string, fields?: Readonly<Record<string, unknown>>): void
    /** Runs `work` so that the calls it makes are neither measured nor traced: a sender does not watch itself. */
    quietly<T>(work: () => T): T
}
