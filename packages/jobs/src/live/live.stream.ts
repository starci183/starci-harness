import type { JobsHost } from "../host.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import type { JobFollowMessage, JobFrame, JobFrameHub, JobFrameTopic } from "./live.contracts.ts"
import type { FollowedJobs } from "./live.reader.ts"

/** The pauses before the second and the third read: no hub says when a subscription is in force, and what it missed until then is read. */
const SETTLING_MS: readonly number[] = [1000, 4000]

/** The longest time between two reads. A lost frame is made good, and access that has ended ends the stream, by then. */
export const FOLLOW_READ_EVERY_MS = 15_000

/** The most frames that wait while a read is on its way; beyond it they are dropped and read again. */
export const BUFFER_MAX = 1000

/** What a stream needs of the service around it. */
export interface JobStreamInput {
    readonly topics: readonly JobFrameTopic[]
    readonly hub: JobFrameHub | undefined
    readonly host: Pick<JobsHost, "logger" | "timer">
    /** Reads where all followed jobs stand. */
    readonly read: () => Promise<FollowedJobs>
    /** The word of the app, asked again. */
    readonly allowed: () => Promise<boolean>
    /** Where the messages go. */
    readonly out: { next(message: JobFollowMessage): void; error(cause: unknown): void; complete(): void }
}

const isOver = ({ state }: JobFrame): boolean => state === "done" || state === "closed"

const isSame = (one: JobFrame, other: JobFrame): boolean =>
    one.id === other.id && one.state === other.state && one.resumeCount === other.resumeCount && one.nextTryAt === other.nextTryAt &&
    one.progress?.done === other.progress?.done && one.progress?.total === other.progress?.total && one.progress?.labelKey === other.progress?.labelKey

/**
 * One open stream. It subscribes first and reads then, so a change is in the frames, in the read or in both; the number of the frame tells which is newer. Every later read sends what differs from
 * what the client has, so that nothing it shows stays wrong because a frame was lost.
 */
export class JobStream {
    readonly #input: JobStreamInput
    /** What the client has, by job. */
    readonly #known = new Map<string, JobFrame>()
    readonly #iterators = new Map<JobFrameTopic, AsyncIterator<JobFrame>>()
    #buffer: JobFrame[] | undefined = []
    #overflowed = false
    #reads = 0
    #sent = 0
    #closed = false
    #cancel: (() => void) | undefined

    constructor(input: JobStreamInput) {
        this.#input = input
    }

    /** Subscribes, reads and sends the snapshot, and goes on until it is closed. */
    open(): void {
        this.#subscribe()
        void this.#open()
    }

    /** Ends the subscriptions and the reads; nothing is sent after it. */
    close(): void {
        if (this.#closed) return
        this.#closed = true
        this.#cancel?.()
        const iterators = [...this.#iterators.values()]
        this.#iterators.clear()
        for (const iterator of iterators) void this.#leave(iterator)
    }

    /** Ends the stream for the client too. */
    end(): void {
        if (this.#closed) return
        this.close()
        this.#input.out.complete()
    }

    async #open(): Promise<void> {
        try {
            const { jobs, cut } = await this.#input.read()
            if (this.#closed) return
            for (const job of jobs) this.#known.set(job.jobId, job)
            this.#send({ type: "snapshot", data: { jobs, cut } })
            this.#drain()
            this.#schedule()
        } catch (cause) {
            if (this.#closed) return
            this.close()
            this.#input.out.error(cause)
        }
    }

    #send(message: JobFollowMessage): void {
        if (this.#closed) return
        this.#sent += 1
        this.#input.out.next(message)
    }

    #subscribe(): void {
        const { hub, topics } = this.#input
        if (hub === undefined) return
        for (const topic of topics) if (!this.#iterators.has(topic)) void this.#listen(hub, topic)
    }

    /** Takes the frames of one topic. A hub that ends or fails ends no stream: the reads go on, and the next one subscribes again. */
    async #listen(hub: JobFrameHub, topic: JobFrameTopic): Promise<void> {
        const { logger } = this.#input.host
        let iterator: AsyncIterator<JobFrame> | undefined
        try {
            iterator = hub.subscribe(topic)[Symbol.asyncIterator]()
            this.#iterators.set(topic, iterator)
            for (let step = await iterator.next(); step.done !== true && !this.#closed; step = await iterator.next()) {
                if (topic.accepts(step.value)) this.#take(step.value)
            }
        } catch (cause) {
            if (!this.#closed) logger.warn(JOBS_LOG_EVENTS.FollowHubLost, { topic: topic.name, error: cause instanceof Error ? cause.message : String(cause) })
        } finally {
            if (iterator !== undefined && this.#iterators.get(topic) === iterator) this.#iterators.delete(topic)
        }
    }

    async #leave(iterator: AsyncIterator<JobFrame>): Promise<void> {
        try {
            await iterator.return?.()
        } catch {
            // a hub that cannot even be left has nothing more to give
        }
    }

    #take(frame: JobFrame): void {
        if (this.#closed) return
        if (this.#buffer === undefined) {
            this.#deliver(frame)
            return
        }
        if (this.#buffer.length < BUFFER_MAX) {
            this.#buffer.push(frame)
            return
        }
        this.#buffer = []
        this.#overflowed = true
    }

    #deliver(frame: JobFrame): void {
        const known = this.#known.get(frame.jobId)
        if (known !== undefined && known.rev >= frame.rev) return
        this.#known.set(frame.jobId, frame)
        this.#send({ type: "job", data: frame })
    }

    /** Sends the frames that came while a read was on its way, where they say more than it. */
    #drain(): void {
        const waited = this.#buffer ?? []
        this.#buffer = undefined
        for (const frame of waited) this.#deliver(frame)
    }

    #schedule(): void {
        if (this.#closed) return
        const again = this.#overflowed
        this.#overflowed = false
        const pause = again ? 0 : (SETTLING_MS[this.#reads] ?? FOLLOW_READ_EVERY_MS)
        if (!again) this.#reads += 1
        this.#cancel = this.#input.host.timer.schedule(() => { void this.#again() }, pause)
    }

    /** Asks for access and reads again. */
    async #again(): Promise<void> {
        if (!(await this.#input.allowed())) {
            this.end()
            return
        }
        if (this.#closed) return
        this.#subscribe()
        const sent = this.#sent
        this.#buffer = []
        try {
            this.#compare(await this.#input.read())
        } catch (cause) {
            this.#input.host.logger.error(JOBS_LOG_EVENTS.FollowReadFailed, cause)
        }
        this.#drain()
        if (this.#sent === sent) this.#send({ type: "beat", data: {} })
        this.#schedule()
    }

    #compare({ jobs, cut }: FollowedJobs): void {
        if (this.#closed) return
        const there = new Set<string>()
        for (const job of jobs) {
            there.add(job.jobId)
            const known = this.#known.get(job.jobId)
            if (known !== undefined && isSame(known, job)) continue
            this.#known.set(job.jobId, job)
            this.#send({ type: "job", data: job })
        }
        // a read that was cut says nothing of the jobs it left out
        if (cut) return
        for (const [jobId, job] of this.#known) {
            if (there.has(jobId)) continue
            this.#known.delete(jobId)
            if (!isOver(job)) this.#send({ type: "job", data: { ...job, id: `${jobId}:${String(job.rev + 1)}`, rev: job.rev + 1, state: "closed", nextTryAt: null } })
        }
    }
}
