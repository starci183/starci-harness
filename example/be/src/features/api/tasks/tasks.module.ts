import { Module } from "@nestjs/common"
import { ConfigurableModuleClass } from "./tasks.module-definition"
import { TasksHandler } from "./application/tasks.handler"
import { CreateTaskHandler } from "./application/create-task.handler"
import { UpdateTaskHandler } from "./application/update-task.handler"
import { DeleteTaskHandler } from "./application/delete-task.handler"

@Module({ providers: [TasksHandler, CreateTaskHandler, UpdateTaskHandler, DeleteTaskHandler] })
/** Binds the task query and mutations to the service that enforces ownership. */
export class TasksApiModule extends ConfigurableModuleClass {}
