import { collectDefaultMetrics, Counter as PromCounter, Gauge as PromGauge, Histogram as PromHistogram, Registry } from "@prometheus-io/client"
import { MONITOR_ERROR_CODES, MonitorError } from "../monitor.error.ts"
import type { GaugeRead, GaugeSample } from "../ports.ts"
import type { CatalogEntry, NameRule } from "./catalog.ts"
import { OTHER } from "./definition.ts"
import type { MetricDefinition } from "./definition.ts"

/** The labels of a record as it comes in; a value is checked before it is kept. */
export type RawLabels = Readonly<Record<string, unknown>>

type Instrument = PromCounter<string> | PromGauge<string> | PromHistogram<string>

interface Kept {
    readonly definition: MetricDefinition
    readonly instrument: Instrument
    readonly allowed: ReadonlyMap<string, (value: unknown) => string>
    readonly reads: GaugeRead[]
}

/** The metrics are read again after this time at the earliest, however often they are asked for. */
const READ_EVERY_MS = 10_000

/** The time a read has. */
const READ_WITHIN_MS = 5000

const byList = (values: readonly string[]): ((value: unknown) => string) => {
    const allowed = new Set(values)
    return (value) => (typeof value === "string" && allowed.has(value) ? value : OTHER)
}

/** Keeps the values it has seen, up to the most the rule grants: what the code declares is finite, and this holds when it turns out not to be. */
const byRule = ({ accepts, most }: NameRule): ((value: unknown) => string) => {
    const seen = new Set<string>()
    return (value) => {
        if (typeof value !== "string" || !accepts.test(value)) return OTHER
        if (seen.has(value)) return value
        if (seen.size >= most) return OTHER
        seen.add(value)
        return value
    }
}

const instrumentOf = ({ kind, name, help, labels, buckets }: MetricDefinition, registry: Registry): Instrument => {
    const config = { name, help, labelNames: Object.keys(labels), registers: [registry] }
    if (kind === "counter") return new PromCounter(config)
    if (kind === "gauge") return new PromGauge(config)
    return new PromHistogram({ ...config, ...(buckets === undefined ? {} : { buckets: [...buckets] }) })
}

const within = async <T>(work: Promise<T>, ms: number): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Error(`no answer within ${String(ms)} ms`)) }, ms)
    })
    try {
        return await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

/** What the registry reports of its own troubles. */
export interface RegistryEvents {
    /** A metric is used that nobody registered. */
    unknown(name: string): void
    /** A gauge could not be read. */
    readFailed(name: string, cause: unknown): void
}

/** The one registry of a process, never a global one: two apps in one test process do not collide. */
export class MetricsRegistry {
    readonly #registry = new Registry()
    readonly #kept = new Map<string, Kept>()
    readonly #events: RegistryEvents
    readonly #now: () => number
    readonly #readWithinMs: number
    #readAt = Number.NEGATIVE_INFINITY
    #reading: Promise<void> | undefined

    constructor(events: RegistryEvents, now: () => number, readWithinMs = READ_WITHIN_MS) {
        this.#events = events
        this.#now = now
        this.#readWithinMs = readWithinMs
    }

    /** Adds the numbers Node gives of itself. */
    withProcess(): void {
        collectDefaultMetrics({ register: this.#registry })
    }

    /** Adds a metric of an app. */
    add(definition: MetricDefinition): void {
        this.#keep(definition, {})
    }

    /** Adds the metrics of a catalog of the package. */
    addCatalog(entries: Readonly<Record<string, CatalogEntry>>): void {
        for (const { definition, rules } of Object.values(entries)) this.#keep(definition, rules)
    }

    count(name: string, labels: RawLabels, by: number): void {
        const kept = this.#find(name)
        if (kept?.instrument instanceof PromCounter && Number.isFinite(by) && by >= 0) kept.instrument.inc(this.#checked(kept, labels), by)
    }

    /** Moves a gauge up or down. */
    move(name: string, labels: RawLabels, by: number): void {
        const kept = this.#find(name)
        if (kept?.instrument instanceof PromGauge && Number.isFinite(by)) kept.instrument.inc(this.#checked(kept, labels), by)
    }

    set(name: string, labels: RawLabels, value: number): void {
        const kept = this.#find(name)
        if (kept?.instrument instanceof PromGauge && Number.isFinite(value)) kept.instrument.set(this.#checked(kept, labels), value)
    }

    observe(name: string, labels: RawLabels, value: number): void {
        const kept = this.#find(name)
        if (kept?.instrument instanceof PromHistogram && Number.isFinite(value)) kept.instrument.observe(this.#checked(kept, labels), Math.max(0, value))
    }

    /** Hands over a read of a gauge; several reads of one add up. */
    read(name: string, read: GaugeRead): void {
        const kept = this.#find(name)
        if (kept?.instrument instanceof PromGauge) kept.reads.push(read)
    }

    /** The names of everything registered, those of Node among them. */
    names(): readonly string[] {
        return this.#registry.getMetricsAsArray().map(({ name }) => name)
    }

    /** Reads the gauges that are due and writes everything out. */
    async text(): Promise<string> {
        await this.#refresh()
        return this.#registry.metrics()
    }

    /** The type of what `text` answers. */
    get contentType(): string {
        return this.#registry.contentType
    }

    #keep(definition: MetricDefinition, rules: Readonly<Partial<Record<string, NameRule>>>): void {
        const { name, labels } = definition
        if (this.#kept.has(name)) throw new MonitorError(MONITOR_ERROR_CODES.MetricInvalid, { name, why: "two metrics have this name" })
        const allowed = new Map(Object.entries(labels).map(([label, values]) => {
            const rule = rules[label]
            return [label, rule === undefined ? byList(values) : byRule(rule)]
        }))
        this.#kept.set(name, { definition, instrument: instrumentOf(definition, this.#registry), allowed, reads: [] })
    }

    #find(name: string): Kept | undefined {
        const kept = this.#kept.get(name)
        if (kept === undefined) this.#events.unknown(name)
        return kept
    }

    #checked({ allowed }: Kept, labels: RawLabels): Record<string, string> {
        return Object.fromEntries([...allowed].map(([label, accept]) => [label, accept(labels[label])]))
    }

    async #refresh(): Promise<void> {
        if (this.#reading !== undefined) return this.#reading
        if (this.#now() - this.#readAt < READ_EVERY_MS) return
        this.#reading = Promise.all([...this.#kept.values()].filter(({ reads }) => reads.length > 0).map((kept) => this.#readGauge(kept))).then(() => undefined)
        try {
            await this.#reading
        } finally {
            this.#readAt = this.#now()
            this.#reading = undefined
        }
    }

    /** What could not be read is not there: an old number would say that all is well. */
    async #readGauge(kept: Kept): Promise<void> {
        const { definition, instrument, reads } = kept
        const answers = await Promise.all(reads.map(async (read): Promise<readonly GaugeSample[]> => {
            try {
                return (await within(Promise.resolve().then(read), this.#readWithinMs)) ?? []
            } catch (cause) {
                this.#events.readFailed(definition.name, cause)
                return []
            }
        }))
        if (!(instrument instanceof PromGauge)) return
        instrument.reset()
        // a gauge without labels stands at 0 after a reset, which would be a number nobody read
        if (Object.keys(definition.labels).length === 0) instrument.remove()
        for (const { labels, value } of answers.flat()) if (Number.isFinite(value)) instrument.inc(this.#checked(kept, labels), value)
    }
}
