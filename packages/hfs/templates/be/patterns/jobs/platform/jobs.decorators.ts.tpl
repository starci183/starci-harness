import type { EntityManager } from "typeorm"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"
import type { JobsLocation, JobsOptions } from "./jobs.options"
import type { FlowAlerts, JobClaims, JobProcessorRegistry } from "./jobs.port"

/** Token of the options of the jobs, exported so a spec can provide it. */
export const JOBS_OPTIONS: unique symbol = Symbol("platform.jobs.options")

/** Token of the JobClaims port. */
export const JOB_CLAIMS: unique symbol = Symbol("platform.jobs.claims")

/** Token of the registry a job module registers its processor with. */
export const JOB_PROCESSOR_REGISTRY: unique symbol = Symbol("platform.jobs.processor-registry")

/** Token of the port the one alert of a parked job goes to; the app root binds it. */
export const FLOW_ALERTS: unique symbol = Symbol("platform.jobs.flow-alerts")

/** Token of the entity managers of the connections that hold the job table, in the order the options name them. */
export const JOBS_MANAGERS: unique symbol = Symbol("platform.jobs.managers")

/** Injects the options of the jobs. Parameter type: JobsOptions. */
export const InjectJobsOptions = (): TypedParameterDecorator<JobsOptions> => injector<JobsOptions>(JOBS_OPTIONS)

/** Injects where the job table is, known to both registrations. Parameter type: JobsLocation. */
export const InjectJobsLocation = (): TypedParameterDecorator<JobsLocation> => injector<JobsLocation>(JOBS_OPTIONS)

/** Injects the JobClaims port. Parameter type: JobClaims. */
export const InjectJobClaims = (): TypedParameterDecorator<JobClaims> => injector<JobClaims>(JOB_CLAIMS)

/** Injects the alert port of parked jobs. Parameter type: FlowAlerts. */
export const InjectFlowAlerts = (): TypedParameterDecorator<FlowAlerts> => injector<FlowAlerts>(FLOW_ALERTS)

/** Injects the processor registry. Parameter type: JobProcessorRegistry. */
export const InjectJobProcessorRegistry = (): TypedParameterDecorator<JobProcessorRegistry> =>
    injector<JobProcessorRegistry>(JOB_PROCESSOR_REGISTRY)

/** Injects the entity managers of the connections that hold the job table. Parameter type: ReadonlyArray<EntityManager>. */
export const InjectJobsManagers = (): TypedParameterDecorator<ReadonlyArray<EntityManager>> =>
    injector<ReadonlyArray<EntityManager>>(JOBS_MANAGERS)
