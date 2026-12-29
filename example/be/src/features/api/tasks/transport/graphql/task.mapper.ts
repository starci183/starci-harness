import type { TaskView } from "@modules/domain/tasks"
import type { TaskType } from "./dto/task.type"

/** Exposes only the fields shared by task reads and mutations. */
export const toTaskType = (task: TaskView): TaskType => ({
    id: task.id,
    title: task.title,
    done: task.done,
})
