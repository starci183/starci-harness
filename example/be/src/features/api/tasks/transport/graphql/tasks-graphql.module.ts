import { Module } from "@nestjs/common"
import { TasksApiModule } from "../../tasks.module"
import { ConfigurableModuleClass } from "./tasks-graphql.module-definition"
import { TasksResolver } from "./tasks.resolver"
import { CreateTaskResolver } from "./create-task.resolver"
import { UpdateTaskResolver } from "./update-task.resolver"
import { DeleteTaskResolver } from "./delete-task.resolver"

@Module({
    imports: [TasksApiModule.register({})],
    providers: [TasksResolver, CreateTaskResolver, UpdateTaskResolver, DeleteTaskResolver],
})
/** Exposes the task operations to authenticated GraphQL callers. */
export class TasksGraphqlModule extends ConfigurableModuleClass {}
