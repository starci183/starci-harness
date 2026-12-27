import type { JobProgressState, JobState, JobWaitsFor } from "../jobs/jobs.contracts.ts"

/** Where one job stands, as those who follow it see it: ids, keys, numbers and times, never a payload or the text of an error. */
export interface JobFrame {
    /** `<jobId>:<rev>`, another one for each change. */
    readonly id: string
    /** The id of the job, the same from the write to the end. */
    readonly jobId: string
    /** The first job of its chain. */
    readonly root: string
    /** The queue. */
    readonly queue: string
    /** The job inside the queue. */
    readonly job: string
    /** Where it stands. */
    readonly state: JobState
    /** Higher after every change: of two frames of a job the one with the higher number is the newer. */
    readonly rev: number
    /** How many times it was handed back. */
    readonly resumeCount: number
    /** How far it is, or null. */
    readonly progress: JobProgressState | null
    /** The earliest time a waiting job starts, ISO 8601, or null; it may have passed. */
    readonly nextTryAt: string | null
    /** On a `parked` job that nobody but a person starts again: `person`, or `outcome` when the person has to say first what became of an act. The button of a page stands on it. */
    readonly waitsFor?: JobWaitsFor
    /** Since when it stands, ISO 8601: the first time it was set aside, also while the sweep tries it again. Absent once it is done or a person has handed it back. */
    readonly parkedSince?: string
}

/** Where the frames of one chain go. */
export interface JobFrameTopic {
    /** `jobs:<principal>:<root>`, both percent-encoded. */
    readonly name: string
    /** True for a frame of this package; a hub that carries text checks with it what it read. */
    accepts(value: unknown): value is JobFrame
}

/** What carries the frames from the process that changed a job to the one a client is connected to. The app gives it; one that has a hub for its own live pages gives that one. */
export interface JobFrameHub {
    /** Hands one frame on, after the commit of what it says. */
    publish(topic: JobFrameTopic, frame: JobFrame): Promise<void>
    /**
     * The frames of the topic from now on, until the iterator is returned. `return` has to end the subscription while a `next` is still waiting, for that is how a client leaves. An `async function*`
     * does not: its `return` waits for the `next` before it, and the subscription stays until the next frame. Write the iterator by hand, or on a queue that can be closed.
     */
    subscribe(topic: JobFrameTopic): AsyncIterable<JobFrame>
}

/** Who wants to follow which chains. */
export interface JobFollowRequest {
    /** Whoever asks, as the server authenticated them; the package only hands it to `JobFollowAccess`. */
    readonly caller: object
    /** The principal the jobs belong to: what the `topic` of their declarations answers, such as the id of the workspace. */
    readonly principalId: string
    /** The first jobs of the chains, 20 at most. */
    readonly roots: readonly string[]
}

/** The word of the app on who may follow what. */
export interface JobFollowAccess {
    /** True when `caller` may see the jobs of these chains of the principal. It is asked before anything is read and again while the stream is open; a throw and a silence of 5 seconds are a no. */
    mayFollow(request: JobFollowRequest): Promise<boolean>
}

/** What a follower gets: first where all jobs stand, then each job that changed, and a beat when nothing did for a while. */
export type JobFollowMessage =
    | { readonly type: "snapshot"; readonly data: { readonly jobs: readonly JobFrame[]; readonly cut: boolean } }
    | { readonly type: "job"; readonly data: JobFrame }
    | { readonly type: "beat"; readonly data: Readonly<Record<string, never>> }
