import { defineCapabilityModule } from "@starci/nest-kit"
import type { TasksOptions } from "./tasks.options"

/** The application root decides whether the tasks provider is global. */
export const { ConfigurableModuleClass, OPTIONS_TYPE } = defineCapabilityModule<TasksOptions>()
