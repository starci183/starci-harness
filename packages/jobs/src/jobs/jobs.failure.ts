import { DomainError } from "@starci/common"

/** The longest detail an error adds to the text of a failure: a short sentence, never a body. */
const MAX_DETAIL = 400

/** The longest text kept of a failure. */
const MAX_TEXT = 2000

/** The sentence an error vouches for as `failureDetail`: its owner has taken keys, headers and bodies out. Nothing else of the error is read. */
const detailOf = (cause: unknown): string => {
    const detail: unknown = typeof cause === "object" && cause !== null ? Reflect.get(cause, "failureDetail") : undefined
    const text = typeof detail === "string" ? detail.trim() : ""
    return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL)}...` : text
}

const headOf = (cause: unknown): string => {
    if (cause instanceof DomainError) return cause.message
    return cause instanceof Error ? `${cause.name}: ${cause.message}` : "unknown failure"
}

/** What the row of a job and its alert say of a failure: the code of a coded error, else its name and message; then the detail the error vouches for. */
export const failureTextOf = (cause: unknown): string => {
    const detail = detailOf(cause)
    return (detail === "" ? headOf(cause) : `${headOf(cause)}: ${detail}`).slice(0, MAX_TEXT)
}
