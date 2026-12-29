import { QueryHandler } from "@nestjs/cqrs"
import { TasksService, type TaskConnectionView } from "@modules/domain/tasks"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { TasksQuery } from "./tasks.query"

@QueryHandler(TasksQuery)
/** Reads one cursor page of the signed-in user's tasks. */
export class TasksHandler extends ICQRSHandler<TasksQuery, TaskConnectionView> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly tasksService: TasksService,
    ) {
        super(logger)
    }

    protected override process(query: TasksQuery): Promise<TaskConnectionView> {
        return this.tasksService.list(query.params.principal.id, query.params.request.page)
    }
}
