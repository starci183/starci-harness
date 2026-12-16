/** How many deliveries BullMQ gives a job before it keeps it as failed. */
export const ATTEMPTS = 5

/** The pause after the first failed delivery; BullMQ doubles it with every further failure. */
export const BACKOFF_MS = 1000

/** The name the jobs of every queue carry inside their queue. */
export const jobNameOf = (queue: string): string => queue
