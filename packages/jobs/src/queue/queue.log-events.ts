/** The events the queue half logs. */
export const QUEUE_LOG_EVENTS = {
    /** A look at the outbox failed; the next one tries again. */
    RelayFailed: "queue.relay.failed",
    /** The broker did not have the jobs of open rows to do any more, and they were handed over again; one that is over is told so when it is claimed. */
    HandedAgain: "queue.follow.handed-again",
    /** The end of a job could not be written on its row; the relay finds the row again. */
    EndNotRecorded: "queue.end.not-recorded",
    /** A delivery was handed back for later. */
    Deferred: "queue.delivery.deferred",
    /** Jobs of a queue wait and no process works it: its name is wrong, or no process has it in `only`. */
    NoWorker: "queue.follow.no-worker",
    /** The ticks of a schedule that no process registers any more were dropped, and the schedule with them. */
    SchedulerDropped: "queue.scheduler.dropped",
    /** A schedule could not be registered; the relay tries again. */
    SchedulerFailed: "queue.scheduler.failed",
    /** The broker had lost a schedule, and it was registered again. */
    SchedulerRestored: "queue.scheduler.restored",
    /** The BullMQ client of a queue reported an error. */
    QueueFailed: "queue.driver.failed",
    /** The BullMQ client of a worker reported an error. */
    WorkerFailed: "queue.worker.failed",
} as const
