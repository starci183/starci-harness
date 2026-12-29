import { Command } from "@nestjs/cqrs"
import type { ExecuteParams } from "@modules/platform/cqrs"
import type { DeleteTaskRequest } from "./delete-task.contracts"

/** Removes one task belonging to the caller. */
export class DeleteTaskCommand extends Command<void> {
    constructor(readonly params: ExecuteParams<DeleteTaskRequest>) {
        super()
    }
}
