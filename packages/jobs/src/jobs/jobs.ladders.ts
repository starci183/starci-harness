/** The class of a job by who waits on it: `background` (nobody) or `waited` (a person). It picks the retries; no job declares pauses of its own. */
export type JobLadderName = "background" | "waited"

/** How a failure that passes is tried again. */
export interface JobLadder {
    /** The starts a job gets, the first included; it is set aside after them. */
    readonly starts: number
    /** The pause after the first failed start, the second, and so on, in seconds. */
    readonly pausesSeconds: readonly number[]
}

/** The two ladders. */
export const JOB_LADDERS: Readonly<Record<JobLadderName, JobLadder>> = {
    background: { starts: 4, pausesSeconds: [5, 10, 20] },
    waited: { starts: 5, pausesSeconds: [60, 120, 240, 480] },
}

/** The pause before the next start, in seconds, or null when the job had its last one. The count is that of the row, so a worker that died also spent a start. */
export const pauseAfter = (ladder: JobLadder, start: number): number | null =>
    start >= ladder.starts ? null : (ladder.pausesSeconds[Math.max(0, start - 1)] ?? ladder.pausesSeconds.at(-1) ?? 1)
