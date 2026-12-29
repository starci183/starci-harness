import type { TypedDocumentNode } from "@apollo/client"
import { graphql } from "../__generated__"
import type { UpdateTaskMutation, UpdateTaskMutationVariables } from "../__generated__/graphql"
import { authMutation, type AuthMutation } from "../clients"
import type { GraphQLResponse } from "../types"

const MUTATION_UPDATE_TASK: TypedDocumentNode<UpdateTaskMutation, UpdateTaskMutationVariables> = graphql(/* GraphQL */ `
    mutation UpdateTask($input: UpdateTaskInput!) {
        updateTask(input: $input) {
            id
            title
            done
        }
    }
`)

/** The variables from this operation's generated contract. */
export type UpdateTaskRequest = UpdateTaskMutationVariables["input"]
/** The field returned to SWR after applying the app's common outcome. */
export type UpdateTaskResponse = GraphQLResponse<UpdateTaskMutation["updateTask"]>

/** Replaces the editable fields of a task owned by the caller. */
export const mutateUpdateTask: AuthMutation<UpdateTaskRequest, UpdateTaskMutation["updateTask"]> = authMutation(
    (client, input) =>
        client.mutate({ mutation: MUTATION_UPDATE_TASK, variables: { input } }).then(({ data }) => data?.updateTask),
)
