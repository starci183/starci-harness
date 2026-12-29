import type { PageArgs } from "@modules/platform/pagination"

/** Data selected by the caller. Ownership comes from the verified session. */
export interface TasksRequest {
    /** The page size and optional cursor returned by the preceding read. */
    readonly page: PageArgs
}
