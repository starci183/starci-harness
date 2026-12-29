import { TasksError, TasksErrorCode } from "./errors/tasks.error"
import type { TaskEntity } from "./persistence/entities"
import type { TaskView } from "./tasks.contracts"

/** The database limits a trimmed title to this many Unicode code points. */
export const TASK_TITLE_MAX_LENGTH: number = 120

/** Refuses empty or oversized descriptions after trimming both ends. */
export const taskTitle = (title: string): string => {
    const trimmed = title.trim()
    if (trimmed.length === 0 || Array.from(trimmed).length > TASK_TITLE_MAX_LENGTH) {
        throw new TasksError({ code: TasksErrorCode.TitleInvalid })
    }
    return trimmed
}

/** Allows only the public fields through, keeping owner and audit data private. */
export const toTask = ({ id, title, done }: TaskEntity): TaskView => ({ id, title, done })
