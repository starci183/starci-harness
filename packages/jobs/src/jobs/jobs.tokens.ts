import { Inject } from "@nestjs/common"
import type { InjectionToken } from "@nestjs/common"
import type { Effects } from "../effects/effects.port.ts"
import { QUEUE_OUTBOX } from "../queue/index.ts"
import type { QueueOutbox } from "../queue/index.ts"
import type { JobClosureService } from "./jobs.closure.ts"
import type { FlowAlerts, JobClaims, JobProcessorRegistry, JobProgress, JobRetries, JobStates } from "./jobs.port.ts"
import type { JobPruneService } from "./jobs.prune.ts"
import type { ParkedJobResumeRequestsService } from "./jobs.resume.ts"

/** A parameter decorator that remembers the type it injects, so that a lint rule can compare it with the parameter. */
export type TypedParameterDecorator<T> = ParameterDecorator & {
    /** Never set at run time. */
    readonly __injects?: T
}

/** Injection token of `JobClaims`. */
export const JOB_CLAIMS: unique symbol = Symbol.for("@starci/jobs/claims")

/** Injection token of `JobStates`. */
export const JOB_STATES: unique symbol = Symbol.for("@starci/jobs/states")

/** Injection token of `JobRetries`. */
export const JOB_RETRIES: unique symbol = Symbol.for("@starci/jobs/retries")

/** Injection token of `JobProgress`. */
export const JOB_PROGRESS: unique symbol = Symbol.for("@starci/jobs/progress")

/** Injection token of `JobProcessorRegistry`. */
export const JOB_PROCESSOR_REGISTRY: unique symbol = Symbol.for("@starci/jobs/processor-registry")

/** Injection token of `JobPruneService`. */
export const JOB_PRUNE: unique symbol = Symbol.for("@starci/jobs/prune")

/** Injection token of `JobClosureService`. */
export const JOB_CLOSURE: unique symbol = Symbol.for("@starci/jobs/closure")

/** Injection token of `ParkedJobResumeRequestsService`. */
export const PARKED_JOB_RESUME_REQUESTS: unique symbol = Symbol.for("@starci/jobs/resume-requests")

/** Injection token of `FlowAlerts`, inside the module. */
export const FLOW_ALERTS: unique symbol = Symbol.for("@starci/jobs/alerts")

/** Injection token of `Effects`. */
export const EFFECTS: unique symbol = Symbol.for("@starci/jobs/effects")

const injector = <T>(token: InjectionToken): TypedParameterDecorator<T> => Inject(token)

/** Injects `QueueOutbox`. */
export const InjectQueueOutbox = (): TypedParameterDecorator<QueueOutbox> => injector(QUEUE_OUTBOX)

/** Injects `JobClaims`. */
export const InjectJobClaims = (): TypedParameterDecorator<JobClaims> => injector(JOB_CLAIMS)

/** Injects `JobStates`. */
export const InjectJobStates = (): TypedParameterDecorator<JobStates> => injector(JOB_STATES)

/** Injects `JobRetries`. */
export const InjectJobRetries = (): TypedParameterDecorator<JobRetries> => injector(JOB_RETRIES)

/** Injects `JobProgress`. */
export const InjectJobProgress = (): TypedParameterDecorator<JobProgress> => injector(JOB_PROGRESS)

/** Injects `JobProcessorRegistry`. */
export const InjectJobProcessorRegistry = (): TypedParameterDecorator<JobProcessorRegistry> => injector(JOB_PROCESSOR_REGISTRY)

/** Injects `JobPruneService`. */
export const InjectJobPrune = (): TypedParameterDecorator<JobPruneService> => injector(JOB_PRUNE)

/** Injects `JobClosureService`. */
export const InjectJobClosure = (): TypedParameterDecorator<JobClosureService> => injector(JOB_CLOSURE)

/** Injects `ParkedJobResumeRequestsService`. */
export const InjectParkedJobResumeRequests = (): TypedParameterDecorator<ParkedJobResumeRequestsService> => injector(PARKED_JOB_RESUME_REQUESTS)

/** Injects `FlowAlerts`. */
export const InjectFlowAlerts = (): TypedParameterDecorator<FlowAlerts> => injector(FLOW_ALERTS)

/** Injects `Effects`. */
export const InjectJobEffects = (): TypedParameterDecorator<Effects> => injector(EFFECTS)
