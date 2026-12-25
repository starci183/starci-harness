/** The events the queue half logs. */
export const QUEUE_LOG_EVENTS = {
    /** A look at the outbox failed; the next one tries again. */
    RelayFailed: "queue.relay.failed",
    /** The broker had lost or given up jobs whose rows are open, and they were handed over again. */
    HandedAgain: "queue.follow.handed-again",
    /** The broker had finished a job whose row was still open: the row is ended and the job does not run again. */
    EndRecovered: "queue.follow.end-recovered",
    /** The end of a job could not be written on its row; the relay finds the row again. */
    EndNotRecorded: "queue.end.not-recorded",
    /** A delivery was handed back for later. */
    Deferred: "queue.delivery.deferred",
    /** A schedule could not be registered; the relay tries again. */
    SchedulerFailed: "queue.scheduler.failed",
    /** The broker had lost a schedule, and it was registered again. */
    SchedulerRestored: "queue.scheduler.restored",
    /** The BullMQ client of a queue reported an error. */
    QueueFailed: "queue.driver.failed",
    /** The BullMQ client of a worker reported an error. */
    WorkerFailed: "queue.worker.failed",
} as const
