import type { RetryLadder } from "./steps.ts"

const SECOND_MS = 1_000
const MINUTE_MS = 60 * SECOND_MS

/** Tried once: a check whose answer does not change by waiting, or work that must not be done twice by itself. */
export const ONE_TRY: RetryLadder = { waitsMs: [] }

/** Work inside the machine that may meet a service still starting: four tries within about a minute. */
export const LOCAL_LADDER: RetryLadder = { waitsMs: [3 * SECOND_MS, 15 * SECOND_MS, 45 * SECOND_MS] }

/** Work that needs the network (a download, an image, a certificate): six tries within about eight minutes, then a person is told. */
export const NETWORK_LADDER: RetryLadder = {
    waitsMs: [5 * SECOND_MS, 15 * SECOND_MS, 45 * SECOND_MS, 2 * MINUTE_MS, 5 * MINUTE_MS],
}

/** The most tries a ladder allows. */
export const triesOf = (ladder: RetryLadder): number => ladder.waitsMs.length + 1

/** The wait before the try after `attempt` (from 1), or null when that was the last one. */
export const waitAfter = (ladder: RetryLadder, attempt: number): number | null => ladder.waitsMs[attempt - 1] ?? null
