import type { QuotaWindow } from "./providers.ts"
import type { RateLimitInfo } from "./headers.ts"
import type { ErrorClass, RequestOutcome } from "./types.ts"

/** What an `AttemptError` may carry beyond its class and message. */
export interface AttemptErrorOptions {
    readonly status?: number
    readonly info?: RateLimitInfo | null
    readonly missingKey?: boolean
    /** The provider's error code, for the blacklist event. */
    readonly code?: string
    /** A quota window the provider's answer named. */
    readonly window?: QuotaWindow
    /** What became of the request; absent: unknown. */
    readonly outcome?: RequestOutcome
}

/** A failed attempt inside the router, before it becomes part of an `AiRouterError`. */
export class AttemptError extends Error {
    readonly errorClass: ErrorClass
    readonly status: number | undefined
    readonly info: RateLimitInfo | null
    readonly missingKey: boolean
    readonly code: string | undefined
    readonly window: QuotaWindow | undefined
    readonly outcome: RequestOutcome

    /** Builds the error. */
    constructor(errorClass: ErrorClass, message: string, options: AttemptErrorOptions = {}) {
        super(message)
        this.errorClass = errorClass
        this.status = options.status
        this.info = options.info ?? null
        this.missingKey = options.missingKey ?? false
        this.code = options.code
        this.window = options.window
        this.outcome = options.outcome ?? "unknown"
    }

    /** The same failure with another message (a scrubbed one), or another outcome. */
    with({ message = this.message, outcome = this.outcome }: { readonly message?: string; readonly outcome?: RequestOutcome }): AttemptError {
        return new AttemptError(this.errorClass, message, {
            ...(this.status === undefined ? {} : { status: this.status }),
            info: this.info,
            missingKey: this.missingKey,
            ...(this.code === undefined ? {} : { code: this.code }),
            ...(this.window === undefined ? {} : { window: this.window }),
            outcome,
        })
    }
}
