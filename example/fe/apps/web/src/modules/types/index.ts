export type { DataSlot, SlotLabels } from "./data-slot"

/** A task exposed to the list and editor without the GraphQL envelope or cache metadata. */
export interface Task {
    readonly id: string
    readonly title: string
    readonly done: boolean
}
