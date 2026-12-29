import { Args, Mutation, Resolver } from "@nestjs/graphql"
import type { CommandBus } from "@nestjs/cqrs"
import { CurrentPrincipal } from "@modules/domain/identity"
import { InjectCommandBus, type Principal } from "@modules/platform/cqrs"
import { DeleteTaskCommand } from "../../application/delete-task.command"
import { toDeleteTaskRequest } from "./delete-task.mapper"
import { DeleteTaskInput } from "./dto/delete-task.input"

@Resolver()
/** Removes one task belonging to the caller. */
export class DeleteTaskResolver {
    constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {}

    /** Removes one task belonging to the caller. */
    @Mutation(() => Boolean, { name: "deleteTask" })
    async deleteTask(
        @CurrentPrincipal() principal: Principal,
        @Args("input") input: DeleteTaskInput,
    ): Promise<boolean> {
        await this.commandBus.execute(new DeleteTaskCommand({ request: toDeleteTaskRequest(input), principal }))
        return true
    }
}
