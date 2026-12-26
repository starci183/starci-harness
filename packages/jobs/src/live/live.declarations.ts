import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobDefinition } from "../jobs/jobs.definition.ts"

/** The part of a declaration a producer's write needs, whatever its payload is. */
type Declared = Pick<JobDefinition<object>, "queue" | "name" | "progress">

/** The declarations of this process, by queue and job: a producer names both and not the declaration. */
const declared = new Map<string, Declared>()

const keyOf = (queue: string, job: string): string => JSON.stringify([queue, job])

/** Notes a declaration. Two of one job that do not say the same about who follows it are refused: the later one would decide who sees the jobs of both. */
export const noteDeclaration = (definition: Declared): void => {
    const { queue, name, progress } = definition
    const key = keyOf(queue, name)
    const earlier = declared.get(key)
    if (earlier !== undefined && earlier.progress !== progress) throw new JobsError({ code: JOBS_ERROR_CODES.DeclarationDuplicate, params: { queue, job: name } })
    declared.set(key, definition)
}

/** The declaration of the job, when this process has loaded it. */
export const declarationOf = (queue: string, job: string): Declared | undefined => declared.get(keyOf(queue, job))
