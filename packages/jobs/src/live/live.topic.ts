import type { JobsLogger } from "../host.ts"
import type { JobState } from "../jobs/jobs.contracts.ts"
import type { JobDefinition, JobProgressTopic } from "../jobs/jobs.definition.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import type { JobFrame, JobFrameTopic } from "./live.contracts.ts"

/** What `job_live_of` answers: a frame with the principal it belongs to. */
export interface JobLive extends Omit<JobFrame, "id"> {
    readonly principalId: string
}

/** The longest principal and the longest root; the columns hold no more. */
const PART_MAX = 200

/** The longest name of a topic; an app that keeps its frames in a table has a column of this length. */
export const TOPIC_NAME_MAX = 300

const STATES: ReadonlySet<unknown> = new Set<JobState>(["queued", "running", "retrying", "parked", "done", "closed"])

const isFrame = (value: unknown): value is JobFrame => {
    if (typeof value !== "object" || value === null) return false
    const read = (key: keyof JobFrame): unknown => Reflect.get(value, key)
    return typeof read("jobId") === "string" && typeof read("root") === "string" && Number.isSafeInteger(read("rev")) && STATES.has(read("state")) && read("id") === `${String(read("jobId"))}:${String(read("rev"))}`
}

const nameOf = ({ principalId, root }: JobProgressTopic): string => `jobs:${encodeURIComponent(principalId)}:${encodeURIComponent(root)}`

const isPart = (part: unknown): boolean => typeof part === "string" && part !== "" && part.length <= PART_MAX

/** True when somebody can follow the chain: both parts are there and its topic has a name a hub can carry. */
export const isTopic = (topic: JobProgressTopic): boolean => {
    try {
        return isPart(topic.principalId) && isPart(topic.root) && nameOf(topic).length <= TOPIC_NAME_MAX
    } catch {
        // half a surrogate pair cannot be encoded
        return false
    }
}

/** The topic of a chain. The parts are encoded, so no two chains have one name. */
export const frameTopic = (topic: JobProgressTopic): JobFrameTopic => ({ name: nameOf(topic), accepts: isFrame })

/** The frame of what the database answered. */
export const frameOf = ({ jobId, root, queue, job, state, rev, resumeCount, progress, nextTryAt, waitsFor, parkedSince }: JobLive): JobFrame => ({
    id: `${jobId}:${String(rev)}`,
    jobId,
    root,
    queue,
    job,
    state,
    rev,
    resumeCount,
    progress,
    // the text of a time in jsonb depends on the time zone of the connection
    nextTryAt: nextTryAt === null ? null : new Date(nextTryAt).toISOString(),
    ...(waitsFor === undefined ? {} : { waitsFor }),
    ...(parkedSince === undefined ? {} : { parkedSince: new Date(parkedSince).toISOString() }),
})

/**
 * Who may follow the job of this payload, as its declaration says; null when it says nothing. A declaration that throws or names nobody costs the job its followers and not its life: it is an
 * error in the log.
 */
export const topicOf = <P extends object>({ queue, name, progress }: Pick<JobDefinition<P>, "queue" | "name" | "progress">, payload: P, logger: JobsLogger): JobProgressTopic | null => {
    if (progress === undefined) return null
    try {
        const topic = progress.topic(payload)
        if (isTopic(topic)) return topic
        throw new Error(`a topic needs a principalId and a root of 1 to ${String(PART_MAX)} characters, and a name of ${String(TOPIC_NAME_MAX)} at most`)
    } catch (cause) {
        logger.error(JOBS_LOG_EVENTS.TopicRefused, cause, { queue, job: name })
        return null
    }
}
