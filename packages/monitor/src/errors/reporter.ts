import { createStackParser } from "@sentry/core"
import { nodeStackLineParser } from "@sentry/core/server"
import type { CaptureOutcome, ErrorContext, ErrorReporter, MonitorSeams } from "../ports.ts"
import { createCapture } from "./capture.ts"
import { processFile } from "./files.ts"
import { sendNow } from "./last-word.ts"
import { isRefusal, unwrapped } from "./refusal.ts"
import { accountIdOf, correlationIdOf, nameOf } from "./scrub.ts"

const PER_MINUTE = 60
const PER_FAULT = 5

/** How long a dying process may stand still for its last event. */
const LAST_WORD_MS = 1_500

/** What the reporter files its events under. */
export interface ErrorReporterOptions {
    readonly app: string
    readonly env: string
    /** `<app>@<version>`. */
    readonly release: string
    readonly commit: string
    /** The project of the tracker; without it nothing leaves and everything else is the same. */
    readonly dsn?: string | undefined
    /** The folder the files of the app are named from. */
    readonly root?: string
    readonly perMinute?: number
    readonly perFault?: number
    readonly fetch?: typeof fetch
}

/** The reporter of a Node process: it can also send while the process dies. */
export interface ProcessErrorReporter extends ErrorReporter {
    /** Sends the error that ends the process, standing still until it has left. */
    captureLast(cause: unknown): CaptureOutcome
}

/** The tags of an event: names of the code, and the two ids that lead to the log and to the trace. */
const tagsOf = (context: ErrorContext, commit: string): Record<string, string | undefined> => {
    const name = context.name === undefined ? undefined : nameOf(context.name)
    return {
        commit,
        source: context.source,
        route: context.source === "request" ? name : undefined,
        field: context.source === "graphql" ? name : undefined,
        queue: context.queue === undefined ? undefined : nameOf(context.queue),
        job: context.source === "job" ? name : undefined,
        event: context.event === undefined ? (context.source === "event" ? name : undefined) : nameOf(context.event),
        correlation_id: correlationIdOf(context.correlationId),
        trace_id: correlationIdOf(context.traceId),
    }
}

/** Sends the faults of a back end to the tracker: each once, a storm limited, a refusal never. */
export const createErrorReporter = (options: ErrorReporterOptions, seams: MonitorSeams): ProcessErrorReporter => {
    const faults = createCapture<ErrorContext>({
        dsn: options.dsn,
        origin: {
            platform: "node",
            release: options.release,
            environment: options.env,
            parser: createStackParser(nodeStackLineParser()),
            file: processFile(options.root ?? process.cwd()),
        },
        perMinute: options.perMinute ?? PER_MINUTE,
        perFault: options.perFault ?? PER_FAULT,
        fetch: options.fetch ?? fetch,
        unwrap: unwrapped,
        refused: (cause, context) => context.forced !== true && isRefusal(cause),
        details: (context) => ({
            tags: tagsOf(context, options.commit),
            transaction: context.name === undefined ? context.event : nameOf(context.name),
            accountId: accountIdOf(context.accountId),
        }),
    }, seams)
    return {
        capture: (cause, context) => faults.capture(cause, context),
        captureLast: (cause) => faults.capture(cause, { source: "process" }, (sender, event) => {
            seams.settled("errors", sendNow(sender.requestOf(event), LAST_WORD_MS) ? "sent" : "failed", 1)
        }),
        flush: (timeoutMs) => faults.flush(timeoutMs),
    }
}
