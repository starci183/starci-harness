import { CombinedGraphQLErrors, ServerError } from "@apollo/client"
import type { GraphQLFailure } from "../types"

/** Only errors classified by the API carry localized text suitable for the toast. */
export const failureOf = (error: unknown): GraphQLFailure => {
    if (CombinedGraphQLErrors.is(error)) {
        const [first] = error.errors
        const code = first?.extensions?.code
        const kind = first?.extensions?.kind
        if (typeof code === "string" && typeof kind === "string") {
            return { success: false, error: code, kind, message: first?.message ?? "" }
        }
        if (code === "UNAUTHENTICATED") return { success: false, error: code, kind: "unauthenticated", message: "" }
        if (code === "FORBIDDEN") return { success: false, error: code, kind: "forbidden", message: "" }
    }
    if (ServerError.is(error) && (error.statusCode === 401 || error.statusCode === 403)) {
        const kind = error.statusCode === 401 ? "unauthenticated" : "forbidden"
        return { success: false, error: String(error.statusCode), kind, message: "" }
    }
    return { success: false, error: "TRANSPORT_FAILED", kind: "unavailable", message: "" }
}
