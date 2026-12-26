import { AsyncResource } from "node:async_hooks"
import type { JobsHost } from "../host.ts"
import type { JobState } from "../jobs/jobs.contracts.ts"
import type { JobProgressTopic } from "../jobs/jobs.definition.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import type { JobFrame, JobFrameHub } from "./live.contracts.ts"
import { frameTopic } from "./live.topic.ts"

/** A frame and the chain it goes to. */
export interface AddressedFrame {
    readonly topic: JobProgressTopic
    readonly frame: JobFrame
}

/** The most jobs that wait with a state that is not their last. */
export const WAITING_MAX = 1000

/** The most jobs that wait with their last state. Beyond it the process would run out of memory before the hub is back, and the read of the follower says it. */
export const WAITING_ENDED_MAX = 20_000

/** How long one publish may take before the next is tried. */
const PUBLISH_WITHIN_MS = 2000

/** How long the line waits for a publish that hangs, and after one that failed. */
const HUNG_WAIT_MS = 30_000
const FAILED_WAIT_MS = 1000

/** The most publishes that hang at once: each may hold a connection of the app. */
const HUNG_MAX = 2

/** How long the line may take to empty when the process stops. */
const FLUSH_MS = 1000

/** The states in which a job stays until somebody does something. */
const ENDED: ReadonlySet<JobState> = new Set(["done", "parked", "closed"])

const isEnded = ({ frame }: AddressedFrame): boolean => ENDED.has(frame.state)

/**
 * The one line of a process to the hub. Whoever puts a frame in never waits and never fails. It holds the newest state of each job only, so a hub that is slower than the jobs gets fewer frames and
 * not later ones. The last state of a job that has ended goes first, is not given up for that of another job and is tried until the hub has taken it. Between two tries of one the hub has refused, the
 * others go out: the refusal may be about that frame alone.
 */
export class JobFramePublisher {
    readonly #hub: JobFrameHub
    readonly #host: Pick<JobsHost, "logger" | "timer">
    /** By job: the states that are the last of theirs, those of them the hub has refused, and the others. A job is in one of them. */
    readonly #ended = new Map<string, AddressedFrame>()
    readonly #refused = new Map<string, AddressedFrame>()
    readonly #passing = new Map<string, AddressedFrame>()
    /** The line runs in the context it was made in and not in that of the job that woke it: a hub must not take the transaction of that job for its own. */
    readonly #context = new AsyncResource("JobFramePublisher")
    /** How many passing states go out before a refused one is tried again. */
    #turns = 0
    #hung = 0
    #away = false
    #running: Promise<void> | undefined
    #wake: (() => void) | undefined
    #stopped = false

    constructor(hub: JobFrameHub, host: Pick<JobsHost, "logger" | "timer">) {
        this.#hub = hub
        this.#host = host
    }

    /** Puts a frame in the line, in the place of an older one of its job. */
    offer(frames: readonly AddressedFrame[]): void {
        if (this.#stopped) return
        for (const next of frames) this.#put(next)
        this.#start()
    }

    /** Lets the line empty for a moment, and then sends nothing more. */
    async stop(): Promise<void> {
        if (this.#running !== undefined) await this.#within(this.#running, FLUSH_MS)
        this.#stopped = true
        this.#ended.clear()
        this.#refused.clear()
        this.#passing.clear()
        this.#wake?.()
    }

    #put(next: AddressedFrame): void {
        if (isEnded(next)) this.#into(this.#ended, next, WAITING_ENDED_MAX)
        else this.#into(this.#passing, next, WAITING_MAX)
    }

    #into(mine: Map<string, AddressedFrame>, next: AddressedFrame, most: number): void {
        const { jobId, rev } = next.frame
        const lines = [this.#ended, this.#refused, this.#passing]
        if (lines.some((line) => (line.get(jobId)?.frame.rev ?? -1) >= rev)) return
        for (const line of lines) if (line !== mine) line.delete(jobId)
        // a job keeps its place: one that changes all the time would never have its turn
        mine.set(jobId, next)
        const [oldest] = mine.keys()
        if (mine.size > most && oldest !== undefined) mine.delete(oldest)
    }

    #start(): void {
        this.#running ??= this.#context.runInAsyncScope(() => this.#run()).finally(() => {
            this.#running = undefined
            // a frame may have come between the last look and this
            if (this.#ended.size + this.#refused.size + this.#passing.size > 0 && !this.#stopped) this.#start()
        })
    }

    async #run(): Promise<void> {
        await Promise.resolve()
        for (let next = this.#first(); next !== undefined; next = this.#first()) {
            const taken = next
            if (await this.#publish(taken)) continue
            const ended = isEnded(taken)
            if (ended && !this.#stopped) this.#into(this.#refused, taken, WAITING_ENDED_MAX)
            await (this.#hung > 0 ? this.#hungRest() : this.#rest(FAILED_WAIT_MS))
            // those that wait now and no later ones, or a busy process would never try the refused one again; none when the hub takes no other either
            this.#turns = ended ? this.#passing.size : 0
        }
    }

    #first(): AddressedFrame | undefined {
        const line = this.#next()
        const [entry] = line
        if (entry === undefined || this.#stopped) return undefined
        if (line === this.#passing && this.#turns > 0) this.#turns -= 1
        line.delete(entry[0])
        return entry[1]
    }

    /** The line whose turn it is. */
    #next(): Map<string, AddressedFrame> {
        if (this.#ended.size > 0) return this.#ended
        return this.#refused.size === 0 || (this.#turns > 0 && this.#passing.size > 0) ? this.#passing : this.#refused
    }

    /** False when the hub did not take the frame in time. */
    async #publish({ topic, frame }: AddressedFrame): Promise<boolean> {
        const failure: { cause?: unknown } = {}
        const attempt = this.#attempt(topic, frame).then(() => true, (cause: unknown) => {
            failure.cause = cause
            return false
        })
        const ended = await this.#within(attempt, PUBLISH_WITHIN_MS)
        if (ended === undefined) {
            this.#hung += 1
            void attempt.finally(() => {
                this.#hung -= 1
                this.#wake?.()
            })
        }
        const taken = ended === true
        if (!taken && !this.#away) this.#host.logger.error(JOBS_LOG_EVENTS.HubAway, failure.cause ?? new Error(`no answer in ${String(PUBLISH_WITHIN_MS)} ms`), { topic: frameTopic(topic).name })
        // while one is still refused the hub is not well, whatever else it takes: a line for each try would fill the log
        const isBack = taken && this.#refused.size === 0
        if (isBack && this.#away) this.#host.logger.info(JOBS_LOG_EVENTS.HubBack)
        this.#away = !taken || (this.#away && !isBack)
        return taken
    }

    async #attempt(topic: JobProgressTopic, frame: JobFrame): Promise<void> {
        await this.#hub.publish(frameTopic(topic), frame)
    }

    /** Waits until no publish hangs, for a while at most; with the most there may be, until one has ended. */
    async #hungRest(): Promise<void> {
        const waited = { long: false }
        const cancel = this.#host.timer.schedule(() => {
            waited.long = true
            this.#wake?.()
        }, HUNG_WAIT_MS)
        while (!this.#stopped && this.#hung > 0 && (!waited.long || this.#hung >= HUNG_MAX)) await new Promise<void>((resolve) => { this.#wake = resolve })
        cancel()
        this.#wake = undefined
    }

    async #rest(ms: number): Promise<void> {
        await new Promise<void>((resolve) => {
            const cancel = this.#host.timer.schedule(resolve, ms)
            this.#wake = () => {
                cancel()
                resolve()
            }
        })
        this.#wake = undefined
    }

    /** What `work` answers, or undefined when it takes longer. */
    #within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
        return new Promise((resolve) => {
            const cancel = this.#host.timer.schedule(() => { resolve(undefined) }, ms)
            void work.then((answer) => {
                cancel()
                resolve(answer)
            })
        })
    }
}
