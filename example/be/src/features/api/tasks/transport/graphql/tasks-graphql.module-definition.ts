import { defineConfigurableModule } from "@starci/nest-kit"
import type { TasksGraphqlOptions } from "./tasks-graphql.options"

/** The configurable-module base of the tasks-graphql module. */
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } =
    defineConfigurableModule<TasksGraphqlOptions>()
