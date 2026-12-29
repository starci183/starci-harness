import { defineConfigurableModule } from "@starci/nest-kit"
import type { TasksApiOptions } from "./tasks.options"

/** The configurable-module base of the tasks module. */
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } =
    defineConfigurableModule<TasksApiOptions>()
