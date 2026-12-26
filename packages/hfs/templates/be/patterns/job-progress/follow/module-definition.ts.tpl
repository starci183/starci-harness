import { defineCapabilityModule } from "@starci/nest-kit"
import type { JobFollowOptions } from "./job-follow.options"

/** The configurable-module base of the job-follow capability. */
export const { ConfigurableModuleClass, OPTIONS_TYPE } = defineCapabilityModule<JobFollowOptions>()
