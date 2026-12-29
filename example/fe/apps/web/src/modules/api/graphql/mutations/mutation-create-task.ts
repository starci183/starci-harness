import type { TypedDocumentNode } from "@apollo/client"
import { graphql } from "../__generated__"
import type { CreateTaskMutation, CreateTaskMutationVariables } from "../__generated__/graphql"
import { authMutation, type AuthMutation } from "../clients"
import type { GraphQLResponse } from "../types"

const MUTATION_CREATE_TASK: TypedDocumentNode<CreateTaskMutation, CreateTaskMutationVariables> = graphql(/* GraphQL */ `
    mutation CreateTask($input: CreateTaskInput!) {
        createTask(input: $input) {
            id
            title
            done
        }
    }
`)

/** The variables from this operation's generated contract. */
export type CreateTaskRequest = CreateTaskMutationVariables["input"]
/** The field returned to SWR after applying the app's common outcome. */
export type CreateTaskResponse = GraphQLResponse<CreateTaskMutation["createTask"]>

/** Creates a task with a client identity that survives a replay. */
export const mutateCreateTask: AuthMutation<CreateTaskRequest, CreateTaskMutation["createTask"]> = authMutation(
    (client, input) =>
        client.mutate({ mutation: MUTATION_CREATE_TASK, variables: { input } }).then(({ data }) => data?.createTask),
)
