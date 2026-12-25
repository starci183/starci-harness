import type { IncomingMessage } from "node:http"
import type { VitalsPages } from "./browser/vitals.contract.ts"
import { MonitorBus } from "./bus.ts"
import { createErrorReporter, isRefusal } from "./errors/index.ts"
import { MONITOR_LOG_EVENTS, quietly, QuietLog, textOf } from "./host.ts"
import type { MonitorLogger } from "./host.ts"
import { MonitorJobs } from "./jobs.ts"
import { BUS_CATALOG, CATALOG, JOBS_CATALOG } from "./metrics/catalog.ts"
import type { Counter, Gauge, Histogram, LabelLists, LabelsOf, MetricDefinition } from "./metrics/definition.ts"
import { MetricsRegistry } from "./metrics/registry.ts"
import type { MonitorConfig } from "./monitor.config.ts"
import type { CountArguments, ErrorContext, ErrorReporter, GaugeRead, Monitor, MonitorPart, MonitorSeams, PartOutcome, ReportContext, Tracer } from "./ports.ts"
import { correlationIdOf, currentScope } from "./scope.ts"
import { OutboundCalls } from "./seams/http-client.ts"
import type { Peers } from "./seams/http-client.ts"
import { routeOf } from "./seams/http-server.ts"
import type { SeamParts } from "./seams/http-server.ts"
import { guardTracer } from "./tracer.guard.ts"
import { loadTracer, NO_TRACER } from "./traces/index.ts"
import { parentOf } from "./traces/parent.ts"

/** What the core of a process is made of. */
export interface MonitorCoreOptions extends MonitorConfig {
    /** Every metric the app declares. */
    readonly metrics?: readonly MetricDefinition[]
    /** The names of the hosts the app calls; any other host is `other`. */
    readonly peers?: Peers
    /** The pages of each web app whose vitals this process takes; absent: it takes none. */
    readonly vitals?: VitalsPages
    /** The correlation id of the running work, from the logging of the app. */
    readonly correlationId?: () => string | undefined
    /** The internal id of the account of a request, and nothing else of a person. */
    readonly accountOf?: (request: IncomingMessage) => string | undefined
}

const hostsOf = ({ errors, traces }: MonitorConfig): readonly string[] => [errors?.dsn, traces?.endpoint].filter((address) => address !== undefined).map((address) => new URL(address).hostname)

/** Everything one process monitors with: one registry, one reporter and one tracer. */
export class MonitorCore implements Monitor {
    readonly registry: MetricsRegistry
    readonly log: QuietLog
    readonly reporter: ErrorReporter
    readonly tracer: Tracer
    readonly parts: SeamParts
    readonly calls: OutboundCalls
    readonly jobs: MonitorJobs
    readonly bus: MonitorBus
    readonly #options: MonitorCoreOptions

    private constructor(options: MonitorCoreOptions, log: QuietLog, registry: MetricsRegistry, seams: MonitorSeams, tracer: Tracer) {
        this.#options = options
        this.log = log
        this.registry = registry
        this.tracer = tracer
        const { app, env, version, commit, errors } = options
        this.reporter = createErrorReporter({ app, env, release: `${app}@${version}`, commit, ...(errors === undefined ? {} : { dsn: errors.dsn }) }, seams)
        this.parts = { registry, tracer, log, elapsed: () => performance.now() }
        this.calls = new OutboundCalls(this.parts, options.peers ?? {}, hostsOf(options))
        const capture = (cause: unknown, context: ErrorContext): void => { this.capture(cause, context) }
        this.jobs = new MonitorJobs(registry, tracer, log, capture, Date.now)
        this.bus = new MonitorBus(registry, log, capture)
    }

    /** Builds it. A metric that breaks the law refuses the start here. */
    static async create(options: MonitorCoreOptions, logger: MonitorLogger): Promise<MonitorCore> {
        const log = new QuietLog(logger, Date.now)
        const registry = new MetricsRegistry({
            unknown: (name) => { log.warn(`${MONITOR_LOG_EVENTS.MetricUnknown}:${name}`, { name }) },
            readFailed: (name, cause) => { log.warn(`${MONITOR_LOG_EVENTS.ReadFailed}:${name}`, { name, error: textOf(cause) }) },
        }, Date.now)
        for (const catalog of [CATALOG, JOBS_CATALOG, BUS_CATALOG]) registry.addCatalog(catalog)
        for (const metric of options.metrics ?? []) registry.add(metric)
        registry.withProcess()
        const { app, env, version, commit } = options
        registry.set(CATALOG.build.definition.name, { app, env, version, commit }, 1)
        const seams: MonitorSeams = {
            now: Date.now,
            settled: (part, outcome, count) => { registry.count(CATALOG.parts.definition.name, { part, outcome }, count) },
            warn: (event, fields) => { log.warn(event, fields) },
            quietly,
        }
        const tracer = options.traces === undefined ? NO_TRACER : guardTracer(await loadTracer({ ...options.traces, app, env, version }, seams), log, NO_TRACER)
        return new MonitorCore(options, log, registry, seams, tracer)
    }

    count<L extends LabelLists>(metric: Counter<L>, ...[labels, by]: CountArguments<L>): void {
        this.log.guard("metrics", () => { this.registry.count(metric.name, labels ?? {}, by ?? 1) })
    }

    set<L extends LabelLists>(metric: Gauge<L>, labels: LabelsOf<L>, value: number): void {
        this.log.guard("metrics", () => { this.registry.set(metric.name, labels, value) })
    }

    observe<L extends LabelLists>(metric: Histogram<L>, labels: LabelsOf<L>, value: number): void {
        this.log.guard("metrics", () => { this.registry.observe(metric.name, labels, value) })
    }

    read<L extends LabelLists>(metric: Gauge<L>, read: GaugeRead<L>): void {
        this.log.guard("metrics", () => { this.registry.read(metric.name, read) })
    }

    outbound<T>(peer: string, operation: string, work: () => Promise<T>): Promise<T> {
        return this.calls.outbound(peer, operation, work, isRefusal)
    }

    report(cause: unknown, { event }: ReportContext): void {
        this.capture(cause, { source: "reported", event, forced: true })
    }

    /** Counts what became of something a part had to send. */
    partSettled(part: MonitorPart, outcome: PartOutcome): void {
        this.log.guard(part, () => { this.registry.count(CATALOG.parts.definition.name, { part, outcome }, 1) })
    }

    /** Hands a fault to the reporter with what is known of the running work, and counts it unless it is a refusal or was seen before. */
    capture(cause: unknown, context: ErrorContext): void {
        this.log.guard("errors", () => {
            const scope = currentScope()
            const { correlationId: ofApp, accountOf } = this.#options
            const correlationId = context.correlationId ?? correlationIdOf(scope, ofApp)
            const accountId = scope?.pair === undefined ? undefined : accountOf?.(scope.pair.request)
            const name = context.name ?? (scope?.pair === undefined ? undefined : routeOf(scope.pair.request))
            const traceId = this.#traceIdOf(correlationId)
            const outcome = this.reporter.capture(cause, {
                ...context,
                ...(name === undefined ? {} : { name }),
                ...(correlationId === undefined ? {} : { correlationId }),
                ...(traceId === undefined ? {} : { traceId }),
                ...(accountId === undefined ? {} : { accountId }),
            })
            if (outcome !== "refusal" && outcome !== "seen") this.registry.count(CATALOG.errors.definition.name, { source: context.source }, 1)
        })
    }

    /** The trace of the running work, else the one the correlation id belongs to: a job is settled after its span ended. */
    #traceIdOf(correlationId: string | undefined): string | undefined {
        if (this.tracer === NO_TRACER) return undefined
        return this.tracer.fields()?.traceId ?? (correlationId === undefined ? undefined : parentOf(correlationId).split("-")[1])
    }
}
