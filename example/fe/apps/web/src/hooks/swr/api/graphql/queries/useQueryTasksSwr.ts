import { viewerKey } from "@starci/next-data"
import useSWRInfinite from "swr/infinite"
import { useViewerId } from "@/hooks/auth"
import { queryTasks, type TaskPage as Page } from "@/modules/api/graphql/queries/query-tasks"
import type { Task } from "@/modules/types"

const QUERY_TASKS_SWR_KEY = "QUERY_TASKS_SWR"
const PAGE_SIZE = 20
type PageKey = readonly [string, string, number, string | null]

interface TaskRead {
    readonly data: ReadonlyArray<Task> | undefined
    readonly error: Error | undefined
    readonly isLoading: boolean
    readonly isValidating: boolean
    readonly hasMore: boolean
    readonly loadingMore: boolean
    readonly moreFailed: boolean
    readonly loadMore: () => void
    readonly refresh: () => Promise<unknown>
}

const fetchPage = async ([, viewerId, first, after]: PageKey): Promise<Page> => {
    const result = await queryTasks(viewerId, { request: { first, after } })
    if (!result.success) throw new Error("The task page was refused", { cause: result })
    return result.data
}

/** Each cursor gets its own cache key. A guest has no key, even after the session check completes. */
export const useQueryTasksSwr = (watch: boolean): TaskRead => {
    const owner = viewerKey(QUERY_TASKS_SWR_KEY, useViewerId() ?? undefined)
    const getKey = (index: number, previous: Page | null): PageKey | null => {
        if (owner === null || (index > 0 && previous?.pageInfo.hasNextPage !== true)) return null
        return [...owner, PAGE_SIZE, previous?.pageInfo.endCursor ?? null]
    }
    const read = useSWRInfinite<Page, Error, typeof getKey>(getKey, fetchPage, { refreshInterval: watch ? 60_000 : 0 })
    const hasMore = read.data?.at(-1)?.pageInfo.hasNextPage === true
    const requested = hasMore && read.size > (read.data?.length ?? 0)
    const moreFailed = requested && read.error !== undefined
    return {
        data: read.data?.flatMap(({ nodes }) => nodes.map(({ id, title, done }) => ({ id, title, done }))),
        error: read.error,
        isLoading: read.isLoading,
        isValidating: read.isValidating,
        hasMore,
        moreFailed,
        loadingMore: requested && !moreFailed,
        loadMore: () => {
            if (moreFailed) void read.mutate()
            else if (hasMore && !requested) void read.setSize(read.size + 1)
        },
        refresh: () => read.mutate(),
    }
}
