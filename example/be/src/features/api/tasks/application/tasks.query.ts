import { Query } from "@nestjs/cqrs"
import type { TaskConnectionView } from "@modules/domain/tasks"
import type { ExecuteParams } from "@modules/platform/cqrs"
import type { TasksRequest } from "./tasks.contracts"

/** Reads one cursor page of the signed-in user's tasks. */
export class TasksQuery extends Query<TaskConnectionView> {
    constructor(readonly params: ExecuteParams<TasksRequest>) {
        super()
    }
}
