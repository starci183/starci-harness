import type { Counter, Gauge, Histogram, LabelLists, LabelsOf, MetricDefinition } from "../metrics/definition.ts"
import type { GaugeRead, GaugeSample, Monitor, ReportContext } from "../ports.ts"

/** One recorded value. */
export interface TestRecord<L extends LabelLists = LabelLists> {
    readonly labels: LabelsOf<L>
    readonly value: number
}

/** One fault the code reported. */
export interface TestReport extends ReportContext {
    readonly cause: unknown
}

/** A monitor for specs: it is the port the code takes, and it answers what was recorded. No server and no module is needed. */
export interface TestMonitor extends Monitor {
    /** What a histogram was given, in order. */
    observed<L extends LabelLists>(metric: Histogram<L>): readonly TestRecord<L>[]
    /** The sum of a counter, of all its series or of those with these labels. */
    counted<L extends LabelLists>(metric: Counter<L>, labels?: Partial<LabelsOf<L>>): number
    /** What was reported, in order. */
    reported(): readonly TestReport[]
    /** A gauge as it would be scraped now: what was set last for each set of labels, and what its reads answer. */
    scrape<L extends LabelLists>(metric: Gauge<L>): Promise<readonly GaugeSample<L>[]>
}

type Labels = Readonly<Record<string, string>>

interface Entry {
    readonly labels: Labels
    readonly value: number
}

const listOf = <Value>(map: Map<string, Value[]>, name: string): Value[] => {
    const list = map.get(name) ?? []
    map.set(name, list)
    return list
}

const isWithin = (labels: Labels, asked: Readonly<Record<string, string | undefined>>): boolean => Object.entries(asked).every(([name, value]) => value === undefined || labels[name] === value)

/**
 * Makes a monitor for a spec. Where the real one records `other` and goes on, this one throws: at a value outside the closed list, a label that
 * is missing or not declared, and, when it was given the metrics of the app, at one that is not among them.
 */
export const createTestMonitor = (metrics?: readonly MetricDefinition[]): TestMonitor => {
    const values = new Map<string, Entry[]>()
    const reads = new Map<string, GaugeRead[]>()
    const reports: TestReport[] = []

    const known = (metric: MetricDefinition): void => {
        if (metrics !== undefined && !metrics.some(({ name }) => name === metric.name)) throw new Error(`${metric.name} is not among the metrics this monitor was given`)
    }

    const checked = (metric: MetricDefinition, labels: Labels): Labels => {
        known(metric)
        for (const [name, list] of Object.entries(metric.labels)) {
            const value = labels[name]
            if (value === undefined) throw new Error(`${metric.name}: label ${name} is missing`)
            if (!list.includes(value)) throw new Error(`${metric.name}: ${JSON.stringify(value)} is not in the list of label ${name}`)
        }
        for (const name of Object.keys(labels)) if (!Object.hasOwn(metric.labels, name)) throw new Error(`${metric.name}: label ${name} is not declared`)
        return { ...labels }
    }

    const record = (metric: MetricDefinition, labels: Labels, value: number): void => {
        if (!Number.isFinite(value)) throw new Error(`${metric.name}: ${String(value)} is no number to record`)
        listOf(values, metric.name).push({ labels: checked(metric, labels), value })
    }

    return {
        count: (metric, ...[labels, by]) => {
            if (by !== undefined && by < 0) throw new Error(`${metric.name}: a counter only grows`)
            record(metric, labels ?? {}, by ?? 1)
        },
        set: (metric, labels, value) => { record(metric, labels, value) },
        observe: (metric, labels, value) => { record(metric, labels, value) },
        read: (metric, read) => {
            known(metric)
            listOf(reads, metric.name).push(read)
        },
        outbound: (_peer, _operation, work) => work(),
        report: (cause, { event }) => { reports.push({ cause, event }) },
        observed: <L extends LabelLists>(metric: Histogram<L>) => [...(values.get(metric.name) ?? [])] as readonly TestRecord<L>[],
        counted: (metric, labels = {}) => (values.get(metric.name) ?? []).filter((entry) => isWithin(entry.labels, labels)).reduce((sum, { value }) => sum + value, 0),
        reported: () => [...reports],
        scrape: async <L extends LabelLists>(metric: Gauge<L>) => {
            const answers = await Promise.all((reads.get(metric.name) ?? []).map(async (read) => read()))
            const last = new Map((values.get(metric.name) ?? []).map((entry) => [JSON.stringify(entry.labels), entry]))
            for (const { labels, value } of answers.flatMap((answer) => answer ?? [])) {
                const key = JSON.stringify(checked(metric, labels))
                last.set(key, { labels, value: value + (last.get(key)?.value ?? 0) })
            }
            return [...last.values()] as readonly GaugeSample<L>[]
        },
    }
}
