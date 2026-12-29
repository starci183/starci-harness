import { Args, Mutation, Resolver } from "@nestjs/graphql"
import type { CommandBus } from "@nestjs/cqrs"
import { CurrentPrincipal } from "@modules/domain/identity"
import { InjectCommandBus, type Principal } from "@modules/platform/cqrs"
import { UpdateTaskCommand } from "../../application/update-task.command"
import { toUpdateTaskRequest } from "./update-task.mapper"
import { UpdateTaskInput } from "./dto/update-task.input"
import { TaskType } from "./dto/task.type"
import { toTaskType } from "./task.mapper"

@Resolver()
/** Sets the title and completion state of one task the caller owns. */
export class UpdateTaskResolver {
    constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {}

    /** Sets the title and completion state of one task the caller owns. */
    @Mutation(() => TaskType, { name: "updateTask" })
    async updateTask(
        @CurrentPrincipal() principal: Principal,
        @Args("input") input: UpdateTaskInput,
    ): Promise<TaskType> {
        const result = await this.commandBus.execute(
            new UpdateTaskCommand({ request: toUpdateTaskRequest(input), principal }),
        )
        return toTaskType(result)
    }
}
