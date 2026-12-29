import type { TypedDocumentNode } from "@apollo/client"
import { graphql } from "../__generated__"
import type { TasksQuery, TasksQueryVariables } from "../__generated__/graphql"
import { createAuthApolloClient, graphqlResponseOf } from "../clients"
import type { GraphQLResponse, OperationParams } from "../types"

const QUERY_TASKS: TypedDocumentNode<TasksQuery, TasksQueryVariables> = graphql(/* GraphQL */ `
    query Tasks($page: PageArgs!) {
        tasks(input: $page) {
            nodes {
                id
                title
                done
            }
            pageInfo {
                endCursor
                hasNextPage
            }
        }
    }
`)

/** Generated page consumed by the cursor hook. */
export type TaskPage = TasksQuery["tasks"]

/** Reads the next private page after an opaque cursor. */
export const queryTasks = async (
    viewerId: string,
    { request, signal }: OperationParams<TasksQueryVariables["page"]>,
): Promise<GraphQLResponse<TasksQuery["tasks"]>> =>
    graphqlResponseOf(
        createAuthApolloClient(viewerId, signal)
            .query({ query: QUERY_TASKS, variables: { page: request } })
            .then(({ data }) => data?.tasks),
    )
