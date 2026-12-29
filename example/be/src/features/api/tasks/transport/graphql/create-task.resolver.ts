import { Args, Mutation, Resolver } from "@nestjs/graphql"
import type { CommandBus } from "@nestjs/cqrs"
import { CurrentPrincipal } from "@modules/domain/identity"
import { InjectCommandBus, type Principal } from "@modules/platform/cqrs"
import { CreateTaskCommand } from "../../application/create-task.command"
import { toCreateTaskRequest } from "./create-task.mapper"
import { CreateTaskInput } from "./dto/create-task.input"
import { TaskType } from "./dto/task.type"
import { toTaskType } from "./task.mapper"

@Resolver()
/** Creates a task under the caller's account using a stable client id. */
export class CreateTaskResolver {
    constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {}

    /** Creates a task under the caller's account using a stable client id. */
    @Mutation(() => TaskType, { name: "createTask" })
    async createTask(
        @CurrentPrincipal() principal: Principal,
        @Args("input") input: CreateTaskInput,
    ): Promise<TaskType> {
        const result = await this.commandBus.execute(
            new CreateTaskCommand({ request: toCreateTaskRequest(input), principal }),
        )
        return toTaskType(result)
    }
}
