import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common"
import type { JobsHost } from "./host.ts"
import { JOBS_LOG_EVENTS } from "./jobs/jobs.log-events.ts"
import type { JobsStore } from "./schema-version.ts"

/** How far the clock of a worker may be from that of its database before it is told of, in milliseconds. */
const CLOCK_SKEW_MS = 30_000

/** The pause between two looks, in milliseconds. */
const LOOK_EVERY_MS = 900_000

/**
 * Compares the clock of a worker with that of its database, at the start and every 15 minutes: a lease is an instant on the clock of the worker that gives it. A clock that is wrong is an error
 * in the log and stops nothing, for a test sets it on purpose. Each worker looks at its own clock; the sweep runs in one of them only.
 */
export class ClockWatch implements OnApplicationBootstrap, OnApplicationShutdown {
    readonly #store: JobsStore
    readonly #host: Pick<JobsHost, "clock" | "logger" | "timer">
    #running = false
    #cancel = (): void => undefined

    constructor(store: JobsStore, host: Pick<JobsHost, "clock" | "logger" | "timer">) {
        this.#store = store
        this.#host = host
    }

    async onApplicationBootstrap(): Promise<void> {
        this.#running = true
        await this.#look()
    }

    onApplicationShutdown(): void {
        this.#running = false
        this.#cancel()
    }

    async #look(): Promise<void> {
        // a database that is away is told of by those who need it; the next look asks again
        await this.#compare().catch(() => undefined)
        if (this.#running) this.#cancel = this.#host.timer.schedule(() => { void this.#look() }, LOOK_EVERY_MS)
    }

    async #compare(): Promise<void> {
        const { clock, logger } = this.#host
        const [row] = await this.#store.manager.query<{ readonly at: Date }[]>("select clock_timestamp() as at")
        const now = clock.now()
        const skewMs = now.getTime() - (row?.at ?? now).getTime()
        if (Math.abs(skewMs) > CLOCK_SKEW_MS) logger.error(JOBS_LOG_EVENTS.ClockSkewed, undefined, { schema: this.#store.schema, skewMs })
    }
}
