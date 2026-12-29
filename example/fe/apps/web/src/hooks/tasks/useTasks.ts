import { useReadFailure } from "@starci/next-data"
import { slotOfSwr } from "@/hooks/slot"
import type { DataSlot, Task } from "@/modules/types"
import { useTaskCommands } from "./useTaskCommands"

type TaskList = Omit<ReturnType<typeof useTaskCommands>, "read"> & {
    readonly tasks: DataSlot<ReadonlyArray<Task>>
    readonly retry: () => void
    readonly hasMore: boolean
    readonly loadingMore: boolean
    readonly moreFailed: boolean
    readonly loadMore: () => void
}

/** Exposes one status for the whole list while keeping the next page retry local to its control. */
export const useTasks = (): TaskList => {
    const { read, ...commands } = useTaskCommands(true)
    const tasks = slotOfSwr(read, useReadFailure(read.error))
    return {
        ...commands,
        tasks,
        retry: () => {
            void read.refresh()
        },
        hasMore: read.hasMore,
        loadingMore: read.loadingMore,
        moreFailed: read.moreFailed,
        loadMore: read.loadMore,
    }
}
