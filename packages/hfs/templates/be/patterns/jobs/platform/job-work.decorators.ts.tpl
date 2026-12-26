import { JOB_CLAIMS, JOB_PROCESSOR_REGISTRY, type JobClaims, type JobProcessorRegistry } from "@starci/jobs"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"

/** Injects the fence of the claimed job: every write of a step goes through it. Parameter type: JobClaims. */
export const InjectJobClaims = (): TypedParameterDecorator<JobClaims> => injector<JobClaims>(JOB_CLAIMS)

/** Injects the registry a job's module adds its processor to. Parameter type: JobProcessorRegistry. */
export const InjectJobProcessorRegistry = (): TypedParameterDecorator<JobProcessorRegistry> =>
    injector<JobProcessorRegistry>(JOB_PROCESSOR_REGISTRY)
