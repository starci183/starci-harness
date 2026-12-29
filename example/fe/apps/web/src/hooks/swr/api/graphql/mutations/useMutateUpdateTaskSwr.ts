import { viewerKey } from "@starci/next-data"
import useSWRMutation, { type SWRMutationResponse } from "swr/mutation"
import { useViewerId } from "@/hooks/auth"
import {
    mutateUpdateTask,
    type UpdateTaskRequest as Input,
    type UpdateTaskResponse as Output,
} from "@/modules/api/graphql/mutations/mutation-update-task"

const MUTATE_UPDATE_TASK_SWR_KEY = "MUTATE_UPDATE_TASK_SWR"

/** Replaces the editable fields of a task owned by the caller, with the viewer attached to the mutation key. */
export const useMutateUpdateTaskSwr = (): SWRMutationResponse<Output, Error, ReturnType<typeof viewerKey>, Input> =>
    useSWRMutation<Output, Error, ReturnType<typeof viewerKey>, Input>(
        viewerKey(MUTATE_UPDATE_TASK_SWR_KEY, useViewerId() ?? undefined),
        ([, viewerId], { arg }) => mutateUpdateTask(viewerId, { request: arg }),
    )
