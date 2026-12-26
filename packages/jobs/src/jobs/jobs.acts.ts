import { randomUUID } from "node:crypto"
import type { Effects } from "../effects/effects.port.ts"
import type { OutsideAnswer } from "../effects/outside-answer.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { ClaimedJob } from "./jobs.contracts.ts"
import type { JobDefinition } from "./jobs.definition.ts"
import type { FencedWork, JobClaims } from "./jobs.port.ts"

/**
 * Runs one outside act under its intent: `part` names the act inside its step, the same on every start, and `call` answers what `outsideCall` gave for the one request. It is given the key the other side is
 * to know the act by. `made` answers what the step reads when a person said that the act was made, for its own answer was lost; absent: null.
 */
export type Act = <T>(part: string, call: (key: string) => Promise<OutsideAnswer<T>>, made?: () => T) => Promise<T>

/** The act of a caller that has no job: the call runs as it is. */
export const inline: Act = async (_part, call) => (await call(`inline:${randomUUID()}`)).value

/** The part as a key holds it. No two parts are written alike: an act of the one would be taken for that of the other, and never made. */
const partOf = (part: string): string => part.replaceAll("%", "%25").replaceAll(":", "%3A")

/** The act of one step of a claimed job, settled as `effect` of its declaration says. An effect the declaration does not name is refused before anything is acted. */
export const actOf = <P extends object>(claims: JobClaims, effects: Effects, job: ClaimedJob, step: string, definition: JobDefinition<P>, effect: string): Act => {
    const declared = definition.effects.find(({ name }) => name === effect)
    if (declared === undefined) throw new JobsError({ code: JOBS_ERROR_CODES.EffectUndeclared, params: { job: definition.name, effect } })
    return (part, call, made) => effects.once(claims.effectKey(job, step, partOf(part)), declared, { act: call, ...(made === undefined ? {} : { made }) })
}

/** Runs `work` in the fenced transaction that also ends the job, so that the next jobs `work` writes and the end of this one are one commit. */
export const completedIn = <T>(claims: JobClaims, job: ClaimedJob, work: FencedWork<T>): Promise<T> =>
    claims.finish({ jobId: job.jobId, expectedFencingToken: job.fencingToken }, work)

/** The payload of a claimed job in the type of its declaration. The runner has already refused one the guard refuses. */
export const payloadOf = <P extends object>(job: ClaimedJob, definition: JobDefinition<P>): P => {
    if (!definition.guard(job.payload)) throw new JobsError({ code: JOBS_ERROR_CODES.PayloadRefused, params: { job: definition.name } })
    return job.payload
}
