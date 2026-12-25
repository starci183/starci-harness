import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common"
import type { IncomingMessage } from "node:http"
import { tap } from "rxjs"
import type { Observable } from "rxjs"
import { CATALOG } from "../metrics/catalog.ts"
import type { CallOutcome } from "../metrics/catalog.ts"
import type { ErrorContext } from "../ports.ts"
import { routeOf } from "./http-server.ts"
import type { SeamParts } from "./http-server.ts"

/** Hands a fault to the reporter with what the seam knows of it. */
export type Capture = (cause: unknown, context: Pick<ErrorContext, "source" | "name">) => void

/** The field of a GraphQL operation, or undefined for a field inside an answer. */
export const rootFieldOf = (info: unknown): string | undefined => {
    if (typeof info !== "object" || info === null) return undefined
    const path: unknown = Reflect.get(info, "path")
    if (typeof path === "object" && path !== null && Reflect.get(path, "prev") !== undefined) return undefined
    const parent: unknown = Reflect.get(info, "parentType")
    const type: unknown = typeof parent === "object" && parent !== null ? Reflect.get(parent, "name") : undefined
    const field: unknown = Reflect.get(info, "fieldName")
    return typeof type === "string" && typeof field === "string" ? `${type}.${field}` : undefined
}

/** Sees what a handler of a controller or a resolver throws, and how long a field of GraphQL takes: every one of those calls is the same path to HTTP, and mostly answers 200. */
export class MonitorInterceptor implements NestInterceptor {
    readonly #parts: SeamParts
    readonly #capture: Capture
    readonly #isRefusal: (cause: unknown) => boolean

    constructor(parts: SeamParts, capture: Capture, isRefusal: (cause: unknown) => boolean) {
        this.#parts = parts
        this.#capture = capture
        this.#isRefusal = isRefusal
    }

    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const type = context.getType<string>()
        if (type === "graphql") return this.#field(rootFieldOf(context.getArgByIndex(3)), next)
        if (type !== "http") return next.handle()
        const request = context.switchToHttp().getRequest<IncomingMessage>()
        return next.handle().pipe(tap({ error: (cause: unknown) => { this.#capture(cause, { source: "request", name: routeOf(request) }) } }))
    }

    #field(field: string | undefined, next: CallHandler): Observable<unknown> {
        if (field === undefined) return next.handle()
        const { registry, log, elapsed } = this.#parts
        const started = elapsed()
        const settle = (outcome: CallOutcome): void => {
            log.guard("graphql", () => { registry.observe(CATALOG.graphqlDuration.definition.name, { field, outcome }, (elapsed() - started) / 1000) })
        }
        return next.handle().pipe(tap({
            error: (cause: unknown) => {
                settle(this.#isRefusal(cause) ? "refused" : "failed")
                this.#capture(cause, { source: "graphql", name: field })
            },
            complete: () => { settle("ok") },
            // whoever asked took the first answer and stopped listening
            unsubscribe: () => { settle("ok") },
        }))
    }
}
