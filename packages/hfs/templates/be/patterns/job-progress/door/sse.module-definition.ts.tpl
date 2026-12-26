import { defineConfigurableModule } from "@starci/nest-kit"
import type { JobProgressSseOptions } from "./job-progress-sse.options"

/** The configurable-module base of the job-progress-sse module. */
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = defineConfigurableModule<JobProgressSseOptions>()
