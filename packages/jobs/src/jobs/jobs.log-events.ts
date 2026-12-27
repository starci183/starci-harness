/** The events the jobs half logs. */
export const JOBS_LOG_EVENTS = {
    /** A worker is through with a job that is no longer its own: a newer worker owns it, or the process stops and has let go of it. */
    FencedOut: "jobs.fenced-out",
    /** A delivery names a job this database has no row of, and was dropped: the row was lost with the last commits of the database, or two apps share a Redis, a prefix and the names of their database. */
    DeliveryUnknown: "jobs.delivery.unknown",
    /** A start failed and the job waits for its next one. */
    DeliveryFailed: "jobs.delivery.failed",
    /** A claimed job found no place before it did anything: it waits, and its try is given back. */
    PutBack: "jobs.delivery.put-back",
    /** A claim or a park could not be written, for the reason in the cause: the delivery waits and spends no try. */
    DeliveryWaits: "jobs.delivery.waits",
    /** A failure could not be written on its row; the claim runs out and the job is claimed again. */
    FailureNotRecorded: "jobs.delivery.failure-not-recorded",
    /** The start of a job this process let go of could not be given back: it stays counted. */
    LetGoNotRecorded: "jobs.let-go.not-recorded",
    /** A job was set aside: for the sweep, a person or a new build. */
    Parked: "jobs.parked",
    /** The sweep has tried a job again, it was set aside once more, and the machine tries it no more: a person or a new build has to. */
    GivenUp: "jobs.given-up",
    /** An alert could not be raised: of a parked job its delivery comes again and raises it, of a job that runs very long the worker tries again. */
    AlertFailed: "jobs.parked.alert-failed",
    /** The answer of an act came after a person had said what became of it. The word stands, the answer is not kept, and the worker stops. */
    ActAnsweredLate: "jobs.act.answered-late",
    /** Parked jobs were handed back. */
    Resumed: "jobs.resumed",
    /** A resumed job could not be given to the broker. */
    ResumeFailed: "jobs.resume.failed",
    /** The claim of a running job could not be renewed. */
    HeartbeatFailed: "jobs.heartbeat.failed",
    /** A job has run for twenty of its leases and goes on: it may be long, or its work may never end, and then it holds its place for ever. The first time of a job is an alert as well. */
    StillRunning: "jobs.still-running",
    /** What the app measures with failed; the job went on. */
    MetricsFailed: "jobs.metrics.failed",
    /** Finished jobs past their time were deleted. */
    Pruned: "jobs.pruned",
    /** The clock of this process and that of the database are far apart: the leases it gives end too early or too late for the other workers. */
    ClockSkewed: "jobs.clock.skewed",
    /** The database lacks what the package needs, and the process does not start. */
    SchemaRefused: "jobs.schema.refused",
    /** The declaration of a job did not say who may follow it, for the reason in the cause: the job runs and nobody can follow it. */
    TopicRefused: "jobs.topic.refused",
    /** The hub of the app does not take what changed. The jobs go on and who follows them reads it, up to 15 seconds later; one line until it is back. */
    HubAway: "jobs.hub.away",
    /** The hub takes it again. */
    HubBack: "jobs.hub.back",
    /** Somebody asked to follow jobs, and the app has not named who says whether they may: everybody is refused. */
    FollowAccessMissing: "jobs.follow.access-missing",
    /** The app could not say whether somebody may follow, which is a no. */
    FollowAccessFailed: "jobs.follow.access-failed",
    /** A subscription at the hub failed; the stream goes on with what it reads and subscribes again at its next read. */
    FollowHubLost: "jobs.follow.hub-lost",
    /** A stream could not read where its jobs stand; it tries again at its next read. */
    FollowReadFailed: "jobs.follow.read-failed",
} as const
