import type { JobEffectDeclaration } from "../effects/effects.port.ts"
import type { JobLadderName } from "./jobs.ladders.ts"

/** Who may read the progress of a job and of which chain. */
export interface JobProgressTopic {
    /** The principal the rows belong to. */
    readonly principalId: string
    /** The first job of the chain; every job of it has the same. */
    readonly root: string
}

/** What a job declares so that its progress can be followed. */
export interface JobProgressDeclaration<P extends object> {
    /** The topic of the job of this payload. */
    topic(payload: P): JobProgressTopic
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
    /** Who hands it back after it was set aside: a new build and the sweep (`sweep`, the default) or only a person. */
    readonly resume?: "sweep" | "person" | undefined
}

/** The payload of a tick. */
export interface JobTickPayload {
    /** `<schedule>:<instant>`, the same on every replica. */
    readonly tickId: string
}

/** Declares a job. */
export const defineJob = <P extends object>(definition: JobDefinition<P>): JobDefinition<P> => Object.freeze(definition)

const isTick = (payload: unknown): payload is JobTickPayload => {
    const tickId: unknown = typeof payload === "object" && payload !== null ? Reflect.get(payload, "tickId") : undefined
    return typeof tickId === "string" && tickId !== ""
}

/** What a tick says of itself. */
export type TickJobInput = Pick<JobDefinition<JobTickPayload>, "name" | "queue"> & Partial<Pick<JobDefinition<JobTickPayload>, "next" | "effects">>

/** Declares the job a schedule fires. */
export const defineTickJob = ({ name, queue, next = [], effects = [] }: TickJobInput): JobDefinition<JobTickPayload> =>
    defineJob<JobTickPayload>({ name, queue, ladder: "background", guard: isTick, onceKey: ({ tickId }) => `tick:${tickId}`, next, effects })
