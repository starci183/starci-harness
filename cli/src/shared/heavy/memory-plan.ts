// memory-plan.ts - the memory plan of `starci app check` (RAM-SIZING): before the families run, indexed source is measured,
// and the check's own heap is taken from it and the constants of .config/heavy.yaml `plan`. The plan reaches
// @starci/hfs through STARCI_MEMORY_PLAN. A heavy command's heap is its cap (`caps`, `testRun`) and a test run's workers come from the RAM free
// at its admission (shared/heavy/rules.ts `testRunSizing`). The host governor accounts for process memory independently.
import { getHeapStatistics } from "node:v8"
import { checkoutOfSync } from "../git.js"
import { testRunSizing, type HeavyRules } from "./rules.js"
import { workloadAt } from "./workload.js"

/** The environment variable that carries the plan to @starci/hfs and to the CLI's own node runner. */
export const MEMORY_PLAN_ENV = "STARCI_MEMORY_PLAN"
/** Only the launcher's immediate replacement inherits its restart guard. A nested check sizes its own heap. */
export const MEMORY_REEXEC_ENV = "STARCI_MEMORY_REEXEC"
/** The scope the plan is sized from. */
export interface Scope {
    /** Indexed source used by the in-process structure analysis. */
    readonly source: { readonly files: number; readonly bytes: number }
}

/** The plan in force for one app check. */
export interface MemoryPlan {
    readonly scope: Scope
    readonly parentMb: number
}

const MB = 1_048_576

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))
const ceil512 = (mb: number): number => Math.ceil(mb / 512) * 512

/** The scope of the indexed source under `appRoot`. */
export const measureScope = (appRoot: string): Scope => {
    const { files, bytes } = workloadAt(appRoot, false)
    return { source: { files, bytes } }
}

/** The root of the checkout holding `cwd` (the app an app check judges); `cwd` itself outside a git checkout. */
export const appRootOf = (cwd: string): string => checkoutOfSync(cwd)?.top ?? cwd

/** The plan for `scope` under the constants of `rules.plan`. */
export const planMemory = (scope: Scope, rules: Pick<HeavyRules, "plan" | "bytesPerLine">): MemoryPlan => {
    const { parent } = rules.plan
    const kloc = scope.source.bytes / rules.bytesPerLine / 1000
    const structureMb = scope.source.files * parent.perFileMb + kloc * parent.perKlocMb
    const parentMb = ceil512(clamp(parent.baseMb + structureMb, parent.minMb, parent.maxMb))
    return { scope, parentMb }
}

/** The plan in one line per part, as `app check --explain` names it, and the test run's fixed sizing (`testRunSizing`). */
export const formatPlan = (plan: MemoryPlan, rules: HeavyRules, cores: number): string[] => {
    const run = testRunSizing(rules, cores)
    return [
        `memory plan: ${String(plan.scope.source.files)} source files, ${String(plan.scope.source.bytes)} bytes; parent heap ${String(plan.parentMb)} MB`,
        `memory plan: a test run: parent ${String(run.parentMb)} MB, ${String(run.workers)} workers at ${String(run.workerMb)} MB`,
    ]
}

/** This process's V8 heap limit in MB. */
export const heapLimitMb = (): number => Math.floor(getHeapStatistics().heap_size_limit / MB)

/** Whether the check must re-execute itself under the planned parent heap: node's limit is below it and this is not already the re-executed one. */
export const needsReexec = (plan: MemoryPlan, env: NodeJS.ProcessEnv = process.env, limitMb: number = heapLimitMb()): boolean => env[MEMORY_REEXEC_ENV] !== String(process.ppid) && limitMb < plan.parentMb
