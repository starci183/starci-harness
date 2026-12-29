import type { UpdateTaskRequest } from "../../application/update-task.contracts"
import type { UpdateTaskInput } from "./dto/update-task.input"

/** Passes only the validated task fields into the application. */
export const toUpdateTaskRequest = (input: UpdateTaskInput): UpdateTaskRequest => ({
    id: input.id,
    title: input.title,
    done: input.done,
})
