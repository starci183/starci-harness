import { isDomainError } from "@starci/common"

/** The codes GraphQL gives a document or an input of the caller it does not take. */
const CALLER_CODES: ReadonlySet<string> = new Set(["GRAPHQL_PARSE_FAILED", "GRAPHQL_VALIDATION_FAILED", "BAD_USER_INPUT", "BAD_REQUEST", "PERSISTED_QUERY_NOT_FOUND", "PERSISTED_QUERY_NOT_SUPPORTED", "OPERATION_RESOLUTION_FAILURE"])

const isCallerStatus = (value: unknown): boolean => typeof value === "number" && value >= 300 && value < 500

/** The status a Nest `HttpException` answers with, read by its shape: two copies of Nest have two classes. */
const nestStatus = (cause: object): unknown => {
    const read: unknown = Reflect.get(cause, "getStatus")
    return typeof read === "function" ? Reflect.apply(read, cause, []) : undefined
}

/** The status of an error made to be shown to the caller, as the body parser throws it. An answer somebody else gave us carries a status too, but no `expose`. */
const exposedStatus = (cause: object): unknown => (Reflect.get(cause, "expose") === true ? Reflect.get(cause, "statusCode") : undefined)

const graphqlCode = (cause: object): unknown => {
    const extensions: unknown = Reflect.get(cause, "extensions")
    return typeof extensions === "object" && extensions !== null ? Reflect.get(extensions, "code") : undefined
}

/** The error a layer of GraphQL wrapped, or the error itself. */
export const unwrapped = (cause: unknown): unknown => {
    if (typeof cause !== "object" || cause === null) return cause
    const original: unknown = Reflect.get(cause, "originalError")
    return typeof original === "object" && original !== null ? original : cause
}

/** True for an answer the app gives on purpose: a `DomainError`, an HTTP exception below 500, an input of the caller GraphQL does not take. */
export const isRefusal = (cause: unknown): boolean => {
    try {
        const error = unwrapped(cause)
        if (typeof error !== "object" || error === null) return false
        if (isDomainError(error)) return true
        const code = graphqlCode(error)
        return isCallerStatus(nestStatus(error)) || isCallerStatus(exposedStatus(error)) || (typeof code === "string" && CALLER_CODES.has(code))
    } catch {
        return false
    }
}
