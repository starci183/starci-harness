import type { ActFailure } from "./effects.port.ts"

/** The system codes of a connection that was never opened: no request left. */
const NEVER_OPENED: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])

/** Answers of the 4xx class that do not say whether an earlier request of the same act went through. */
const UNDECIDED: ReadonlySet<number> = new Set([408, 409, 425])

/** How deep the causes of an error are read. */
const MAX_DEPTH = 8

const fieldOf = (value: unknown, field: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined)

/** The HTTP statuses an error carries, where a client keeps them: on the error or on its response. */
const statusesOf = (cause: unknown): readonly number[] =>
    [fieldOf(cause, "status"), fieldOf(cause, "statusCode"), fieldOf(fieldOf(cause, "response"), "status")].filter((status) => typeof status === "number")

const isRefusal = (status: number): boolean => status >= 400 && status < 500 && !UNDECIDED.has(status)

/** An answer of a mail server that refuses the message for everyone. One that took some of the recipients has sent it to them. */
const isMailRefusal = (cause: unknown): boolean => {
    const code = fieldOf(cause, "responseCode")
    const accepted = fieldOf(cause, "accepted")
    return typeof code === "number" && code >= 400 && code < 600 && !(Array.isArray(accepted) && accepted.length > 0)
}

const isNeverOpened = (cause: unknown): boolean => {
    const code = fieldOf(cause, "code")
    return fieldOf(cause, "syscall") === "connect" || (typeof code === "string" && NEVER_OPENED.has(code))
}

/** The error and what caused it, from the outside in. */
const chainOf = (cause: unknown): readonly unknown[] => {
    const chain: unknown[] = []
    for (let next = cause; next !== undefined && next !== null && chain.length < MAX_DEPTH; next = fieldOf(next, "cause")) chain.push(next)
    return chain
}

/**
 * True when a failure proves that the act was not made: it says `notMade: true`, no connection was opened, or the other side answered that it refuses. Anything else, a timeout and a broken
 * connection above all, may come after the request was taken. The first word of the owner, `notMade` as true or false, counts before what is read from the error.
 */
export const isNotMade = (cause: unknown): boolean => {
    const chain = chainOf(cause)
    const word = chain.map((link) => fieldOf(link, "notMade")).find((said) => typeof said === "boolean")
    if (typeof word === "boolean") return word
    const statuses = chain.flatMap(statusesOf)
    // an error of the app may give the answer of the other side a status of its own: one that does not refuse outweighs the others
    return statuses.length > 0 ? statuses.every(isRefusal) : chain.some((link) => isNeverOpened(link) || isMailRefusal(link))
}

/** The same error, which now says that the act was not made: for an integration that knows it better than the error shows. */
export const notMade = <E extends Error>(error: E): E & ActFailure => Object.assign(error, { notMade: true })

/** Does what an act needs before it leaves, a read of the database or a rendering: a failure of it says that the act was not made. One that has its own word, true or false, keeps it. */
export const beforeActing = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
        return await work()
    } catch (cause) {
        if (chainOf(cause).some((link) => typeof fieldOf(link, "notMade") === "boolean")) throw cause
        throw notMade(cause instanceof Error ? cause : new Error(String(cause), { cause }))
    }
}
