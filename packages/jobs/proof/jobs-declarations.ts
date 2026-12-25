import { defineJob } from "../src/index.ts"
import type { JobDefinition } from "../src/index.ts"

const isObject = (payload: unknown): payload is object => typeof payload === "object" && payload !== null

/** The declaration of the one job of a queue. */
export const definitionOf = (queue: string, more: Partial<JobDefinition<object>> = {}): JobDefinition<object> =>
    defineJob<object>({ name: queue, queue, ladder: "background", guard: isObject, onceKey: () => `${queue}:1`, next: [], effects: [], ...more })
