import { Refusal } from "../errors.js"
import type { CallCommand, Called, JudgeStep, Step } from "./types.js"

/** A step that may run: its command line was read, or it is a judge. */
export type Planned = { readonly step: Step } & ({ readonly run: () => Promise<Called> } | { readonly judge: JudgeStep["judge"] })

/** The ids on a cycle, or that wait for one: what is left once every step whose own waits are over is taken away. */
const stuck = (waits: ReadonlyMap<string, ReadonlySet<string>>): string[] => {
    const left = new Map([...waits].map(([id, on]) => [id, new Set(on)]))
    for (;;) {
        const free = [...left].filter(([, on]) => on.size === 0).map(([id]) => id)
        if (free.length === 0) return [...left.keys()]
        for (const id of free) left.delete(id)
        for (const on of left.values()) for (const id of free) on.delete(id)
    }
}

/** Reads the steps given together; refuses ORCHESTRATE_PLAN_WRONG, naming everything wrong with them, before any of them starts. */
export const planOf = (steps: readonly Step[], call: CallCommand): readonly Planned[] => {
    const wrong: string[] = []
    const ids = new Set<string>()
    for (const { id } of steps) {
        if (id === "") wrong.push("a step has no id")
        else if (ids.has(id)) wrong.push(`two steps are called ${id}`)
        ids.add(id)
    }
    const waits = new Map(steps.map((step) => [step.id, new Set([...(step.after ?? []), ...(step.needs ?? [])])]))
    for (const [id, on] of waits) {
        const unknown = [...on].filter((other) => !ids.has(other))
        if (unknown.length > 0) wrong.push(`${id} waits for ${unknown.join(", ")}, which is no step given with it`)
        for (const other of unknown) on.delete(other)
    }
    const cycle = stuck(waits)
    if (cycle.length > 0) wrong.push(`${cycle.join(", ")} wait for each other`)
    const planned = steps.flatMap((step): Planned[] => {
        if (step.judge !== undefined) return [{ step, judge: step.judge }]
        try {
            return [{ step, run: call(step) }]
        } catch (error: unknown) {
            if (!(error instanceof Refusal)) throw error
            wrong.push(`${step.id}: ${error.message}`)
            return []
        }
    })
    if (wrong.length > 0) throw new Refusal("ORCHESTRATE_PLAN_WRONG", `no step was started: ${wrong.join("; ")}`)
    return planned
}
