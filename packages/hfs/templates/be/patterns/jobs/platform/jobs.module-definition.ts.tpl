import { defineCapabilityModule } from "@starci/nest-kit"
import type { JobsOptions } from "./jobs.options"

/** The configurable-module base of the jobs glue; `isGlobal` is decided by the app root. */
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = defineCapabilityModule<JobsOptions>()
