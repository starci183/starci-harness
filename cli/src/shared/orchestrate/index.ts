import { Refusal } from "../errors.js"
import { coordinate, recordPlan } from "../heavy/index.js"
import type { Coordination, PlannedStep } from "../heavy/index.js"
import { INTERRUPTED, interruptible, wasInterrupted } from "../interrupt.js"
import { planOf } from "./plan.js"
import type { Planned } from "./plan.js"
import type { CallCommand, JudgeStep, Orchestration, Step, StepResult } from "./types.js"

export { STEP_FACTS } from "./types.js"
export type { CallCommand, Called, CommandStep, JudgeStep, More, Orchestration, Step, StepFacts, StepResult } from "./types.js"

/**
 * A command is either a tool, which does one thing, or an orchestrator, which names steps and their order and does none of the work: it starts no process, writes
 * no file and holds no copy of a tool's logic. `orchestrate` is how an orchestrator runs its steps: each is a CLI command, called through the registry in this
 * process, or a judge that decides what runs next. Steps that wait for nothing start together; how many heavy children then run is the pool's to decide
 * (shared/heavy). A step that did not pass stops nothing but the steps that `needs` it.
 */

/** The seams: the row of the orchestrator, its log and the clock. The live ones, or a spec's. */
export interface OrchestrateHost {
    readonly coordinate: <T>(asked: Coordination, work: () => Promise<T>) => Promise<T>
    readonly nowMs: () => number
    /** Says which steps are to run, in their order, before any of them starts: those given first, then those each judge asks for. */
    readonly planned: (steps: readonly PlannedStep[]) => void
}

/** A step as the log of its orchestrator names it. */
const namedOf = ({ step }: Planned): PlannedStep =>
    step.judge === undefined ? { id: step.id, label: step.label ?? [step.command, ...step.args].join(" "), kind: step.kind } : { id: step.id, label: step.id, kind: "judge" }

/** What a judge's own verdict needs of a step it asked for. Never the output, which may be large and is the judge's to keep or let go. */
type Ended = Pick<StepResult, "id" | "state">

type Outcome = Pick<StepResult, "state" | "runId" | "output" | "reason">

/** Worst first: what a step of a judge makes of the judge. */
const TAINTS = ["lost", "stopped", "measured"] as const

/** What an error says of the step that threw it. */
const thrown = (error: unknown): Outcome => {
    if (wasInterrupted()) return { state: "stopped", output: undefined, reason: INTERRUPTED }
    const message = error instanceof Error ? error.message : String(error)
    return { state: "failed", output: undefined, reason: error instanceof Refusal ? `${error.code}: ${message}` : message }
}

/** Whether a judge says itself that all is well, as one does that ran a failed step another way. */
const saysOk = (output: unknown): boolean => typeof output === "object" && output !== null && "ok" in output && output.ok === true

/** Why a judge's own answer fails its step; undefined when it does not. */
const verdictOf = (output: unknown): string | undefined => {
    if (typeof output !== "object" || output === null) return undefined
    if ("exitCode" in output && typeof output.exitCode === "number") return output.exitCode === 0 ? undefined : `exit ${String(output.exitCode)}`
    return "ok" in output && output.ok === false ? "its verdict is not ok" : undefined
}

/** Runs a judge to its end, and what it asked for to theirs, also when it threw or did not wait for them. */
const judged = async (judge: JudgeStep["judge"], runMore: (steps: readonly Step[]) => Promise<readonly StepResult[]>): Promise<Outcome> => {
    const asked: Promise<readonly Ended[]>[] = []
    let over = false
    /** The end of all it asked for; throws for a plan that was wrong, whether or not the judge looked. */
    const settled = async (): Promise<readonly Ended[]> => {
        over = true
        await Promise.allSettled(asked)
        return (await Promise.all(asked)).flat()
    }
    let output: unknown
    let children: readonly Ended[]
    try {
        output = await judge((steps) => {
            if (over) throw new Refusal("ORCHESTRATE_JUDGE_ENDED", "a judge asked for steps after it had answered")
            const running = runMore(steps)
            // It may wait for something else first: a wrong plan is told in `settled`, never as an unhandled rejection.
            const ended = running.then((results) => results.map(({ id, state }) => ({ id, state })))
            ended.catch(() => undefined)
            asked.push(ended)
            return running
        })
        children = await settled()
    } catch (error: unknown) {
        await settled().catch(() => undefined)
        return thrown(error)
    }
    const red = children.find((child) => child.state === "failed")
    const failed = verdictOf(output) ?? (red === undefined || saysOk(output) ? undefined : `${red.id} failed`)
    if (failed !== undefined) return { state: "failed", output, reason: failed }
    const worst = TAINTS.flatMap((state) => children.filter((child) => child.state === state))[0]
    return worst === undefined ? { state: "passed", output } : { state: worst.state, output, reason: `${worst.id} was ${worst.state}` }
}

/** Runs a plan to the end of its last step, and gives the results in the order the steps were named. */
const runPlan = async (host: OrchestrateHost, call: CallCommand, plan: readonly Planned[]): Promise<readonly StepResult[]> => {
    if (plan.length > 0) host.planned(plan.map(namedOf))
    const iso = (): string => new Date(host.nowMs()).toISOString()
    const byId = new Map(plan.map((one) => [one.step.id, one]))
    const results = new Map<string, Promise<StepResult>>()
    const runOne = async (one: Planned): Promise<StepResult> => {
        const { step } = one
        const { id, priority } = step
        const [needed] = await Promise.all([Promise.all((step.needs ?? []).map(resultOf)), Promise.all((step.after ?? []).map(resultOf))])
        const missing = needed.find((other) => other.state !== "passed")
        if (missing !== undefined) return { id, state: "skipped", output: undefined, startedAt: null, endedAt: null, reason: `${missing.id} was ${missing.state}` }
        if (wasInterrupted()) return { id, state: "stopped", output: undefined, startedAt: null, endedAt: iso(), reason: INTERRUPTED }
        const startedAt = iso()
        const more = async (steps: readonly Step[]): Promise<readonly StepResult[]> =>
            runPlan(host, call, planOf(steps.map((each) => (each.priority === undefined ? { ...each, priority } : each)), call))
        const outcome = await ("run" in one ? one.run().catch(thrown) : judged(one.judge, more))
        return { id, ...outcome, startedAt, endedAt: iso() }
    }
    const resultOf = (id: string): Promise<StepResult> => {
        const known = results.get(id)
        if (known !== undefined) return known
        const one = byId.get(id)
        if (one === undefined) throw new Refusal("ORCHESTRATE_PLAN_WRONG", `${id} is no step of this plan`)
        const result = runOne(one)
        results.set(id, result)
        return result
    }
    return Promise.all(plan.map((one) => resultOf(one.step.id)))
}

/** `orchestrate` on the given seams. */
export const orchestrateOn = async (host: OrchestrateHost, steps: readonly Step[], { call, label, cwd, kind = "task", lane }: Orchestration): Promise<readonly StepResult[]> => {
    const plan = planOf(steps, call)
    const { results } = await interruptible(() =>
        host.coordinate({ kind, label, cwd, lane }, async () => {
            const ended = await runPlan(host, call, plan)
            return { results: ended, exitCode: ended.every((each) => each.state === "passed") ? 0 : 1 }
        }),
    )
    return results
}

/**
 * Runs `steps` under one row of the ledger (mode `coordinator`), the parent of every run they start, and gives their results in the order they were named, whatever
 * order they ended in. It throws only for a plan that is wrong, before anything started, and for an interruption, once every child has ended: a step that failed
 * is a result.
 */
export const orchestrate = (steps: readonly Step[], asked: Orchestration): Promise<readonly StepResult[]> => orchestrateOn({ coordinate, nowMs: Date.now, planned: recordPlan }, steps, asked)
