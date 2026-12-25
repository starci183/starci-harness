import { DomainError } from "@starci/common"
import { classifyFailure } from "@starci/nest-kit"
import type { FailureClass } from "@starci/nest-kit"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"

/** How an event a consumer failed on is handed to it again. */
export interface EventLadder {
    /** The tries an event gets, the first included; it is set aside after them. */
    readonly tries: number
    /** The pause after the first failed try, the second, and so on, in milliseconds. */
    readonly pausesMs: readonly number[]
    /** The pause after the first failure that passes by itself, in milliseconds; every further one in a row doubles it. */
    readonly outageFirstMs: number
    /** The longest pause after a failure that passes by itself, in milliseconds. */
    readonly outageLongestMs: number
}

/**
 * The ladder of every consumer: five tries within about eleven minutes. An outage uses up none of them; its pauses double from one second to ten minutes, so an event comes back at
 * most about as long after an outage as the outage lasted.
 */
export const EVENT_LADDER: EventLadder = { tries: 5, pausesMs: [1_000, 10_000, 60_000, 600_000], outageFirstMs: 1_000, outageLongestMs: 600_000 }

/** The pause after failed try number `tries`, or null when it was the last one. */
export const pauseAfter = (ladder: EventLadder, tries: number): number | null =>
    tries >= ladder.tries ? null : (ladder.pausesMs[Math.max(0, tries - 1)] ?? ladder.pausesMs.at(-1) ?? ladder.outageFirstMs)

/** The pause after failure number `outages` in a row that passes by itself. */
export const outagePauseMs = (ladder: EventLadder, outages: number): number => Math.min(ladder.outageFirstMs * 2 ** Math.max(0, outages - 1), ladder.outageLongestMs)

/** What failed underneath: a store the inbox could not reach stands in the cause of `BUS_STORE_FAILED`. */
const underneath = (cause: unknown): unknown =>
    cause instanceof BusError && cause.code === BUS_ERROR_CODES.StoreFailed && cause.cause !== undefined ? cause.cause : cause

/** The class of the failure of a consumer; `transient` uses up no try. */
export const failureClassOf = (cause: unknown): FailureClass => classifyFailure(underneath(cause), DomainError)

/** The longest text kept of a failure. */
const MAX_TEXT = 2_000

/** What the record of an event and its alert say of a failure: the code of a coded error, else its name and message. */
export const failureTextOf = (cause: unknown): string => {
    const failure = underneath(cause)
    if (failure instanceof DomainError) return failure.message
    return (failure instanceof Error ? `${failure.name}: ${failure.message}` : "unknown failure").slice(0, MAX_TEXT)
}
