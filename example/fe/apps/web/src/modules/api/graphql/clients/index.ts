import { ApolloClient, ApolloLink, HttpLink, InMemoryCache } from "@apollo/client"
import { RetryLink } from "@apollo/client/link/retry"
import { apiUrl } from "@/modules/config"
import type { GraphQLResponse, OperationParams } from "../types"
import { createAccessLink, createRefreshLink } from "./links/auth"
import { createLocaleLink } from "./links/locale"
import { failureOf } from "./failure"

/** A private operation owns its deadline and viewer. Only reads retry network failures automatically. */
export const createAuthApolloClient = (viewerId: string, signal?: AbortSignal): ApolloClient => {
    const timeout = AbortSignal.timeout(15_000)
    const deadline = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    const link = ApolloLink.from([
        new RetryLink({
            attempts: (attempt, operation, error) =>
                attempt === 1 && operation.operationType === "query" && error instanceof TypeError && !deadline.aborted,
        }),
        createRefreshLink(),
        createAccessLink(viewerId),
        createLocaleLink(),
        new HttpLink({ uri: new URL("/graphql", apiUrl()).href, fetchOptions: { signal: deadline } }),
    ])
    return new ApolloClient({
        link,
        cache: new InMemoryCache(),
        defaultOptions: { query: { fetchPolicy: "no-cache" }, mutate: { fetchPolicy: "no-cache" } },
    })
}

/** Keeps transport failures out of user copy and rejects even a successful response that lacks its requested field. */
export const graphqlResponseOf = async <T>(request: Promise<T | null | undefined>): Promise<GraphQLResponse<T>> => {
    try {
        const data = await request
        if (data === undefined || data === null) throw new Error("The operation returned no data")
        return { success: true, data }
    } catch (error) {
        return failureOf(error)
    }
}

/** Preserves the generated input and field type when binding a write to the authenticated client. */
export type AuthMutation<Input, Result> = (
    viewerId: string,
    params: OperationParams<Input>,
) => Promise<GraphQLResponse<Result>>

/** A mutation gets fresh credentials on each call and leaves caching to its SWR owner. */
export const authMutation =
    <Input, Result>(
        write: (client: ApolloClient, input: Input) => Promise<Result | null | undefined>,
    ): AuthMutation<Input, Result> =>
    (viewerId, { request, signal }) =>
        graphqlResponseOf(write(createAuthApolloClient(viewerId, signal), request))
