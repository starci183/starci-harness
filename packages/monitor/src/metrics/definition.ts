import { MONITOR_ERROR_CODES, MonitorError } from "../monitor.error.ts"

/** The closed list of values of each label. */
export type LabelLists = Readonly<Record<string, readonly string[]>>

/** The lists of a metric without labels. */
export type NoLabels = Readonly<Record<string, never>>

/** The labels of one record: a value of its list for each label. */
export type LabelsOf<L extends LabelLists> = { readonly [Name in keyof L]: L[Name][number] }

/** What a metric counts as. */
export type MetricKind = "counter" | "gauge" | "histogram"

/** A declared metric. */
export interface MetricDefinition<Kind extends MetricKind = MetricKind, L extends LabelLists = LabelLists> {
    readonly kind: Kind
    /** `<app>_<what>_<unit>`. */
    readonly name: string
    /** One sentence for whoever reads the board. */
    readonly help: string
    readonly labels: L
    /** The upper bounds of a histogram. */
    readonly buckets?: readonly number[]
}

/** A number that only grows. */
export type Counter<L extends LabelLists = LabelLists> = MetricDefinition<"counter", L>

/** A number that goes up and down. */
export type Gauge<L extends LabelLists = LabelLists> = MetricDefinition<"gauge", L>

/** How a value spreads. */
export type Histogram<L extends LabelLists = LabelLists> = MetricDefinition<"histogram", L>

/** What an app writes of a metric. */
export interface MetricInput<L extends LabelLists> {
    readonly name: string
    readonly help: string
    readonly labels?: L
}

/** What an app writes of a histogram. */
export interface HistogramInput<L extends LabelLists> extends MetricInput<L> {
    readonly buckets: readonly number[]
}

/** What a value outside its list is recorded as. */
export const OTHER = "other"

/** The most series one metric may have: every one of them lives in the store for as long as it keeps anything. */
export const MAX_SERIES = 1000

const NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/u
const LABEL_NAME = /^[a-z][a-z0-9_]{0,31}$/u
const LABEL_VALUE = /^[A-Za-z0-9_./:[\]{}-]{1,64}$/u
const RESERVED_NAME = /^(?:starci|http|db|web|nodejs|process)_/u
/** A label that names a person, an id or free text has no closed list, whatever is written in it. */
const OPEN_LABEL = /(?:^|_)(?:id|ids|uuid|email|mail_address|phone|name|user|username|customer|person|account|workspace|ip|url|path|address|token|message|text)$/u
/** Labels Prometheus writes itself: the target's `job` and `instance`, the bucket and the quantile. One of the same name would be renamed on its way in, and no rule would find it. */
const TAKEN_LABEL = /^(?:job|instance|le|quantile|exported_.*)$/u
/** A value that is an id or a phone number: a uuid, a long run of digits, a long run of hex. */
const ID_VALUE = /[0-9a-f]{8}-[0-9a-f]{4}-|\d{8,}|[0-9a-f]{16,}/iu

const refuse = (name: string, why: string): never => {
    throw new MonitorError(MONITOR_ERROR_CODES.MetricInvalid, { name, why })
}

const checkLabels = (name: string, labels: Readonly<Record<string, unknown>>): void => {
    let series = 1
    for (const [label, values] of Object.entries(labels)) {
        if (!LABEL_NAME.test(label)) refuse(name, `label ${label} is not lower case with underscores`)
        if (TAKEN_LABEL.test(label)) refuse(name, `label ${label} is one that Prometheus writes itself`)
        if (OPEN_LABEL.test(label)) refuse(name, `label ${label} says a person, an id or free text, which has no closed list`)
        if (!Array.isArray(values) || values.length === 0) return refuse(name, `label ${label} brings no list of its values`)
        if (new Set(values).size !== values.length) refuse(name, `label ${label} lists a value twice`)
        for (const value of values as unknown[]) {
            if (typeof value !== "string" || !LABEL_VALUE.test(value)) return refuse(name, `value ${JSON.stringify(value)} of label ${label} is no plain name of 64 characters at most`)
            if (ID_VALUE.test(value)) refuse(name, `value ${value} of label ${label} looks like an id or a phone number`)
        }
        series *= values.length
    }
    if (series > MAX_SERIES) refuse(name, `its labels make ${String(series)} series, and ${String(MAX_SERIES)} are the most`)
}

const checkBuckets = (name: string, buckets: readonly number[]): void => {
    if (buckets.length === 0) refuse(name, "it has no buckets")
    if (buckets.some((bucket, index) => !Number.isFinite(bucket) || (index > 0 && bucket <= (buckets[index - 1] ?? 0)))) refuse(name, "its buckets do not rise")
}

const checkName = (kind: MetricKind, name: string, help: string): void => {
    if (!NAME.test(name)) refuse(name, "its name is not <app>_<what>_<unit> in lower case")
    if (kind === "counter" && !name.endsWith("_total")) refuse(name, "the name of a counter ends in _total")
    if (kind !== "counter" && name.endsWith("_total")) refuse(name, "only the name of a counter ends in _total")
    if (/_(?:ms|milliseconds|minutes|hours)$/u.test(name)) refuse(name, "a duration is in seconds and its name ends in _seconds")
    if (help.trim() === "") refuse(name, "it says nothing in help")
}

/** Checks a definition and freezes it. `own` marks a metric of the package, which alone may take a reserved name. */
export const define = <Kind extends MetricKind, L extends LabelLists>(definition: MetricDefinition<Kind, L>, own = false): MetricDefinition<Kind, L> => {
    const { kind, name, help, labels, buckets } = definition
    checkName(kind, name, help)
    if (!own && RESERVED_NAME.test(name)) refuse(name, "names starting with starci_, http_, db_, web_, nodejs_ and process_ are the package's: take sharedMetrics, or start with the name of the app")
    checkLabels(name, labels)
    if (buckets !== undefined) checkBuckets(name, buckets)
    return Object.freeze(definition)
}

const labelsIn = <L extends LabelLists>(input: MetricInput<L>): L => {
    const labels: LabelLists = input.labels ?? {}
    return labels as L
}

/** Declares a number that only grows; its name ends in `_total`. */
export const counter = <const L extends LabelLists = NoLabels>(input: MetricInput<L>): Counter<L> => define({ kind: "counter", name: input.name, help: input.help, labels: labelsIn(input) })

/** Declares a number that goes up and down. */
export const gauge = <const L extends LabelLists = NoLabels>(input: MetricInput<L>): Gauge<L> => define({ kind: "gauge", name: input.name, help: input.help, labels: labelsIn(input) })

/** Declares how a value spreads over its buckets; a duration is in seconds. */
export const histogram = <const L extends LabelLists = NoLabels>(input: HistogramInput<L>): Histogram<L> =>
    define({ kind: "histogram", name: input.name, help: input.help, labels: labelsIn(input), buckets: input.buckets })
