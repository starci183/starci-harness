import { Command } from "@nestjs/cqrs"
import type { TaskView } from "@modules/domain/tasks"
import type { ExecuteParams } from "@modules/platform/cqrs"
import type { CreateTaskRequest } from "./create-task.contracts"

/** Creates a task under the caller's account using a stable client id. */
export class CreateTaskCommand extends Command<TaskView> {
    constructor(readonly params: ExecuteParams<CreateTaskRequest>) {
        super()
    }
}
