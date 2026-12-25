import { CombinedGraphQLErrors } from "@apollo/client"
import { RetryLink } from "@apollo/client/link/retry"
import { OperationTypeNode } from "graphql"
import { RETRY_POLICY } from "./options"

/**
 * Asks a query again after a transient network failure, with jittered exponential backoff. A mutation is sent once: when no answer comes nobody knows
 * whether the back end did it, and a second one would do it twice. A GraphQL error is an answer of the back end and is never retried. First in the
 * chain, so every other link sees the operation once per attempt.
 */
export const createRetryLink = (): RetryLink =>
    new RetryLink({
        delay: { initial: RETRY_POLICY.initialDelayMs, max: RETRY_POLICY.maxDelayMs, jitter: true },
        attempts: {
            max: RETRY_POLICY.maxAttempts,
            retryIf: (error, operation) =>
                operation.operationType === OperationTypeNode.QUERY && !CombinedGraphQLErrors.is(error),
        },
    })
