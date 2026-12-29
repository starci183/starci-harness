import { CommandHandler } from "@nestjs/cqrs"
import { TasksService } from "@modules/domain/tasks"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { DeleteTaskCommand } from "./delete-task.command"

@CommandHandler(DeleteTaskCommand)
/** Removes one task belonging to the caller. */
export class DeleteTaskHandler extends ICQRSHandler<DeleteTaskCommand, void> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly tasksService: TasksService,
    ) {
        super(logger)
    }

    protected override process(command: DeleteTaskCommand): Promise<void> {
        return this.tasksService.delete(command.params.principal.id, command.params.request.id)
    }
}
