import { CommandHandler } from "@nestjs/cqrs"
import { TasksService, type TaskView } from "@modules/domain/tasks"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { UpdateTaskCommand } from "./update-task.command"

@CommandHandler(UpdateTaskCommand)
/** Sets the title and completion state of one task the caller owns. */
export class UpdateTaskHandler extends ICQRSHandler<UpdateTaskCommand, TaskView> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly tasksService: TasksService,
    ) {
        super(logger)
    }

    protected override process(command: UpdateTaskCommand): Promise<TaskView> {
        return this.tasksService.update(
            command.params.principal.id,
            command.params.request.id,
            command.params.request.title,
            command.params.request.done,
        )
    }
}
