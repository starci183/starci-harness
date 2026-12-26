import type { ActFailure } from "./effects.port.ts"
import { OutsideAnswer } from "./outside-answer.ts"

/** The system codes of a connection that was never opened: no request left. */
const NEVER_OPENED: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])

/** The system calls that come before a connection: a name that is not found and a side that does not take one. */
const BEFORE_CONNECTED: ReadonlySet<unknown> = new Set(["connect", "getaddrinfo"])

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
    // Node tries every address of a name and says what became of each
    const attempts = fieldOf(cause, "errors")
    if (Array.isArray(attempts)) return attempts.length > 0 && attempts.every(isNeverOpened)
    const code = fieldOf(cause, "code")
    return BEFORE_CONNECTED.has(fieldOf(cause, "syscall")) || (typeof code === "string" && NEVER_OPENED.has(code))
}

/** The error and what caused it, from the outside in. */
const chainOf = (cause: unknown): readonly unknown[] => {
    const chain: unknown[] = []
    for (let next = cause; next !== undefined && next !== null && chain.length < MAX_DEPTH; next = fieldOf(next, "cause")) chain.push(next)
    return chain
}

/** The outermost word on the act in an error and its causes, or undefined when nobody said one. */
const wordOf = (cause: unknown): boolean | undefined => chainOf(cause).map((link) => fieldOf(link, "notMade")).find((said) => typeof said === "boolean")

/** True when the facts of a failure of the request itself prove that it was not made: no connection was opened, or the other side answered that it refuses. */
const isRefusedOrUnsent = (cause: unknown): boolean => {
    const chain = chainOf(cause)
    const statuses = chain.flatMap(statusesOf)
    // a client may give the answer of the other side a status of its own: one that does not refuse outweighs the others
    return statuses.length > 0 ? statuses.every(isRefusal) : chain.some((link) => isNeverOpened(link) || isMailRefusal(link))
}

/**
 * True when whoever made the call says that the act was not made: `notMade: true` on the error or on one of its causes, the outermost word first. What an error shows by itself never counts, for it
 * does not say whose it is: the database of the app that refuses a connection after the other side has answered reads the same as another side that is away, and the act would be made twice.
 */
export const isNotMade = (cause: unknown): boolean => wordOf(cause) === true

const saying = <E extends Error>(error: E, word: boolean): E & ActFailure => Object.assign(error, { notMade: word })

const errorOf = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause), { cause }))

/** The same error, which now says that the act was not made: for an integration that knows it. */
export const notMade = <E extends Error>(error: E): E & ActFailure => saying(error, true)

/** Does what an act needs before it leaves, a read of the database or a rendering: a failure of it says that the act was not made. One that has its own word, true or false, keeps it. */
export const beforeActing = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
        return await work()
    } catch (cause) {
        throw wordOf(cause) === undefined ? notMade(errorOf(cause)) : cause
    }
}

/** Runs what an act does outside; a failure without a word gets the one `judge` finds. */
const answerOf = async <T>(work: () => Promise<T>, judge: (cause: unknown) => boolean): Promise<OutsideAnswer<T>> => {
    try {
        return new OutsideAnswer(await work())
    } catch (cause) {
        throw wordOf(cause) === undefined ? saying(errorOf(cause), judge(cause)) : cause
    }
}

/**
 * Makes the one request of an act, and lets its failure say whether it was made: not when no connection was opened or the other side answered that it refuses (4xx, or the refusal of a mail server);
 * perhaps after anything else, a timeout and a broken connection above all. Only the request stands inside: a database of the app that is away in here would be taken for the other side.
 * The client must not follow a redirect: `redirect: "error"`, or `"manual"` and an error with the status for a 3xx. A request that was taken and answered with a redirect to a side that is away fails with
 * the very error of one that never left, nothing on it tells them apart, and the act would be made twice. `fetch` follows unless told otherwise. A client that tries again by itself hides its first request
 * the same way. An integration that knows more than the status, such as a 503 that is a refusal, says `notMade` on the error itself, and that word counts. Work that does more than the request goes into
 * `outsideWork`.
 */
export const outsideCall = <T>(request: () => Promise<T>): Promise<OutsideAnswer<T>> => answerOf(request, isRefusedOrUnsent)

/**
 * Runs an operation of the app that makes the request somewhere in its layers and does work of its own around it, such as a line in its database. What its error shows is never read, for it may be that
 * of the app: without a word the act was perhaps made. The layer that makes the request puts it in `outsideCall`, whose word comes up with the error.
 */
export const outsideWork = <T>(work: () => Promise<T>): Promise<OutsideAnswer<T>> => answerOf(work, () => false)
