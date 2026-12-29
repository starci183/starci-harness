import { viewerKey } from "@starci/next-data"
import useSWRMutation, { type SWRMutationResponse } from "swr/mutation"
import { useViewerId } from "@/hooks/auth"
import {
    mutateCreateTask,
    type CreateTaskRequest as Input,
    type CreateTaskResponse as Output,
} from "@/modules/api/graphql/mutations/mutation-create-task"

const MUTATE_CREATE_TASK_SWR_KEY = "MUTATE_CREATE_TASK_SWR"

/** Creates a task with a client identity that survives a replay, with the viewer attached to the mutation key. */
export const useMutateCreateTaskSwr = (): SWRMutationResponse<Output, Error, ReturnType<typeof viewerKey>, Input> =>
    useSWRMutation<Output, Error, ReturnType<typeof viewerKey>, Input>(
        viewerKey(MUTATE_CREATE_TASK_SWR_KEY, useViewerId() ?? undefined),
        ([, viewerId], { arg }) => mutateCreateTask(viewerId, { request: arg }),
    )
