import type { DeleteTaskRequest } from "../../application/delete-task.contracts"
import type { DeleteTaskInput } from "./dto/delete-task.input"

/** Passes only the validated task fields into the application. */
export const toDeleteTaskRequest = (input: DeleteTaskInput): DeleteTaskRequest => ({
    id: input.id,
})
