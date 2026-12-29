import type { CreateTaskRequest } from "../../application/create-task.contracts"
import type { CreateTaskInput } from "./dto/create-task.input"

/** Passes only the validated task fields into the application. */
export const toCreateTaskRequest = (input: CreateTaskInput): CreateTaskRequest => ({
    id: input.id,
    title: input.title,
})
