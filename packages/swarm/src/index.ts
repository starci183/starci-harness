export { SwarmModule } from "./swarm.module.ts"
export type { SwarmModuleExtras, SwarmRegisterAsyncOptions, SwarmRegisterOptions } from "./swarm.module-definition.ts"
export { InjectSwarmJobs, InjectSwarmSecrets, InjectSwarmServices, SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES } from "./swarm.decorators.ts"
export { createSwarm, SWARM } from "./swarm.providers.ts"
export type { Swarm } from "./swarm.providers.ts"
export {
    DEFAULT_API_VERSION,
    DEFAULT_POLL_INTERVAL_MS,
    DEFAULT_REQUEST_TIMEOUT_MS,
    DEFAULT_UNIX_SOCKET,
    DEFAULT_UPDATE_ATTEMPTS,
    DEFAULT_WINDOWS_PIPE,
    systemClock,
} from "./swarm.options.ts"
export type {
    SecretHolder,
    SecretInput,
    SwarmClock,
    SwarmConnection,
    SwarmOptions,
    SwarmOffConnection,
    SwarmSocketConnection,
    SwarmTcpConnection,
    SwarmTlsSettings,
} from "./swarm.options.ts"
export { isSwarmError, SWARM_ERROR_CODES, SWARM_ERROR_KINDS, SwarmError } from "./errors.ts"
export type { SwarmErrorCode, SwarmErrorContext, SwarmErrorInit, SwarmErrorKind } from "./errors.ts"
export { DEFAULT_LOG_LIMIT_BYTES, DEFAULT_LOG_TAIL_LINES, MAX_LOG_LIMIT_BYTES, MAX_LOG_TAIL_LINES, reapReasonOf, SwarmJobs } from "./jobs.ts"
export type {
    SwarmJobListOptions,
    SwarmJobLogOptions,
    SwarmJobLogs,
    SwarmJobPage,
    SwarmJobWaitOptions,
    SwarmReapedJob,
    SwarmReapOptions,
    SwarmReapReason,
} from "./jobs.ts"
export {
    buildJobService,
    DEADLINE_LABEL,
    DEFAULT_CPUS,
    DEFAULT_MEMORY_BYTES,
    DEFAULT_PIDS,
    DEFAULT_SECRET_MODE,
    DEFAULT_USER,
    JOB_LABEL,
    LABEL_PREFIX,
} from "./spec.ts"
export type {
    SwarmJobSpec,
    SwarmResourceAmounts,
    SwarmResourceLimits,
    SwarmJobResources,
    SwarmSecretMount,
    SwarmSecretRef,
    SwarmTmpfsMount,
    SwarmJobUnsafe,
} from "./spec.ts"
export { jobStatusOf } from "./status.ts"
export type { SwarmJobFailure, SwarmJobFailureReason, SwarmJobPhase, SwarmJobRef, SwarmJobStatus } from "./status.ts"
export { MAX_SECRET_BYTES, SECRET_FAMILY_LABEL, SwarmSecrets } from "./secrets.ts"
export type { SwarmSecretValue } from "./secrets.ts"
export { SwarmServices } from "./services.ts"
export type { SwarmSecretRotated, SwarmSecretRotation } from "./services.ts"
export type { EngineRequest, EngineResponse, EngineTransport } from "./engine/transport.ts"
