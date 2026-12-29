import { viewerKey } from "@starci/next-data"
import useSWRMutation, { type SWRMutationResponse } from "swr/mutation"
import { useViewerId } from "@/hooks/auth"
import {
    mutateDeleteTask,
    type DeleteTaskRequest as Input,
    type DeleteTaskResponse as Output,
} from "@/modules/api/graphql/mutations/mutation-delete-task"

const MUTATE_DELETE_TASK_SWR_KEY = "MUTATE_DELETE_TASK_SWR"

/** Removes a single task owned by the caller, with the viewer attached to the mutation key. */
export const useMutateDeleteTaskSwr = (): SWRMutationResponse<Output, Error, ReturnType<typeof viewerKey>, Input> =>
    useSWRMutation<Output, Error, ReturnType<typeof viewerKey>, Input>(
        viewerKey(MUTATE_DELETE_TASK_SWR_KEY, useViewerId() ?? undefined),
        ([, viewerId], { arg }) => mutateDeleteTask(viewerId, { request: arg }),
    )
