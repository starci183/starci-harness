import type { TypedDocumentNode } from "@apollo/client"
import { graphql } from "../__generated__"
import type { DeleteTaskMutation, DeleteTaskMutationVariables } from "../__generated__/graphql"
import { authMutation, type AuthMutation } from "../clients"
import type { GraphQLResponse } from "../types"

const MUTATION_DELETE_TASK: TypedDocumentNode<DeleteTaskMutation, DeleteTaskMutationVariables> = graphql(/* GraphQL */ `
    mutation DeleteTask($input: DeleteTaskInput!) {
        deleteTask(input: $input)
    }
`)

/** The variables from this operation's generated contract. */
export type DeleteTaskRequest = DeleteTaskMutationVariables["input"]
/** The field returned to SWR after applying the app's common outcome. */
export type DeleteTaskResponse = GraphQLResponse<DeleteTaskMutation["deleteTask"]>

/** Removes a single task owned by the caller. */
export const mutateDeleteTask: AuthMutation<DeleteTaskRequest, DeleteTaskMutation["deleteTask"]> = authMutation(
    (client, input) =>
        client.mutate({ mutation: MUTATION_DELETE_TASK, variables: { input } }).then(({ data }) => data?.deleteTask),
)
