import { randomInt } from "node:crypto"
import { Injectable } from "@nestjs/common"
import { classifyFailure, type FailureClass } from "@starci/nest-kit"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { DomainError } from "@modules/platform/errors"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { InjectTimer, type Timer } from "@modules/platform/retry"
import {
    ATTEMPTS,
    InjectQueueWorkerRegistry,
    type QueueDelivery,
    type QueueHandling,
    type QueueWorkerRegistry,
} from "@modules/platform/queue"
import { JobsError, JobsErrorCode } from "./errors/jobs.error"
import { jobKeyOf, type ClaimedJob, type ClaimResult, type ParkResult } from "./jobs.contracts"
import { InjectFlowAlerts, InjectJobClaims, InjectJobsOptions } from "./jobs.decorators"
import { JobsLogEvent } from "./jobs.log-events"
import type { JobsOptions } from "./jobs.options"
import type { FlowAlerts, JobClaims, JobProcessorRegistry } from "./jobs.port"
import type { FencedProcessor } from "./fenced.processor"

/** How long past the end of a claim its delivery comes again, so the claim has surely ended. */
const HELD_MARGIN_MS = 1000

/** How long a delivery waits when its claim or its park could not be written, milliseconds: soon enough for whoever waits on it, spread so that the waiting jobs do not all come back at once. */
const UNRECORDED_WAIT_MS = 5000
const UNRECORDED_JITTER_MS = 10_000

/** How many beats fall in one lease, so that a beat may fail twice before the claim ends. */
const BEATS_PER_LEASE = 3

const isFencedOut = (cause: unknown): boolean => cause instanceof JobsError && cause.code === JobsErrorCode.FencedOut

const reasonOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

@Injectable()
/**
 * The runner of fenced jobs: it subscribes each registered processor to its queue and, for every delivery, claims the job (bumping the
 * fencing token), calls the processor and settles the job through the guarded writes. A `JobFencedOut` means a newer worker owns the
 * job: this worker stops with no further effect and the delivery is acknowledged. A transient failure with starts left marks the job
 * failed and is rethrown, so BullMQ retries it with backoff; any other failure, or a transient one on the last start, parks the job
 * as `failed_awaiting_fix` with its one alert and acknowledges the delivery, so no failure ends as a silent dead letter
 * (contexts/code/be/resilience/after-failure.yaml). A delivery that meets a live claim is not finished, for the worker that holds the claim may have died: it is put
 * back until the claim ends; the claim of a job that still runs is renewed, so it ends only with its worker. The row alone counts the starts (contexts/code/be/jobs/start-count.yaml): a job whose worker stopped in the middle of it on every start is parked and
 * not run again, and a claim or a park that could not be written puts the delivery back and spends nothing. A resumed delivery
 * (`<jobKey>.r<n>`) claims the same row, which keeps its recorded steps and counts its starts anew.
 */
export class JobRunnerService implements JobProcessorRegistry {
    constructor(
        @InjectJobsOptions() private readonly options: JobsOptions,
        @InjectJobClaims() private readonly claims: JobClaims,
        @InjectQueueWorkerRegistry() private readonly queues: QueueWorkerRegistry,
        @InjectFlowAlerts() private readonly alerts: FlowAlerts,
        @InjectClock() private readonly clock: Clock,
        @InjectTimer() private readonly timer: Timer,
        @InjectLogger() private readonly logger: Logger,
    ) {}

    /** Subscribes the processor to its queue. */
    add(processor: FencedProcessor): void {
        this.queues.add({ queue: processor.queue, handle: (delivery) => this.run(processor, delivery) })
    }

    /** Runs one delivery of the processor's queue. */
    async run(processor: FencedProcessor, delivery: QueueDelivery): Promise<QueueHandling> {
        const jobKey = jobKeyOf(delivery.id)
        let job: ClaimResult
        try {
            job = await this.claims.claim({
                kind: processor.queue,
                jobKey,
                correlationId: delivery.correlationId,
                payload: delivery.payload,
                workerId: this.options.workerId,
                leaseMs: this.options.leaseMs,
            })
            if (job === null) return await this.deferHeld(jobKey)
        } catch (cause) {
            return this.waitUnrecorded(jobKey, cause)
        }
        if (job.starts > ATTEMPTS) {
            return this.park(job, jobKey, "code", new JobsError({ code: JobsErrorCode.WorkerLost, params: { jobId: job.jobId } }))
        }
        const stopBeats = this.keepClaim(job)
        try {
            await processor.process(job)
            await this.claims.complete({ jobId: job.jobId, expectedFencingToken: job.fencingToken })
            return undefined
        } catch (cause) {
            if (isFencedOut(cause)) {
                this.logger.warn(JobsLogEvent.FencedOut, { jobId: job.jobId })
                return undefined
            }
            const failureClass = classifyFailure(cause, DomainError)
            if (failureClass === "transient" && job.starts < ATTEMPTS) {
                await this.recordFailure(job, cause)
                throw cause
            }
            return this.park(job, jobKey, failureClass, cause)
        } finally {
            stopBeats()
        }
    }

    /** Renews the lease while the job runs, so a job longer than its lease is never handed to a second worker; the beats end with the job or with the claim. */
    private keepClaim(job: ClaimedJob): ReturnType<Timer["schedule"]> {
        let running = true
        let cancel: ReturnType<Timer["schedule"]> | undefined
        const renew = async (): Promise<void> => {
            const held = await this.claims
                .heartbeat({ jobId: job.jobId, expectedFencingToken: job.fencingToken }, this.options.leaseMs)
                .catch((cause: unknown) => {
                    this.logger.error(JobsLogEvent.HeartbeatFailed, cause, { jobId: job.jobId })
                    return true
                })
            if (held && running) beat()
        }
        const beat = (): void => {
            cancel = this.timer.schedule(() => void renew(), Math.floor(this.options.leaseMs / BEATS_PER_LEASE))
        }
        beat()
        return () => {
            running = false
            cancel?.()
        }
    }

    /** A delivery without a claim: finished when the job is over, else put back until the claim of the other worker ends. */
    private async deferHeld(jobKey: string): Promise<QueueHandling> {
        const heldUntil = await this.claims.heldUntil(jobKey)
        if (heldUntil === null) return undefined
        this.logger.warn(JobsLogEvent.Held, { jobKey, heldUntil: heldUntil.toISOString() })
        return { redeliverAt: new Date(heldUntil.getTime() + HELD_MARGIN_MS) }
    }

    /** A delivery whose claim or park could not be written, whatever the reason: put back, so the queue never ends a job the row knows nothing of. */
    private waitUnrecorded(jobKey: string, cause: unknown): QueueHandling {
        this.logger.error(JobsLogEvent.DeliveryWaits, cause, { jobKey })
        return { redeliverAt: new Date(this.clock.now().getTime() + UNRECORDED_WAIT_MS + randomInt(UNRECORDED_JITTER_MS)) }
    }

    private async recordFailure(job: ClaimedJob, cause: unknown): Promise<void> {
        this.logger.error(JobsLogEvent.DeliveryFailed, cause, { jobId: job.jobId })
        await this.claims
            .fail({ jobId: job.jobId, expectedFencingToken: job.fencingToken, reason: reasonOf(cause) })
            .catch((error_: unknown) => {
                if (isFencedOut(error_)) this.logger.warn(JobsLogEvent.FencedOut, { jobId: job.jobId })
                else this.logger.error(JobsLogEvent.FailureNotRecorded, error_, { jobId: job.jobId })
            })
    }

    /** Parks the job under this build and raises its one alert; a park that cannot be written puts the delivery back, and nobody is told yet. */
    private async park(job: ClaimedJob, jobKey: string, failureClass: FailureClass, cause: unknown): Promise<QueueHandling> {
        const reason = reasonOf(cause)
        let parked: ParkResult
        try {
            parked = await this.claims.park({
                jobId: job.jobId,
                expectedFencingToken: job.fencingToken,
                failureClass,
                reason,
                build: this.options.build,
            })
        } catch (error_) {
            if (!isFencedOut(error_)) return this.waitUnrecorded(jobKey, error_)
            this.logger.warn(JobsLogEvent.FencedOut, { jobId: job.jobId })
            return undefined
        }
        this.logger.error(JobsLogEvent.Parked, cause, { jobId: job.jobId, failureClass })
        if (parked.alertDue) await this.raiseAlert(job, failureClass, reason)
        return undefined
    }

    private async raiseAlert(job: ClaimedJob, failureClass: FailureClass, reason: string): Promise<void> {
        await this.alerts
            .raise({
                kind: "flow-parked",
                jobId: job.jobId,
                flowKind: job.kind,
                failureClass,
                reason,
                correlationId: job.correlationId,
                build: this.options.build,
                action: "resume",
            })
            .catch((error_: unknown) => {
                this.logger.error(JobsLogEvent.AlertFailed, error_, { jobId: job.jobId })
            })
    }
}
