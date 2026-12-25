import type { JobsClientOptions, JobsWorkerOptions } from "@starci/jobs"

/** What the glue fills by itself: the app's logger, clock and correlation, how long finished jobs stay, and the scope. */
type Filled = "host" | "retention" | "isGlobal"

/** A process that relays and runs jobs, or with `mode: "client"` one that only writes, reads, prunes and resumes them and touches no Redis. */
export type JobsOptions = Omit<JobsWorkerOptions, Filled> | Omit<JobsClientOptions, Filled>
