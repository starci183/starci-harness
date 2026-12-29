import { CombinedGraphQLErrors, ServerError } from "@apollo/client"
import { SetContextLink } from "@apollo/client/link/context"
import { ErrorLink } from "@apollo/client/link/error"
import { authClient } from "@/modules/auth"

const needsRefresh = (error: unknown): boolean => {
    if (ServerError.is(error)) return error.statusCode === 401
    return (
        CombinedGraphQLErrors.is(error) &&
        error.errors.some(
            ({ extensions }) => extensions?.kind === "unauthenticated" || extensions?.code === "UNAUTHENTICATED",
        )
    )
}

/** Replay once through the downstream token link, never through another refresh handler. */
export const createRefreshLink = (): ErrorLink =>
    new ErrorLink(({ error, operation, forward }) => {
        if (!needsRefresh(error) || operation.getContext().renew === true) return undefined
        operation.setContext({ renew: true })
        return forward(operation)
    })

/** A retried operation must still belong to the original viewer. */
export const createAccessLink = (viewerId: string): SetContextLink =>
    new SetContextLink(async ({ renew }) => {
        const token = renew === true ? await authClient.refreshAccessToken() : await authClient.accessToken()
        if (token === undefined || (await authClient.session())?.userId !== viewerId) {
            throw new Error("The task session is no longer available")
        }
        return { headers: { authorization: `Bearer ${token}` } }
    })
