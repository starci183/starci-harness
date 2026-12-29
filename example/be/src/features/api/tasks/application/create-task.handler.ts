import { CommandHandler } from "@nestjs/cqrs"
import { TasksService, type TaskView } from "@modules/domain/tasks"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { CreateTaskCommand } from "./create-task.command"

@CommandHandler(CreateTaskCommand)
/** Creates a task under the caller's account using a stable client id. */
export class CreateTaskHandler extends ICQRSHandler<CreateTaskCommand, TaskView> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly tasksService: TasksService,
    ) {
        super(logger)
    }

    protected override process(command: CreateTaskCommand): Promise<TaskView> {
        return this.tasksService.create(
            command.params.principal.id,
            command.params.request.id,
            command.params.request.title,
        )
    }
}
