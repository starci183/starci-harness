import { Module } from "@nestjs/common"
import type { DynamicModule, InjectionToken, Provider } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { ClockWatch } from "./clock-watch.ts"
import { EffectsService } from "./effects/effects.service.ts"
import { hostProvider, JOBS_HOST } from "./host.ts"
import type { JobsHost, JobsHostTokens } from "./host.ts"
import { LoggedFlowAlerts } from "./jobs/jobs.alerts.ts"
import { JobClaimService } from "./jobs/jobs.claims.ts"
import { JobClosureService } from "./jobs/jobs.closure.ts"
import type { JobsConfig } from "./jobs/jobs.config.ts"
import type { ClosedJobItems, FlowAlerts, JobClaims } from "./jobs/jobs.port.ts"
import { JobProgressService } from "./jobs/jobs.progress.ts"
import { JobPruneService } from "./jobs/jobs.prune.ts"
import { ParkedJobResumeRequestsService, ParkedJobResumerService, ParkedJobsSweepProcessor } from "./jobs/jobs.resume.ts"
import { JobRetriesService } from "./jobs/jobs.retry.ts"
import { JobRunnerService } from "./jobs/jobs.runner.ts"
import type { WorkspaceConcurrency } from "./jobs/jobs.runner.ts"
import { JobStatesService } from "./jobs/jobs.states.ts"
import { EFFECTS, FLOW_ALERTS, JOB_CLAIMS, JOB_CLOSURE, JOB_PROCESSOR_REGISTRY, JOB_PROGRESS, JOB_PRUNE, JOB_RETRIES, JOB_STATES, PARKED_JOB_RESUME_REQUESTS } from "./jobs/jobs.tokens.ts"
import type { JobFollowAccess, JobFrameHub } from "./live/live.contracts.ts"
import { JobFollowService } from "./live/live.follow.ts"
import { HubFrames, NO_FRAMES } from "./live/live.frames.ts"
import type { JobFrames } from "./live/live.frames.ts"
import { JOB_FOLLOW, JOB_FRAMES } from "./live/live.tokens.ts"
import { QUEUE_OUTBOX, QUEUE_REDELIVERY, QUEUE_TRANSPORT, QUEUE_WORKER_REGISTRY, QueueRelay, queueRuntimeProviders, queueWriterProviders } from "./queue/index.ts"
import type { QueueOutbox, QueueRedelivery, QueueRuntimeOptions, QueueStoreOptions, QueueWorkerRegistry, RevealedSecret } from "./queue/index.ts"
import type { JobRetentionPolicy } from "./retention.ts"
import { JobsSchemaCheck } from "./schema-version.ts"
import type { JobsStore } from "./schema-version.ts"

/** What every registration may name. */
interface JobsCommonOptions extends QueueStoreOptions {
    /** True to offer the ports to the whole app. */
    readonly isGlobal?: boolean
    /** The tokens of the app's logger, clock, timer, correlation and metrics. */
    readonly host?: JobsHostTokens
    /** The key a secret result of an outside act is sealed with: 32 bytes, base64. */
    readonly effectsSealingKey?: RevealedSecret
    /** How long finished jobs are kept; absent: `DEFAULT_RETENTION`. */
    readonly retention?: JobRetentionPolicy
    /** The token of the app's `ClosedJobItems`, for the process that closes jobs after a restore; absent: `closeSentInto` refuses. */
    readonly closedJobs?: InjectionToken
    /** The token of the app's `JobFrameHub`, which carries each change of a job to who follows it; name it in every process that writes, runs or follows jobs. Absent: whoever follows reads, every 15 seconds. */
    readonly hub?: InjectionToken
    /** The token of the app's `JobFollowAccess`, for a process with a door that follows jobs; absent: everybody is refused. */
    readonly followAccess?: InjectionToken
}

/** A process that writes jobs, reads how they stand, asks for a resume, prunes, and closes after a restore. It touches no Redis. */
export interface JobsClientOptions extends JobsCommonOptions {
    readonly mode: "client"
    /** Further databases of the app its prune cleans beside this one: for the one command that prunes all. Each is checked at start as this one is. */
    readonly alsoPrunes?: readonly QueueStoreOptions[]
}

/** A process that also relays and runs them. */
export interface JobsWorkerOptions extends JobsCommonOptions, QueueRuntimeOptions {
    readonly mode?: "worker"
    /** Who it is and how long it holds a job; `parseJobsConfig` reads it. */
    readonly worker: JobsConfig
    /** The token of the app's `FlowAlerts`; absent: a parked job is a line in the log. */
    readonly alerts?: InjectionToken
    /** The most jobs of one queue a workspace runs at once; absent: 4. */
    readonly workspaceConcurrency?: WorkspaceConcurrency
}

/** The options of `JobsModule.register`. */
export type JobsModuleOptions = JobsClientOptions | JobsWorkerOptions

/** Injection token of the database of a registration, inside the module. */
const STORE: unique symbol = Symbol.for("@starci/jobs/store")

const storeProvider = ({ connection, schema }: QueueStoreOptions, provide: InjectionToken = STORE): Provider => ({
    provide,
    useFactory: (manager: EntityManager): JobsStore => ({ manager, schema }),
    inject: [connection],
})

/** What carries the changes of the jobs, and what follows them. */
const liveProviders = ({ hub, followAccess }: JobsModuleOptions): Provider[] => [
    hub === undefined
        ? { provide: JOB_FRAMES, useValue: NO_FRAMES }
        : { provide: JOB_FRAMES, useFactory: (host: JobsHost, port: JobFrameHub) => new HubFrames(port, host), inject: [JOBS_HOST, hub] },
    {
        provide: JOB_FOLLOW,
        useFactory: (store: JobsStore, host: JobsHost, ...ports: unknown[]) =>
            new JobFollowService(store, host, { hub: hub === undefined ? undefined : (ports[0] as JobFrameHub), access: followAccess === undefined ? undefined : (ports.at(-1) as JobFollowAccess) }),
        inject: [STORE, JOBS_HOST, ...[hub, followAccess].filter((token) => token !== undefined)],
    },
]

/** What a client and a worker both have. */
const sharedProviders = (options: JobsModuleOptions, claims: Pick<JobsConfig, "id" | "leaseMs">): Provider[] => [
    hostProvider(options.host),
    storeProvider(options),
    ...storesProviders(options),
    ...liveProviders(options),
    { provide: JOB_CLAIMS, useFactory: (store: JobsStore, host: JobsHost, frames: JobFrames) => new JobClaimService(store, host, claims, frames), inject: [STORE, JOBS_HOST, JOB_FRAMES] },
    { provide: JOB_STATES, useFactory: (store: JobsStore) => new JobStatesService(store), inject: [STORE] },
    {
        provide: JOB_CLOSURE,
        useFactory: (store: JobsStore, host: JobsHost, frames: JobFrames, items?: ClosedJobItems) => new JobClosureService(store, host, items, frames),
        inject: [STORE, JOBS_HOST, JOB_FRAMES, ...(options.closedJobs === undefined ? [] : [options.closedJobs])],
    },
    { provide: EFFECTS, useFactory: (store: JobsStore, host: JobsHost) => new EffectsService(store, host, options.effectsSealingKey), inject: [STORE, JOBS_HOST] },
    { provide: JOB_RETRIES, useFactory: (store: JobsStore, outbox: QueueOutbox, host: JobsHost, frames: JobFrames) => new JobRetriesService(store, outbox, host, frames), inject: [STORE, QUEUE_OUTBOX, JOBS_HOST, JOB_FRAMES] },
    { provide: PARKED_JOB_RESUME_REQUESTS, useFactory: (store: JobsStore, outbox: QueueOutbox) => new ParkedJobResumeRequestsService(store, outbox), inject: [STORE, QUEUE_OUTBOX] },
]

/** The check at start and the prune, over every database of the registration. There is one door to the prune in a process: two would each clean a part, and whoever asks gets one of them. */
const storesProviders = (options: JobsModuleOptions): Provider[] => {
    const further = (options.mode === "client" ? (options.alsoPrunes ?? []) : []).map((store, index) => ({ store, token: Symbol(`@starci/jobs/store/${String(index)}`) }))
    const inject = [JOBS_HOST, STORE, ...further.map(({ token }) => token)]
    return [
        ...further.map(({ store, token }) => storeProvider(store, token)),
        { provide: JobsSchemaCheck, useFactory: (host: JobsHost, ...stores: JobsStore[]) => new JobsSchemaCheck(stores, host), inject },
        { provide: JOB_PRUNE, useFactory: (host: JobsHost, ...stores: JobsStore[]) => new JobPruneService(stores, host, options.retention), inject },
    ]
}

const SHARED_EXPORTS = [QUEUE_OUTBOX, JOB_CLAIMS, JOB_STATES, JOB_FOLLOW, JOB_PRUNE, JOB_CLOSURE, JOB_RETRIES, EFFECTS, PARKED_JOB_RESUME_REQUESTS]

/** What only a worker has. */
const workerProviders = (options: JobsWorkerOptions): Provider[] => [
    { provide: ClockWatch, useFactory: (store: JobsStore, host: JobsHost) => new ClockWatch(store, host), inject: [STORE, JOBS_HOST] },
    { provide: JOB_PROGRESS, useFactory: (store: JobsStore, host: JobsHost, frames: JobFrames) => new JobProgressService(store, host, frames), inject: [STORE, JOBS_HOST, JOB_FRAMES] },
    options.alerts === undefined
        ? { provide: FLOW_ALERTS, useFactory: (host: JobsHost) => new LoggedFlowAlerts(host.logger), inject: [JOBS_HOST] }
        : { provide: FLOW_ALERTS, useExisting: options.alerts },
    {
        provide: JOB_PROCESSOR_REGISTRY,
        useFactory: (claims: JobClaims, queues: QueueWorkerRegistry, alerts: FlowAlerts, host: JobsHost) => new JobRunnerService(options, claims, queues, alerts, host),
        inject: [JOB_CLAIMS, QUEUE_WORKER_REGISTRY, FLOW_ALERTS, JOBS_HOST],
    },
    {
        provide: ParkedJobResumerService,
        useFactory: (claims: JobClaims, redelivery: QueueRedelivery, host: JobsHost) => new ParkedJobResumerService(options.worker.build, claims, redelivery, host),
        inject: [JOB_CLAIMS, QUEUE_REDELIVERY, JOBS_HOST],
    },
    {
        provide: ParkedJobsSweepProcessor,
        useFactory: (resumer: ParkedJobResumerService, registry: JobRunnerService, queues: QueueWorkerRegistry) => new ParkedJobsSweepProcessor(resumer, registry, queues),
        inject: [ParkedJobResumerService, JOB_PROCESSOR_REGISTRY, QUEUE_WORKER_REGISTRY],
    },
]

/** The durable jobs of an app, over one database. A process with jobs in two registers a worker process for each. */
export class JobsModule {
    readonly kind = "jobs"

    /** Registers a worker, or with `mode: "client"` the ports that need no Redis. */
    static register(options: JobsModuleOptions): DynamicModule {
        const common = { module: JobsModule, global: options.isGlobal ?? false }
        if (options.mode === "client") {
            return {
                ...common,
                providers: [...queueWriterProviders(options), ...sharedProviders(options, { id: "client", leaseMs: 60_000 })],
                exports: SHARED_EXPORTS,
            }
        }
        return {
            ...common,
            providers: [...queueRuntimeProviders(options), ...sharedProviders(options, options.worker), ...workerProviders(options)],
            exports: [...SHARED_EXPORTS, JOB_PROGRESS, JOB_PROCESSOR_REGISTRY, ParkedJobResumerService, QUEUE_WORKER_REGISTRY, QUEUE_TRANSPORT, QueueRelay],
        }
    }
}

Module({})(JobsModule)
