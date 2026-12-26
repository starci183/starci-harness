import type { Event, Exception, StackFrame, StackParser } from "@sentry/core"
import { chainOf } from "./seen.ts"
import { scrubText } from "./scrub.ts"

/** The app, the release and the place its events are filed under. */
export interface EventOrigin {
    readonly platform: "node" | "javascript"
    /** `<app>@<version>`, the name the source maps are filed under too. */
    readonly release: string
    readonly environment: string
    readonly parser: StackParser
    /** The path of a file as it may leave, and whether it is code of the app. */
    readonly file: (path: string) => FramePlace
    /** The ids a build with source maps gave its files, by the path the stack names. */
    readonly debugIds?: () => Readonly<Record<string, string>>
    /** An error of the chain that must not leave at all: it is told without it. */
    readonly omit?: (error: object) => boolean
}

/** Where a frame stands. */
export interface FramePlace {
    readonly filename: string
    readonly inApp: boolean
}

/** What stands beside the error; every value was checked by who gives it. */
export interface EventDetails {
    readonly id: string
    /** Seconds since 1970. */
    readonly timestamp: number
    readonly tags: Readonly<Record<string, string | undefined>>
    /** The route, the job or the event it is filed under. */
    readonly transaction?: string | undefined
    readonly accountId?: string | undefined
}

const CLASS_NAME = /^[A-Za-z_$][\w$.]{0,63}$/u
const SYSTEM_CODE = /^[A-Z][A-Z0-9_]{1,40}$/u

const textOf = (error: object, field: string): string => {
    const value: unknown = Reflect.get(error, field)
    return typeof value === "string" ? value : ""
}

const classOf = (error: object): string => {
    const name = textOf(error, "name")
    if (CLASS_NAME.test(name)) return name
    const made: unknown = Reflect.get(error, "constructor")
    const made_name = typeof made === "function" ? made.name : ""
    return CLASS_NAME.test(made_name) ? made_name : "Error"
}

/** What an error says. One of the system without a sentence, as a refused connection to two addresses, says its code. */
const messageOf = (error: object): string => {
    const message = textOf(error, "message")
    if (message !== "") return scrubText(message)
    const code = textOf(error, "code")
    if (SYSTEM_CODE.test(code)) return code
    return error instanceof Error ? "" : scrubText(`thrown object with the keys ${Object.keys(error).slice(0, 10).join(", ")}`)
}

/** The lines of the stack behind the message: a message of several lines could look like frames. */
const framesText = (error: object): string => {
    const stack = textOf(error, "stack")
    const message = textOf(error, "message")
    const at = message === "" ? -1 : stack.indexOf(message)
    const rest = at === -1 ? stack : stack.slice(at + message.length)
    return `Error\n${rest.startsWith("\n") ? rest.slice(1) : rest}`
}

const placed = (frame: StackFrame, origin: EventOrigin): StackFrame => {
    const place = origin.file(frame.filename ?? "")
    return {
        filename: place.filename,
        function: scrubText(frame.function ?? "?", 120),
        in_app: place.inApp,
        ...(frame.lineno === undefined ? {} : { lineno: frame.lineno }),
        ...(frame.colno === undefined ? {} : { colno: frame.colno }),
    }
}

/** The files of the stack that have a source map at the tracker. */
const imagesOf = (errors: readonly object[], origin: EventOrigin): { readonly type: "sourcemap"; readonly code_file: string; readonly debug_id: string }[] => {
    const ids = origin.debugIds?.() ?? {}
    if (Object.keys(ids).length === 0) return []
    const files = new Set(errors.flatMap((error) => origin.parser(framesText(error), 1).map(({ filename }) => filename ?? "")))
    return [...files].flatMap((file) => {
        const id = ids[file]
        return id === undefined ? [] : [{ type: "sourcemap" as const, code_file: origin.file(file).filename, debug_id: id }]
    })
}

const exceptionOf = (error: object, origin: EventOrigin, outermost: boolean): Exception => {
    const frames = origin.parser(framesText(error), 1).map((frame) => placed(frame, origin))
    return {
        type: classOf(error),
        value: messageOf(error),
        mechanism: { type: outermost ? "generic" : "chained", handled: false },
        ...(frames.length === 0 ? {} : { stacktrace: { frames } }),
    }
}

/** An error of several, as the attempts to reach one host by two addresses, is told with the first of them. */
const errorsOf = (cause: unknown): readonly object[] => {
    const chain = chainOf(cause)
    const last = chain.at(-1)
    const several: unknown = last === undefined ? undefined : Reflect.get(last, "errors")
    const first: unknown = Array.isArray(several) ? several[0] : undefined
    return typeof first === "object" && first !== null && !chain.includes(first) ? [...chain, first] : chain
}

const defined = (tags: EventDetails["tags"]): Record<string, string> =>
    Object.fromEntries(Object.entries(tags).filter((entry): entry is [string, string] => entry[1] !== undefined))

/**
 * One event, made here field by field. No client of the SDK takes part, so nothing it would add by itself (headers, a body, a query, cookies,
 * an address, breadcrumbs, the name of the host) can come in.
 */
export const eventOf = (cause: unknown, origin: EventOrigin, details: EventDetails): Event => {
    const errors = errorsOf(cause).filter((error) => origin.omit?.(error) !== true)
    const images = imagesOf(errors, origin)
    const values = errors.length === 0
        ? [{ type: "Error", value: scrubText(`thrown ${typeof cause}: ${String(cause)}`), mechanism: { type: "generic", handled: false } }]
        : errors.map((error, index) => exceptionOf(error, origin, index === 0)).reverse()
    return {
        event_id: details.id,
        timestamp: details.timestamp,
        platform: origin.platform,
        level: "error",
        release: origin.release,
        environment: origin.environment,
        tags: defined(details.tags),
        exception: { values },
        ...(images.length === 0 ? {} : { debug_meta: { images } }),
        ...(details.transaction === undefined ? {} : { transaction: details.transaction }),
        ...(details.accountId === undefined ? {} : { user: { id: details.accountId } }),
    }
}

/** What makes two errors the same for the limit of a storm: the class and where it was thrown, or what it says when nothing tells where. */
export const faultOf = (cause: unknown): string => {
    if (typeof cause !== "object" || cause === null) return `${typeof cause}|${String(cause).replace(/\d+/gu, "#").slice(0, 120)}`
    const lines = framesText(cause).split("\n").slice(1, 4)
    const where = lines.join("|").trim()
    return `${classOf(cause)}|${where === "" ? textOf(cause, "message").replace(/\d+/gu, "#").slice(0, 120) : where}`
}
