import type { JobsQueryRunner } from "../src/database.ts"
import type { JobFrame, JobFrameHub, JobFrameTopic } from "../src/live/live.contracts.ts"
import type { JobFrames, LiveRow } from "../src/live/live.frames.ts"
import type { JobLive } from "../src/live/live.topic.ts"
import type { RecordingHost } from "./queue-doubles.ts"

/** Where a job stands, as the database answers it; a spec names what matters to it. */
export const liveOf = (more: Partial<JobLive> = {}): JobLive => ({
    jobId: "job-1",
    principalId: "anna",
    root: "order-1",
    queue: "mail",
    job: "send",
    state: "running",
    rev: 1,
    resumeCount: 0,
    progress: null,
    nextTryAt: null,
    ...more,
})

/** Records what each write hands on, and with which manager. */
export class RecordingFrames implements JobFrames {
    readonly taken: { readonly manager: JobsQueryRunner; readonly live: readonly unknown[] }[] = []

    changed(manager: JobsQueryRunner, rows: readonly LiveRow[]): void {
        this.taken.push({ manager, live: rows.map(({ live }) => live) })
    }
}

/** A hub in memory whose publish and subscriptions a spec can break. */
export class MemoryHub implements JobFrameHub {
    readonly published: { readonly topic: string; readonly frame: JobFrame }[] = []
    /** What a publish does before it is taken; absent: nothing. */
    before: ((frame: JobFrame) => Promise<void>) | undefined
    /** The names of the topics somebody listens to, once for each subscription. */
    readonly open: string[] = []
    readonly #ears = new Set<{ readonly name: string; put(frame: JobFrame): void; end(cause?: Error): void }>()

    async publish(topic: JobFrameTopic, frame: JobFrame): Promise<void> {
        await this.before?.(frame)
        this.published.push({ topic: topic.name, frame })
        for (const ear of this.#ears) if (ear.name === topic.name) ear.put(frame)
    }

    /** Every subscription ends, or fails with the cause. */
    drop(cause?: Error): void {
        for (const ear of [...this.#ears]) ear.end(cause)
    }

    subscribe(topic: JobFrameTopic): AsyncIterable<JobFrame> {
        return { [Symbol.asyncIterator]: () => this.#listen(topic.name) }
    }

    #listen(name: string): AsyncIterator<JobFrame> {
        const waiting: JobFrame[] = []
        const state: { over: boolean; cause?: Error | undefined; wake?: (() => void) | undefined } = { over: false }
        const wake = (): void => {
            state.wake?.()
            state.wake = undefined
        }
        const ear = {
            name,
            put: (frame: JobFrame): void => {
                waiting.push(frame)
                wake()
            },
            end: (cause?: Error): void => {
                this.#ears.delete(ear)
                const at = this.open.indexOf(name)
                if (at >= 0 && !state.over) this.open.splice(at, 1)
                state.over = true
                state.cause = cause
                wake()
            },
        }
        this.#ears.add(ear)
        this.open.push(name)
        const next = async (): Promise<IteratorResult<JobFrame>> => {
            for (;;) {
                const frame = waiting.shift()
                if (frame !== undefined) return { done: false, value: frame }
                if (state.cause !== undefined) throw state.cause
                if (state.over) return { done: true, value: undefined }
                await new Promise<void>((resolve) => { state.wake = resolve })
            }
        }
        return {
            next,
            return: () => {
                ear.end()
                return Promise.resolve({ done: true, value: undefined })
            },
        }
    }
}

/** Lets everything that waits for nothing but a promise run. */
export const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve) })
}

/** Lets the open waits of this length pass, and answers how many there were. */
export const elapse = async (host: RecordingHost, delayMs: number): Promise<number> => {
    const due = host.waits.filter((wait) => wait.delayMs === delayMs && !wait.cancelled)
    for (const wait of due) {
        wait.cancelled = true
        wait.callback()
    }
    await settled()
    return due.length
}
