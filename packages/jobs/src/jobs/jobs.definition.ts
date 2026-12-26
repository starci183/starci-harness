import type { JobEffectDeclaration } from "../effects/effects.port.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { noteDeclaration } from "../live/live.declarations.ts"
import type { JobLadderName } from "./jobs.ladders.ts"

/** Who may read the progress of a job and of which chain. */
export interface JobProgressTopic {
    /** The principal the rows belong to. */
    readonly principalId: string
    /** The first job of the chain; every job of it has the same. */
    readonly root: string
}

/** What a job declares so that where it stands can be followed. A job without it is followed by nobody. */
export interface JobProgressDeclaration<P extends object> {
    /** The topic of the job of this payload, from its ids alone: the producer and the worker both ask it. Two texts of 1 to 200 characters. */
    topic(payload: P): JobProgressTopic
}

/** A job the sweep hands back as long as its failure may pass: a run that nobody may see die of an outage. */
export interface JobEndlessSweep {
    readonly sweep: "unlimited"
    /** The longest pause before the sweep hands it back, in whole minutes from 5 to 10080 (a week). The first is five minutes and each is twice the one before until it is this long; the sweep looks every quarter of an hour, so the job may wait that much longer. */
    readonly longestPauseMinutes: number
}

/** The declaration of one job, which its producer and its processor read. */
export interface JobDefinition<P extends object> {
    /** The job inside its queue. */
    readonly name: string
    /** The queue. */
    readonly queue: string
    /** The retries, by who waits on it. */
    readonly ladder: JobLadderName
    /** Tells a payload of this job; one it refuses is set aside at once. */
    guard(payload: unknown): payload is P
    /** The once key of a payload: ids only, with a `:`, so that the same request is one job. */
    onceKey(payload: P): string
    /** The jobs it may write when it finishes. */
    readonly next: readonly string[]
    /** Its acts outside the database, and how a lost one is settled. */
    readonly effects: readonly JobEffectDeclaration[]
    /** The topic of its progress. */
    readonly progress?: JobProgressDeclaration<P> | undefined
    /** Who hands it back without being asked after it was set aside: a new build and the sweep, which does it three times at most for a failure that may pass (`sweep`, the default) or without limit (`JobEndlessSweep`), or nobody (`person`). A person can start each again, by `JobRetries`. */
    readonly resume?: "sweep" | "person" | JobEndlessSweep | undefined
}

/** The payload of a tick. */
export interface JobTickPayload {
    /** `<schedule>:<instant>`, the same on every replica. */
    readonly tickId: string
}

const LONGEST_PAUSE_MINUTES = { least: 5, most: 10_080 }

/** Refuses a pause the database could not hold: every claim of the job would fail, and it would wait for ever. */
const checkPause = ({ queue, name, resume }: Pick<JobDefinition<object>, "queue" | "name" | "resume">): void => {
    if (typeof resume !== "object") return
    const { longestPauseMinutes: minutes } = resume
    if (Number.isInteger(minutes) && minutes >= LONGEST_PAUSE_MINUTES.least && minutes <= LONGEST_PAUSE_MINUTES.most) return
    throw new JobsError({ code: JOBS_ERROR_CODES.ConfigInvalid, params: { key: `longestPauseMinutes (${queue}/${name})`, value: String(minutes) } })
}

/** Declares a job; a declaration that cannot be kept is refused when its file is loaded, so the process does not start. The outbox finds the declaration by its queue and name, so whoever writes the job need not say who may follow it. */
export const defineJob = <P extends object>(definition: JobDefinition<P>): JobDefinition<P> => {
    checkPause(definition)
    noteDeclaration(definition)
    return Object.freeze(definition)
}

const isTick = (payload: unknown): payload is JobTickPayload => {
    const tickId: unknown = typeof payload === "object" && payload !== null ? Reflect.get(payload, "tickId") : undefined
    return typeof tickId === "string" && tickId !== ""
}

/** What a tick says of itself. */
export type TickJobInput = Pick<JobDefinition<JobTickPayload>, "name" | "queue"> & Partial<Pick<JobDefinition<JobTickPayload>, "next" | "effects">>

/** Declares the job a schedule fires. */
export const defineTickJob = ({ name, queue, next = [], effects = [] }: TickJobInput): JobDefinition<JobTickPayload> =>
    defineJob<JobTickPayload>({ name, queue, ladder: "background", guard: isTick, onceKey: ({ tickId }) => `tick:${tickId}`, next, effects })
