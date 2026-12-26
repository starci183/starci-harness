import "reflect-metadata"
import { randomUUID } from "node:crypto"
import { Module } from "@nestjs/common"
import type { DynamicModule, INestApplicationContext } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import type { EntityManager } from "typeorm"
import { EFFECTS, FencedProcessor, JOB_CLAIMS, JOB_CLOSURE, JOB_FOLLOW, JOB_PROCESSOR_REGISTRY, JOB_PROGRESS, JOB_RETRIES, JOB_STATES, JobsModule, PARKED_JOB_RESUME_REQUESTS, QUEUE_OUTBOX } from "../src/index.ts"
import type {
    ClaimedJob,
    ClosedJobItems,
    Effects,
    FlowAlerts,
    JobClaims,
    JobClosureService,
    JobDefinition,
    JobFollow,
    JobFollowAccess,
    JobFrameHub,
    JobProcessorRegistry,
    JobProgress,
    JobRetries,
    JobStates,
    JobsLogFields,
    JobsWorkerOptions,
    FlowAlert,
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
const CLOSED_JOBS = Symbol("proof.closed-jobs")
const HUB = Symbol("proof.hub")
const ACCESS = Symbol("proof.access")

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
    readonly #work: (job: ClaimedJob, signal: AbortSignal) => Promise<void>

    constructor(definition: JobDefinition<object>, work: (job: ClaimedJob, signal: AbortSignal) => Promise<void>) {
        super()
        this.queue = definition.queue
        this.job = definition.name
        this.definition = definition
        this.#work = work
    }

    process(job: ClaimedJob, signal: AbortSignal): Promise<void> {
        return this.#work(job, signal)
    }
}

/** What a proof app is made with. */
export interface JobsAppInput {
    readonly manager: EntityManager
    readonly schema: string
    readonly redis: Pick<ProofRedis, "host" | "port">
    readonly prefix: string
    readonly clock?: ProofClock
    readonly worker?: Partial<JobsWorkerOptions["worker"]>
    readonly queues?: Partial<JobsWorkerOptions["queues"]>
    readonly relay?: Partial<JobsWorkerOptions["relay"]>
    readonly workspaceConcurrency?: JobsWorkerOptions["workspaceConcurrency"]
    /** How often raising an alert fails before it works. */
    readonly alertFailures?: number
    /** What tells the staff of the jobs a restore closed; absent: the app names none. */
    readonly closedJobs?: ClosedJobItems
    /** What carries the changes of the jobs; absent: nothing. */
    readonly hub?: JobFrameHub | undefined
    /** Who says who may follow; absent: nobody may. */
    readonly access?: JobFollowAccess
}

/** One process of an app that runs `JobsModule` through Nest. */
export class JobsApp {
    readonly alerts: FlowAlert[] = []
    readonly events: { readonly event: string; readonly cause?: unknown; readonly fields?: JobsLogFields | undefined }[] = []
    readonly #input: JobsAppInput
    readonly #processors: ProofProcessor[] = []
    #context: INestApplicationContext | undefined

    constructor(input: JobsAppInput) {
        this.#input = input
    }

    /** Runs `work` for the jobs of the declaration. */
    runs(definition: JobDefinition<object>, work: (job: ClaimedJob, signal: AbortSignal) => Promise<void>): this {
        this.#processors.push(new ProofProcessor(definition, work))
        return this
    }

    /** Starts as an app does; `client` starts one that only writes and asks. */
    async start(mode: "worker" | "client" = "worker"): Promise<this> {
        const { manager, schema, redis, prefix, clock = new ProofClock(), worker = {}, queues = {}, relay = {}, workspaceConcurrency, alertFailures = 0, closedJobs, hub, access } = this.#input
        const logger = {
            info: (event: string, fields?: JobsLogFields): void => { this.events.push({ event, fields }) },
            warn: (event: string, fields?: JobsLogFields): void => { this.events.push({ event, fields }) },
            error: (event: string, cause: unknown, fields?: JobsLogFields): void => { this.events.push({ event, cause, fields }) },
        }
        let failures = alertFailures
        const alerts: FlowAlerts = {
            raise: (alert) => {
                if (failures > 0) {
                    failures -= 1
                    return Promise.reject(new Error("nobody answers"))
                }
                this.alerts.push(alert)
                return Promise.resolve()
            },
        }
        const host: DynamicModule = {
            module: ProofHostModule,
            global: true,
            providers: [{ provide: MANAGER, useValue: manager }, { provide: LOGGER, useValue: logger }, { provide: CLOCK, useValue: clock }, { provide: ALERTS, useValue: alerts }, { provide: CLOSED_JOBS, useValue: closedJobs }, { provide: HUB, useValue: hub }, { provide: ACCESS, useValue: access }],
            exports: [MANAGER, LOGGER, CLOCK, ALERTS, CLOSED_JOBS, HUB, ACCESS],
        }
        const common = {
            isGlobal: true, connection: MANAGER, schema, host: { logger: LOGGER, clock: CLOCK },
            ...(closedJobs === undefined ? {} : { closedJobs: CLOSED_JOBS }), ...(hub === undefined ? {} : { hub: HUB }), ...(access === undefined ? {} : { followAccess: ACCESS }),
        }
        const jobs = mode === "client"
            ? JobsModule.register({ ...common, mode })
            : JobsModule.register({
                  ...common,
                  alerts: ALERTS,
                  redis: { host: redis.host, port: redis.port, db: 0, prefix },
                  relay: { intervalMs: 50, batch: 50, ...relay },
                  queues: { concurrency: 5, ...queues },
                  worker: { id: `worker-${randomUUID()}`, leaseMs: 60_000, build: "build-1", ...worker },
                  ...(workspaceConcurrency === undefined ? {} : { workspaceConcurrency }),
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

    get claims(): JobClaims { return this.#running.get(JOB_CLAIMS, { strict: false }) }
    get closure(): JobClosureService { return this.#running.get(JOB_CLOSURE, { strict: false }) }
    get follow(): JobFollow { return this.#running.get(JOB_FOLLOW, { strict: false }) }
    get progress(): JobProgress { return this.#running.get(JOB_PROGRESS, { strict: false }) }
    get retries(): JobRetries { return this.#running.get(JOB_RETRIES, { strict: false }) }
    get states(): JobStates { return this.#running.get(JOB_STATES, { strict: false }) }
    get effects(): Effects { return this.#running.get(EFFECTS, { strict: false }) }
    get outbox(): QueueOutbox { return this.#running.get(QUEUE_OUTBOX, { strict: false }) }
    get resumes(): ParkedJobResumeRequestsService { return this.#running.get(PARKED_JOB_RESUME_REQUESTS, { strict: false }) }

    /** Writes one job in a transaction of its own. */
    write(queue: string, payload: object, options: Partial<QueueWriteOptions> = {}): Promise<boolean> {
        return this.#input.manager.transaction((tx) => this.outbox.write(tx, queue, payload, { correlationId: "proof", ...options }))
    }

    /** The alerts of jobs that were set aside or given up. */
    get parked(): readonly ParkedFlowAlert[] { return this.alerts.filter((alert) => alert.kind !== "flow-long") }

    /** True when the log has the event. */
    logged(event: string): boolean {
        return this.events.some((line) => line.event === event)
    }

    get #running(): INestApplicationContext {
        if (this.#context === undefined) throw new Error("the app is not started")
        return this.#context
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
