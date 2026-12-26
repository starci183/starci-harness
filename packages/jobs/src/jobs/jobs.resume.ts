import { randomUUID } from "node:crypto"
import type { OnApplicationBootstrap, OnModuleInit } from "@nestjs/common"
import { eachInOrder } from "@starci/common"
import type { EntityManager } from "typeorm"
import type { JobsHost } from "../host.ts"
import { PARKED_JOBS_SWEEP_QUEUE } from "../queue/index.ts"
import type { QueueOutbox, QueueRedelivery, QueueWorkerRegistry } from "../queue/index.ts"
import type { JobsStore } from "../schema-version.ts"
import { FencedProcessor } from "./fenced.processor.ts"
import type { ClaimedJob, ResumedJob, ResumeFilter } from "./jobs.contracts.ts"
import { defineJob } from "./jobs.definition.ts"
import type { JobDefinition } from "./jobs.definition.ts"
import { JOBS_LOG_EVENTS } from "./jobs.log-events.ts"
import type { JobClaims, JobProcessorRegistry } from "./jobs.port.ts"

/** The job of the sweep. */
export const PARKED_JOBS_SWEEP_JOB = "parked-jobs-sweep"

/** The pause between two sweeps, in milliseconds. */
const SWEEP_EVERY_MS = 900_000

/** Hands parked jobs back: at start those another build set aside, on the sweep those whose failure may have passed or that an older process set aside since, and one at a person's word. Each keeps its row and its recorded steps. */
export class ParkedJobResumerService implements OnApplicationBootstrap {
    readonly #build: string
    readonly #claims: JobClaims
    readonly #redelivery: QueueRedelivery
    readonly #host: JobsHost

    constructor(build: string, claims: JobClaims, redelivery: QueueRedelivery, host: JobsHost) {
        this.#build = build
        this.#claims = claims
        this.#redelivery = redelivery
        this.#host = host
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.resume({ parkedBefore: this.#build })
    }

    /**
     * Hands back what the sweep of this build may take. Before that it gives the broker again each parked tick nobody was told of: the delivery that would raise the alert has no outbox row to
     * be followed by, and a broker that lost its data lost it for good.
     */
    async sweep(): Promise<number> {
        await eachInOrder(await this.#claims.unalertedTicks(), (tick) => this.#redeliver(tick))
        return this.resume({ sweep: this.#build })
    }

    /**
     * Hands the jobs the filter names back and answers how many. The statement that names a job opens it again, and the relay hands it out; only a tick, which has no outbox row, is given to
     * the broker here. One the broker does not take stays set aside for the next resume; of a job somebody named that is thrown, so that the request is tried again.
     */
    async resume(filter: ResumeFilter): Promise<number> {
        const jobs = await this.#claims.resume(filter)
        if (jobs.length === 0) return 0
        await eachInOrder(jobs.filter(({ byRelay }) => !byRelay), async (tick) => {
            await this.#redeliver(tick).catch((cause: unknown) => {
                if ("jobId" in filter) throw cause
                this.#host.logger.error(JOBS_LOG_EVENTS.ResumeFailed, cause, { jobId: tick.jobId, queue: tick.kind })
            })
        })
        this.#host.logger.info(JOBS_LOG_EVENTS.Resumed, { count: jobs.length })
        return jobs.length
    }

    #redeliver({ kind: queue, job, deliveryId, payload, correlationId, workspaceId }: ResumedJob): Promise<void> {
        return this.#redelivery.redeliver({ queue, job, deliveryId, payload, correlationId, workspaceId })
    }
}

/** Writes one request of a resume, which a worker carries out: for the job it names, or for a sweep. */
export const writeResumeRequest = async (outbox: QueueOutbox, tx: EntityManager, payload: object, requestId: string): Promise<void> => {
    await outbox.write(tx, PARKED_JOBS_SWEEP_QUEUE, payload, { job: PARKED_JOBS_SWEEP_JOB, correlationId: requestId, dedupeKey: requestId })
}

/** Asks the running app to hand parked jobs back, by one row in the outbox: a cli has no Redis and needs none. */
export class ParkedJobResumeRequestsService {
    readonly #store: JobsStore
    readonly #outbox: QueueOutbox

    constructor(store: JobsStore, outbox: QueueOutbox) {
        this.#store = store
        this.#outbox = outbox
    }

    /** Asks for the job of this id at the word of a person, such as a command of the staff, or, without one, for a sweep now. */
    async request(jobId?: string): Promise<void> {
        const payload = jobId === undefined || jobId === "" ? {} : { jobId }
        const requestId = `resume:${randomUUID()}`
        await this.#store.manager.transaction((tx) => writeResumeRequest(this.#outbox, tx, payload, requestId))
    }
}

const isObject = (payload: unknown): payload is object => typeof payload === "object" && payload !== null

const SWEEP = defineJob<object>({
    name: PARKED_JOBS_SWEEP_JOB,
    queue: PARKED_JOBS_SWEEP_QUEUE,
    ladder: "background",
    guard: isObject,
    onceKey: () => "resume:all",
    next: [],
    effects: [],
})

/** The sweep, on its own schedule and at a person's word: a payload that names a job hands back that one. */
export class ParkedJobsSweepProcessor extends FencedProcessor implements OnModuleInit {
    readonly queue: string = PARKED_JOBS_SWEEP_QUEUE
    readonly job: string = PARKED_JOBS_SWEEP_JOB
    readonly definition: JobDefinition<object> = SWEEP
    readonly #resumer: ParkedJobResumerService
    readonly #registry: JobProcessorRegistry
    readonly #schedules: Pick<QueueWorkerRegistry, "addScheduler">

    constructor(resumer: ParkedJobResumerService, registry: JobProcessorRegistry, schedules: Pick<QueueWorkerRegistry, "addScheduler">) {
        super()
        this.#resumer = resumer
        this.#registry = registry
        this.#schedules = schedules
    }

    onModuleInit(): void {
        this.#registry.add(this)
        this.#schedules.addScheduler({ queue: this.queue, job: this.job, id: "parked-jobs:sweep", everyMs: SWEEP_EVERY_MS })
    }

    async process({ payload }: ClaimedJob): Promise<void> {
        const jobId: unknown = Reflect.get(payload, "jobId")
        await (typeof jobId === "string" && jobId !== "" ? this.#resumer.resume({ jobId }) : this.#resumer.sweep())
    }
}
