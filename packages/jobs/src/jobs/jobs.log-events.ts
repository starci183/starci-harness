/** The events the jobs half logs. */
export const JOBS_LOG_EVENTS = {
    /** A write of a worker that lost its claim was refused: a newer worker owns the job, and this one stopped. */
    FencedOut: "jobs.fenced-out",
    /** A start failed and the job waits for its next one. */
    DeliveryFailed: "jobs.delivery.failed",
    /** A claim or a park could not be written, for the reason in the cause: the delivery waits and spends no try. */
    DeliveryWaits: "jobs.delivery.waits",
    /** A failure could not be written on its row; the claim runs out and the job is claimed again. */
    FailureNotRecorded: "jobs.delivery.failure-not-recorded",
    /** A job was set aside for a person or a new build, with its one alert. */
    Parked: "jobs.parked",
    /** The alert of a parked job could not be raised; its delivery comes again and raises it. */
    AlertFailed: "jobs.parked.alert-failed",
    /** Parked jobs were handed back. */
    Resumed: "jobs.resumed",
    /** A resumed job could not be given to the broker. */
    ResumeFailed: "jobs.resume.failed",
    /** The claim of a running job could not be renewed. */
    HeartbeatFailed: "jobs.heartbeat.failed",
    /** What the app measures with failed; the job went on. */
    MetricsFailed: "jobs.metrics.failed",
    /** Finished jobs past their time were deleted. */
    Pruned: "jobs.pruned",
    /** The database lacks what the package needs, and the process does not start. */
    SchemaRefused: "jobs.schema.refused",
} as const
