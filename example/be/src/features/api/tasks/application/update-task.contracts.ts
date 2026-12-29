/** Data selected by the caller. Ownership comes from the verified session. */
export interface UpdateTaskRequest {
    /** Stable task identifier. */
    readonly id: string
    /** Task title after trimming surrounding whitespace. */
    readonly title: string
    /** Whether the caller has completed the task. */
    readonly done: boolean
}
