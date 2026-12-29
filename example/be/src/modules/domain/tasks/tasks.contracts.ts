import type { PageInfo } from "@modules/platform/pagination"

/** Fields that the owner can see and use to identify a task. */
export interface TaskView {
    /** Stable identifier supplied when creating the task. */
    readonly id: string
    /** The description without leading or trailing whitespace. */
    readonly title: string
    /** Whether the owner has completed the task. */
    readonly done: boolean
}

/** One page of a single account's tasks. */
export interface TaskConnectionView {
    /** The visible tasks, newest first. */
    readonly nodes: ReadonlyArray<TaskView>
    /** How to request older tasks after this page. */
    readonly pageInfo: PageInfo
}
