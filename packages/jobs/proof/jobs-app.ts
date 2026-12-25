import "reflect-metadata"
import { randomUUID } from "node:crypto"
import { Module } from "@nestjs/common"
import type { DynamicModule, INestApplicationContext } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import type { EntityManager } from "typeorm"
import { EFFECTS, FencedProcessor, JOB_CLAIMS, JOB_PROCESSOR_REGISTRY, JOB_STATES, JobsModule, PARKED_JOB_RESUME_REQUESTS, QUEUE_OUTBOX } from "../src/index.ts"
import type {
    ClaimedJob,
    Effects,
    FlowAlerts,
    JobClaims,
    JobDefinition,
    JobProcessorRegistry,
    JobStates,
    JobsLogFields,
    JobsWorkerOptions,
    ParkedFlowAlert,
    ParkedJobResumeRequestsService,
    QueueOutbox,
    QueueWriteOptions,
} from "../src/index.ts"
import { ProofClock } from "./queue-app.ts"
import type { ProofRedis, ProofStore } from "./world.ts"

const MANAGER = Symbol("proof.manager")
const LOGGER = Symbol("proof.logger")
const CLOCK = Symbol("proof.clock")
const ALERTS = Symbol("proof.alerts")

/** What an app of the proof provides itself: its connection, logger, clock and alerts. */
class ProofHostModule {
    readonly kind = "proof-host"
}
Module({})(ProofHostModule)

class ProofAppModule {
    readonly kind = "proof-app"
}
Module({})(ProofAppModule)

/** A processor made of its declaration and its work. */
export class ProofProcessor extends FencedProcessor {
    readonly queue: string
    readonly job: string
    readonly definition: JobDefinition<object>
    readonly #work: (job: ClaimedJob) => Promise<void>

    constructor(definition: JobDefinition<object>, work: (job: ClaimedJob) => Promise<void>) {
        super()
        this.queue = definition.queue
        this.job = definition.name
        this.definition = definition
        this.#work = work
    }

    process(job: ClaimedJob): Promise<void> {
        return this.#work(job)
    }
}

/** What a proof app is made with. */
export interface JobsAppInput {
    readonly manager: EntityManager
    readonly schema: string
    readonly redis: Pick<ProofRedis, "host" | "port">
    readonly prefix: string
    readonly clock?: ProofClock
    readonly options?: Partial<JobsWorkerOptions>
}

/** One process of an app that runs `JobsModule` through Nest. */
export class JobsApp {
    readonly alerts: ParkedFlowAlert[] = []
    readonly events: { readonly event: string; readonly cause?: unknown; readonly fields?: JobsLogFields | undefined }[] = []
    readonly #input: JobsAppInput
    readonly #processors: ProofProcessor[] = []
    #context: INestApplicationContext | undefined

    constructor(input: JobsAppInput) {
        this.#input = input
    }

    /** Runs `work` for the jobs of the declaration. */
    runs(definition: JobDefinition<object>, work: (job: ClaimedJob) => Promise<void>): this {
        this.#processors.push(new ProofProcessor(definition, work))
        return this
    }

    /** Starts as an app does; `client` starts one that only writes and asks. */
    async start(mode: "worker" | "client" = "worker"): Promise<this> {
        const { manager, schema, redis, prefix, clock = new ProofClock(), options = {} } = this.#input
        const logger = {
            info: (event: string, fields?: JobsLogFields): void => { this.events.push({ event, fields }) },
            warn: (event: string, fields?: JobsLogFields): void => { this.events.push({ event, fields }) },
            error: (event: string, cause: unknown, fields?: JobsLogFields): void => { this.events.push({ event, cause, fields }) },
        }
        const alerts: FlowAlerts = { raise: (alert) => { this.alerts.push(alert); return Promise.resolve() } }
        const host: DynamicModule = {
            module: ProofHostModule,
            global: true,
            providers: [{ provide: MANAGER, useValue: manager }, { provide: LOGGER, useValue: logger }, { provide: CLOCK, useValue: clock }, { provide: ALERTS, useValue: alerts }],
            exports: [MANAGER, LOGGER, CLOCK, ALERTS],
        }
        const common = { isGlobal: true, connection: MANAGER, schema, host: { logger: LOGGER, clock: CLOCK } }
        const jobs = mode === "client"
            ? JobsModule.register({ ...common, mode })
            : JobsModule.register({
                  ...common,
                  alerts: ALERTS,
                  redisHost: redis.host,
                  redisPort: redis.port,
                  redisDb: 0,
                  prefix,
                  relayIntervalMs: 50,
                  relayBatch: 50,
                  concurrency: 5,
                  schedulers: [],
                  workerId: `worker-${randomUUID()}`,
                  leaseMs: 60_000,
                  build: "build-1",
                  ...options,
              })
        const register = {
            provide: Symbol("proof.register"),
            useFactory: (registry: JobProcessorRegistry) => ({ onModuleInit: () => { for (const processor of this.#processors) registry.add(processor) } }),
            inject: [JOB_PROCESSOR_REGISTRY],
        }
        const root: DynamicModule = { module: ProofAppModule, imports: [host, jobs], providers: mode === "client" ? [] : [register] }
        this.#context = await NestFactory.createApplicationContext(root, { logger: false, abortOnError: false })
        return this
    }

    async stop(): Promise<void> {
        await this.#context?.close()
        this.#context = undefined
    }

    get claims(): JobClaims { return this.#get(JOB_CLAIMS) }
    get states(): JobStates { return this.#get(JOB_STATES) }
    get effects(): Effects { return this.#get(EFFECTS) }
    get outbox(): QueueOutbox { return this.#get(QUEUE_OUTBOX) }
    get resumes(): ParkedJobResumeRequestsService { return this.#get(PARKED_JOB_RESUME_REQUESTS) }

    /** Writes one job in a transaction of its own. */
    write(queue: string, payload: object, options: Partial<QueueWriteOptions> = {}): Promise<boolean> {
        return this.#input.manager.transaction((tx) => this.outbox.write(tx, queue, payload, { correlationId: "proof", ...options }))
    }

    /** True when the log has the event. */
    logged(event: string): boolean {
        return this.events.some((line) => line.event === event)
    }

    #get<T>(token: symbol): T {
        if (this.#context === undefined) throw new Error("the app is not started")
        return this.#context.get<T>(token, { strict: false })
    }
}

/** One job row as the proof reads it. */
export interface JobRow {
    readonly id: string
    readonly status: string
    readonly starts: number
    readonly token: number
    readonly error: string | null
    readonly step: string | null
    readonly resumes: number
}

/** The job rows of a queue. */
export const jobRows = (store: ProofStore, queue: string): Promise<JobRow[]> =>
    store.admin<JobRow>(
        `select id, status, starts, fencing_token::int as token, error, current_step as step, resume_count as resumes from ${store.schema}.jobs where kind = $1 order by created_at, id`,
        [queue],
    )
