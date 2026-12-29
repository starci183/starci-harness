import { Args, Query, Resolver } from "@nestjs/graphql"
import type { QueryBus } from "@nestjs/cqrs"
import { CurrentPrincipal } from "@modules/domain/identity"
import { InjectQueryBus, type Principal } from "@modules/platform/cqrs"
import { TasksQuery } from "../../application/tasks.query"
import { toTasksRequest, toTaskConnectionType } from "./tasks.mapper"
import { PageArgsInput } from "./dto/page-args.input"
import { TaskConnectionType } from "./dto/task-connection.type"

@Resolver()
/** Reads one cursor page of the signed-in user's tasks. */
export class TasksResolver {
    constructor(@InjectQueryBus() private readonly queryBus: QueryBus) {}

    /** Reads one cursor page of the signed-in user's tasks. */
    @Query(() => TaskConnectionType, { name: "tasks" })
    async tasks(
        @CurrentPrincipal() principal: Principal,
        @Args("input") input: PageArgsInput,
    ): Promise<TaskConnectionType> {
        const result = await this.queryBus.execute(new TasksQuery({ request: toTasksRequest(input), principal }))
        return toTaskConnectionType(result)
    }
}
