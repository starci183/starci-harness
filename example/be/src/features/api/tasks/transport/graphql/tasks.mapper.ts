import type { TaskConnectionView } from "@modules/domain/tasks"
import type { TaskConnectionType } from "./dto/task-connection.type"
import { toTaskType } from "./task.mapper"
import type { TasksRequest } from "../../application/tasks.contracts"
import type { PageArgsInput } from "./dto/page-args.input"

/** Passes only the validated page bounds into the application. */
export const toTasksRequest = (input: PageArgsInput): TasksRequest => ({
    page: { ...input },
})

/** Returns the cursor alongside the visible fields of each task. */
export const toTaskConnectionType = (result: TaskConnectionView): TaskConnectionType => ({
    nodes: result.nodes.map((task) => toTaskType(task)),
    pageInfo: { endCursor: result.pageInfo.endCursor, hasNextPage: result.pageInfo.hasNextPage },
})
