import { Redis } from "ioredis"
import type { JobFrame, JobFrameHub, JobFrameTopic } from "../src/index.ts"
import type { ProofRedis } from "./world.ts"

/** A hub of an app over the pub/sub of Redis, which keeps nothing: what nobody hears is lost. */
export class RedisHub implements JobFrameHub {
    readonly published: JobFrame[] = []
    /** Frames Redis delivered, before a follower can combine them with a database read. */
    readonly received: JobFrame[] = []
    /** What a publish does before Redis has the frame; absent: nothing. */
    before: ((frame: JobFrame) => Promise<void>) | undefined
    readonly #redis: Pick<ProofRedis, "host" | "port">
    readonly #out: Redis
    readonly #ears = new Set<Redis>()

    constructor(redis: Pick<ProofRedis, "host" | "port">) {
        this.#redis = redis
        this.#out = this.#connect()
    }

    /** How many subscriptions are open. */
    get open(): number { return this.#ears.size }

    async publish(topic: JobFrameTopic, frame: JobFrame): Promise<void> {
        await this.before?.(frame)
        await this.#out.publish(topic.name, JSON.stringify(frame))
        this.published.push(frame)
    }

    subscribe(topic: JobFrameTopic): AsyncIterable<JobFrame> {
        return { [Symbol.asyncIterator]: () => this.#listen(topic) }
    }

    stop(): void {
        for (const ear of this.#ears) ear.disconnect()
        this.#out.disconnect()
    }

    #connect(): Redis {
        const client = new Redis({ host: this.#redis.host, port: this.#redis.port, maxRetriesPerRequest: null })
        client.on("error", () => undefined)
        return client
    }

    #listen(topic: JobFrameTopic): AsyncIterator<JobFrame> {
        const ear = this.#connect()
        this.#ears.add(ear)
        const waiting: JobFrame[] = []
        let over = false
        let wake = (): void => undefined
        ear.on("message", (_channel: string, text: string) => {
            const frame: unknown = JSON.parse(text)
            if (topic.accepts(frame)) {
                this.received.push(frame)
                waiting.push(frame)
            }
            wake()
        })
        void ear.subscribe(topic.name).catch(() => undefined)
        return {
            next: async () => {
                for (;;) {
                    const frame = waiting.shift()
                    if (frame !== undefined) return { done: false, value: frame }
                    if (over) return { done: true, value: undefined }
                    await new Promise<void>((resolve) => { wake = resolve })
                }
            },
            return: () => {
                over = true
                this.#ears.delete(ear)
                ear.disconnect()
                wake()
                return Promise.resolve({ done: true, value: undefined })
            },
        }
    }
}
