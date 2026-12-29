import { Command } from "@nestjs/cqrs"
import type { TaskView } from "@modules/domain/tasks"
import type { ExecuteParams } from "@modules/platform/cqrs"
import type { UpdateTaskRequest } from "./update-task.contracts"

/** Sets the title and completion state of one task the caller owns. */
export class UpdateTaskCommand extends Command<TaskView> {
    constructor(readonly params: ExecuteParams<UpdateTaskRequest>) {
        super()
    }
}
