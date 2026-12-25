import { uuid4 } from "@sentry/core"
import type { Event } from "@sentry/core"
import type { CaptureOutcome, MonitorSeams } from "../ports.ts"
import { eventOf, faultOf } from "./event.ts"
import type { EventDetails, EventOrigin } from "./event.ts"
import { createLimiter } from "./limiter.ts"
import { createSeen } from "./seen.ts"
import { createSender } from "./sender.ts"
import type { Sender } from "./sender.ts"

/** What one side (a back end, the server of Next, a browser) gives to send its faults. */
export interface CaptureOptions<C> {
    /** The project of the tracker; without it nothing leaves and everything else is the same. */
    readonly dsn: string | undefined
    readonly origin: EventOrigin
    readonly perMinute: number
    /** Of one fault in a minute. */
    readonly perFault: number
    readonly fetch: typeof fetch
    readonly request?: RequestInit
    /** The error itself, out of what a layer wrapped around it. */
    readonly unwrap?: (cause: unknown) => unknown
    /** True for what is no fault. */
    readonly refused: (cause: unknown, context: C) => boolean
    readonly details: (context: C) => Omit<EventDetails, "id" | "timestamp">
}

/** Decides what leaves, and hands it over. */
export interface Capture<C> {
    /** Never throws. `hand` gives the event away in another way than the usual one. */
    capture(cause: unknown, context: C, hand?: (sender: Sender, event: Event) => void): CaptureOutcome
    flush(timeoutMs: number): Promise<void>
}

const handOver = (sender: Sender, event: Event): void => { sender.send(event) }

/** The way of every fault to the tracker: refusals stay, one failure goes once, a storm is limited, and what goes holds nothing of a person. */
export const createCapture = <C>(options: CaptureOptions<C>, seams: MonitorSeams): Capture<C> => {
    const now = (): number => seams.now()
    const seen = createSeen(now)
    const mayLeave = createLimiter({ perMinute: options.perMinute, perFault: options.perFault, now })
    const unwrap = options.unwrap ?? ((cause: unknown): unknown => cause)
    const sender = options.dsn === undefined ? undefined : createSender({
        dsn: options.dsn,
        fetch: (input, init) => seams.quietly(() => options.fetch(input, init)),
        ...(options.request === undefined ? {} : { request: options.request }),
        settled: (outcome, count) => {
            seams.settled("errors", outcome, count)
            if (outcome === "failed") seams.warn("monitor.errors.unreachable")
        },
    })
    if (options.dsn !== undefined && sender === undefined) seams.warn("monitor.errors.dsn-invalid")
    return {
        capture: (cause, context, hand = handOver) => {
            try {
                if (options.refused(cause, context)) return "refusal"
                const error = unwrap(cause)
                if (seen.has(error)) return "seen"
                seen.mark(error)
                if (sender === undefined) return "off"
                if (!mayLeave(faultOf(error))) {
                    seams.settled("errors", "dropped", 1)
                    return "limited"
                }
                hand(sender, eventOf(error, options.origin, { ...options.details(context), id: uuid4(), timestamp: now() / 1000 }))
                return "sent"
            } catch {
                // An error whose own fields throw when they are read: it is counted and left alone.
                seams.settled("errors", "failed", 1)
                return "limited"
            }
        },
        flush: async (timeoutMs) => { await sender?.flush(timeoutMs) },
    }
}
