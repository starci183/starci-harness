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

/**
 * How many jobs of one queue a workspace has at the broker before its further ones wait in the outbox. The workers refuse those over the limit of the workspace, and each comes back a few
 * seconds later: of ten thousand the refusals alone would fill the workers, and every other workspace would stand behind them.
 */
export const WORKSPACE_ROOM = 200

/** The pause between two looks at the open rows and the schedules; a look that found a whole batch is followed by the next at once. */
export const FOLLOW_EVERY_MS = 10_000

/** How long the relay waits for Redis to write its jobs to the append-only file; `appendfsync everysec` writes within a second. */
export const PERSIST_TIMEOUT_MS = 5000

/** About how many entries BullMQ keeps of the list of events it writes for each queue. Nobody reads it here, and its own limit of 10,000 is a megabyte for each queue. */
export const EVENTS_KEPT = 100

/** How long the key lives that the relay writes before it waits for the file, in seconds. */
export const WRITTEN_KEY_SECONDS = 60

/** How long one question to Redis may take before the process goes on without its answer: longer than `PERSIST_TIMEOUT_MS`, short enough for a start and a stop while Redis is away. */
export const BROKER_TIMEOUT_MS = 8000

/**
 * How long a process has known a tick of a schedule it does not have when that schedule counts as dropped: a new schedule's ticks may reach a process of the build before it, and a rollout is over by
 * then. It is no matter how long the tick was due: after a night in which nothing ran, each is overdue in the first minute of the rollout.
 */
export const FOREIGN_TICK_MS = 900_000

/** How long a tick waits that this process has no schedule for, in milliseconds. */
export const FOREIGN_TICK_WAIT_MS = 15_000

/** The queue of the sweep of parked jobs. Every process that works jobs works it, whatever `only` and `skip` say: without it no parked job would be handed back. */
export const PARKED_JOBS_SWEEP_QUEUE = "platform.jobs.sweep"

/** The name the jobs of every queue that no process works are counted under: a queue whose job was removed, or one that every process skips. No queue of an app has it. */
export const UNWORKED_QUEUES = "platform.jobs.unworked"

/** How long the read of the state waits for the broker to say who works a queue, in milliseconds: whoever reads it, such as a scrape, waits for the numbers of the database too. */
export const WORKED_WITHIN_MS = 1000

/** How long a process that stops lets its running jobs settle, while the database is still there. */
export const DRAIN_MS = 5000

/** True for a name BullMQ takes for a queue: it builds its keys with `:`. */
export const isQueueName = (value: string): boolean => /^[^:]{1,200}$/u.test(value)

/** True for a request id that is safe in a header and a log line. */
export const isCorrelationId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
