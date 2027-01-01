import { allocation } from "../allocation.js"
import { INTERRUPTED, wasInterrupted } from "../interrupt.js"
import { liveDoor, messageOf, parentsOf } from "./door.js"
import { ledgerHost } from "./host.js"
import { runLogOn } from "./log.js"
import type { CoordinatorKind, Ledger, PlannedStep, RunEnd } from "./types.js"

/** A verb that only calls other runs. */
export interface Coordination {
    readonly kind: CoordinatorKind
    readonly label: string
    readonly cwd: string
    readonly lane?: string | undefined
}

/** What a verb's answer says of its end: the exit code it names, 1 when it says it is not ok, else 0. */
const exitOf = (value: unknown): number => {
    if (typeof value === "number") return value
    if (typeof value !== "object" || value === null) return 0
    if ("exitCode" in value && typeof value.exitCode === "number") return value.exitCode
    return "ok" in value && value.ok === false ? 1 : 0
}

/** The row is a record. A store that cannot take it (a read-only job container, a full disk) never fails the verb. */
const recorded = <V>(write: () => V): V | undefined => {
    try {
        return write()
    } catch {
        return undefined
    }
}

const endOf = (value: unknown): RunEnd => {
    if (wasInterrupted()) return { state: "stopped", exitCode: null, reason: INTERRUPTED }
    const exitCode = exitOf(value)
    return exitCode === 0 ? { state: "passed", exitCode } : { state: "failed", exitCode, reason: `exit ${String(exitCode)}` }
}

/** `coordinate` on the given ledger. */
export const coordinateOn = async <T>(ledger: Ledger, asked: Coordination, work: () => Promise<T>): Promise<T> => {
    const parents = parentsOf()
    const id = recorded(() => ledger.open({ ...asked, parentId: parents.at(-1) }))
    if (id === undefined) return work()
    recorded(() => ledger.start(id))
    const close = (end: RunEnd): void => { recorded(() => ledger.finish(id, end)) }
    try {
        const value = await allocation.run([...parents, id].join(","), work)
        close(endOf(value))
        return value
    } catch (error: unknown) {
        close(wasInterrupted() ? endOf(undefined) : { state: "failed", exitCode: null, reason: messageOf(error) })
        throw error
    }
}

/** Writes the steps an orchestrator is about to run into the log of its own row, the run this process is in. */
export const recordPlan = (steps: readonly PlannedStep[]): void => {
    const id = parentsOf().at(-1)
    if (id === undefined) return
    const log = runLogOn({ runtimeDir: ledgerHost().runtimeDir, silent: true }, id, "task")
    log.plan(steps)
    log.close()
}

/** Runs a verb that calls other runs under a row of its own, so that their `parent_id` points at a real one. */
export const coordinate = <T>(asked: Coordination, work: () => Promise<T>): Promise<T> => coordinateOn(liveDoor().ledger, asked, work)
