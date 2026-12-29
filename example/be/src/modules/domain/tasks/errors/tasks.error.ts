import { DomainError, type ErrorKind } from "@modules/platform/errors"

/** Refusals that a caller can handle without inspecting database errors. */
export enum TasksErrorCode {
    /** The trimmed description is empty or exceeds the title limit. */
    TitleInvalid = "TASKS_TITLE_INVALID",
    /** The page size or the cursor does not belong to this request. */
    PageInvalid = "TASKS_PAGE_INVALID",
    /** A previous insert already claimed the supplied id. */
    AlreadyExists = "TASKS_ALREADY_EXISTS",
    /** No task with this id belongs to the verified account. */
    NotFound = "TASKS_NOT_FOUND",
}

/** Maps every task refusal to the transport's shared error vocabulary. */
export const TASKS_ERROR_KINDS: Record<TasksErrorCode, ErrorKind> = {
    [TasksErrorCode.TitleInvalid]: "invalid",
    [TasksErrorCode.PageInvalid]: "invalid",
    [TasksErrorCode.AlreadyExists]: "conflict",
    [TasksErrorCode.NotFound]: "not-found",
}

/** The only exception thrown for a task rule violation. */
export class TasksError extends DomainError<TasksErrorCode> {}
