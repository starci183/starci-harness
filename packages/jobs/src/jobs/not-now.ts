import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"

/** The shortest and the longest wait of a job that found no place, in milliseconds: a wait of nothing would spin, and one without end would be seen by nobody. */
const NOT_NOW_MIN_MS = 1000
const NOT_NOW_MAX_MS = 3_600_000

/** The longest reason kept on the row. */
const MAX_REASON = 200

/** What a job says that found no place. */
export interface JobNotNowInit {
    /** How long it waits before it asks again, in milliseconds; less than a second counts as one, more than an hour as one. */
    readonly afterMs: number
    /** What is full, in a few words for the log and for who reads how the job stands: never a payload, a name of a person or a secret. */
    readonly reason: string
}

/**
 * What the work of a job throws when what it needs is full and it has done nothing yet: the job waits, and the start costs it no try. The steps it recorded stay, and it keeps its place among the jobs of its serial key.
 * A start that has begun an outside act cannot be put back, for the act would be made twice: it is a failure that passes then, and counts. An act that was refused for want of room says so with
 * `throw notMade(new JobNotNow({ afterMs, reason }))`: its intent is taken back, and nothing was begun.
 */
export class JobNotNow extends JobsError {
    /** Read by the judge of a failure wherever the runner cannot put the job back: the room comes back by itself. */
    readonly failureClass = "transient"
    /** How long the job waits, in milliseconds. */
    readonly afterMs: number
    /** What is full. */
    readonly reason: string

    constructor({ afterMs, reason }: JobNotNowInit) {
        const said = reason.trim().slice(0, MAX_REASON)
        super({ code: JOBS_ERROR_CODES.NotNow, params: { reason: said } })
        this.reason = said
        this.afterMs = Number.isNaN(afterMs) ? NOT_NOW_MIN_MS : Math.round(Math.min(NOT_NOW_MAX_MS, Math.max(NOT_NOW_MIN_MS, afterMs)))
    }
}

/** What a start fails with that asked to wait after it had begun the outside act `key`. */
export class NotNowRefusedError extends JobsError {
    readonly failureClass = "transient"
    /** The sentence on the row and in the alert. */
    readonly failureDetail: string

    constructor(asked: JobNotNow, key: string) {
        super({ code: JOBS_ERROR_CODES.NotNowRefused, params: { reason: asked.reason, key }, cause: asked })
        this.failureDetail = `the work asked to wait (${asked.reason}) after this start had begun the outside act ${key}, so the start counts`
    }
}
