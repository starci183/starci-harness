/** Log events of the queues. */
export enum QueueLogEvent {
    /** A scheduler could not be registered at boot. */
    SchedulerFailed = "queue.scheduler.failed",
    /** The broker no longer held jobs whose rows are open, and the relay handed them over again. */
    HandedAgain = "queue.follow.handed-again",
    /** The broker had finished a job whose row was still open: the row is ended, and the job does not run again. */
    EndRecovered = "queue.follow.end-recovered",
    /** The end of a job could not be written on its outbox row; the relay asks for the row again. */
    EndNotRecorded = "queue.end.not-recorded",
    /** The broker no longer held a scheduler of this process, and it was registered again. */
    SchedulerRestored = "queue.scheduler.restored",
    /** The producer's BullMQ driver reported an infrastructure error. */
    QueueFailed = "queue.driver.failed",
    /** A worker's BullMQ driver reported an infrastructure error. */
    WorkerFailed = "queue.worker.failed",
}
