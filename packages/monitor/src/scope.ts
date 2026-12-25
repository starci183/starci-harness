import { AsyncLocalStorage } from "node:async_hooks"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { Tracer } from "./ports.ts"

/** The request a scope belongs to. */
export interface RequestPair {
    readonly request: IncomingMessage
    readonly response: ServerResponse
}

/** What is known of the work that runs: its request, the id a job was handed, and who opens its spans. */
export interface Scope {
    readonly pair?: RequestPair
    readonly correlationId?: string
    readonly tracer: Tracer
}

/** The ids of the running trace, for the lines of the log: a record, so that it fits the fields of any logger. */
export type TraceFields = Readonly<Partial<Record<"traceId" | "spanId", string>>>

const scopes = new AsyncLocalStorage<Scope>()

const PLAIN_ID = /^[\x21-\x7E]{1,128}$/u

/** The scope of the running work. */
export const currentScope = (): Scope | undefined => scopes.getStore()

/** Runs work in a scope of its own. */
export const runInScope = <T>(scope: Scope, work: () => T): T => scopes.run(scope, work)

/** Puts everything that follows in this asynchronous run into the scope; for the moment a request arrives, where there is no work to wrap. */
export const enterScope = (scope: Scope): void => { scopes.enterWith(scope) }

/** The id the app gave the running work. The package makes none: a second id beside the app's would lead to no line of its log. */
export const correlationIdOf = (scope: Scope | undefined, ofApp?: () => string | undefined): string | undefined => {
    const candidates = [scope?.correlationId, ofApp?.(), scope?.pair?.response.getHeader("x-request-id")]
    return candidates.find((id): id is string => typeof id === "string" && PLAIN_ID.test(id))
}

/** The ids of the running trace, for every line of the app's log; empty without traces. A plain function, for a logger is built before the container. */
export const traceFields = (): TraceFields => currentScope()?.tracer.fields() ?? {}
