/** How often BullMQ brings a delivery again whose handler threw. It ends no job: what it gives up, the relay finds by the open row and hands over again. */
export const ATTEMPTS = 5

/** The pause after the first throw, in milliseconds; BullMQ doubles it with every further one. */
export const BACKOFF_MS = 1000

/**
 * How often BullMQ brings a job again whose worker stopped in the middle: always. It counts these stops over the whole life of a job, and past its limit it ends the job in Redis alone: the
 * row would stay `running` for good and nobody would be told.
 */
export const MAX_STALLED: number = Number.MAX_SAFE_INTEGER

/** How long a row that was handed over stays open before the relay asks the broker for its job again: longer than most jobs run, short enough for whoever waits on a lost one. */
export const FOLLOW_AFTER_MS = 120_000

/** The pause between two looks at the open rows and the schedules; a look that found a whole batch is followed by the next at once. */
export const FOLLOW_EVERY_MS = 10_000

/** How long the relay waits for Redis to write its jobs to the append-only file; `appendfsync everysec` writes within a second. */
export const PERSIST_TIMEOUT_MS = 5000

/** How long a process that stops lets its running jobs settle, while the database is still there. */
export const DRAIN_MS = 5000

/** True for a request id that is safe in a header and a log line. */
export const isCorrelationId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
