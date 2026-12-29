/** Data selected by the caller. Ownership comes from the verified session. */
export interface CreateTaskRequest {
    /** Stable task identifier. */
    readonly id: string
    /** Task title after trimming surrounding whitespace. */
    readonly title: string
}
