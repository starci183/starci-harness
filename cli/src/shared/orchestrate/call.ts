import { resolve } from "node:path"
import { readCommandLine } from "../command-line.js"
import { UsageError } from "../errors.js"
import { coordinate } from "../heavy/index.js"
import type { CoordinatorKind } from "../heavy/index.js"
import { heavyRules } from "../heavy/host.js"
import { STEP_FACTS } from "./index.js"
import type { CallCommand, Called, CommandStep, StepFacts } from "./index.js"
import { locateTree } from "../tree.js"
import { spellingOf } from "../verb.js"
import type { AnyVerb, RawFlagValues, VerbContext, VerbResult } from "../verb.js"

/** Whether a verb declares the CLI's `--cwd` as its own flag, and so runs in the caller's directory. */
export const ownsCwd = (verb: AnyVerb): boolean => verb.flags.cwd !== undefined

/** What kind of coordinator a verb is: the row its runs hang from. A verb that only reads, that has nothing to start, or that orchestrates (shared/orchestrate writes its row) has none here. */
export const profileOf = (verb: AnyVerb, flags: RawFlagValues): CoordinatorKind | undefined => {
    const key = spellingOf(verb)
    if (key === "lane batch") return "batch"
    if (["lane gate", "release gate", "app push", "check"].includes(key)) return "gate"
    if (["hotfix land", "dev promote"].includes(key)) return "land"
    // Refused by name (core/slot/run.ts), so it opens no row.
    if (key === "slot run" && flags.kind === "npm") return undefined
    // `app check` books what its own process holds, and its plan (shared/orchestrate) hangs from that row.
    if (verb.path[0] === "check" || ["app check", "dna check", "contract check"].includes(key)) return "check"
    if (["test", "release", "pkg"].includes(verb.path[0]) || ["npm install-local", "npm publish-local", "npm publish-dev", "gallery shoot", "app look", "app sync", "app coverage", "app audit", "uat run", "app stack", "app release", "app auto-release", "audit run", "slot run"].includes(key)) return "task"
    if (key === "contexts search" || verb.effect === "read" || ["host", "os", "slot", "config", "vps", "connect"].includes(verb.path[0])) return undefined
    // Each of these is one command, which judges its words and then queues for itself (shared/heavy), so a refused one opens no row.
    if (["npm ci", "npm install", "npm run", "npm exec", "app emit"].includes(key) || verb.path[0] === "docker") return undefined
    if (["lane hooks", "lane remove", "lane prune-installs", "lane ci-watch"].includes(key)) return undefined
    return "task"
}

/** What a verb's answer means for the step that called it: the state of its run when it was one heavy command, else its exit code. */
const calledOf = ({ data, exitCode = 0, run }: VerbResult<unknown>): Called => {
    if (run !== undefined && run.state !== "queued" && run.state !== "running" && !(run.state === "passed" && exitCode !== 0))
        return { state: run.state, runId: run.id ?? undefined, output: data, reason: run.reason }
    return exitCode === 0 ? { state: "passed", output: data } : { state: "failed", output: data, reason: `exit ${String(exitCode)}` }
}

/** The facts a step names; one it leaves out is absent, never undefined. */
const factsOf = (step: CommandStep): StepFacts => Object.fromEntries(STEP_FACTS.flatMap((name) => (step[name] === undefined ? [] : [[name, step[name]]])))

/**
 * The caller of the registry an orchestrator gets as `context.call`: a step is read as the command line a person would type and run in this process, under the row
 * its verb has when typed. It prints nothing: its answer goes back to the orchestrator. The role is not asked again: what a verb runs is part of that verb.
 */
export const callerOf = (from: { readonly cwd: string; readonly verbs: readonly AnyVerb[] }): CallCommand => {
    const call = (step: CommandStep): (() => Promise<Called>) => {
        const named = from.verbs.find((verb) => spellingOf(verb) === step.command)
        if (named === undefined) throw new UsageError(`${step.command} is no command of this CLI`)
        const { verb, options, flags } = readCommandLine([...named.path, ...step.args], from.verbs)
        if (verb !== named) throw new UsageError(`${[step.command, ...step.args].join(" ")} is ${spellingOf(verb)}, not ${step.command}`)
        const base = resolve(from.cwd, step.cwd ?? ".")
        const cwd = ownsCwd(verb) ? base : resolve(base, options.cwd ?? ".")
        return async () => {
            const { root, tree } = locateTree(cwd)
            const context: VerbContext = {
                cwd, tree, treeRoot: root, verbs: from.verbs, json: true, progress: () => undefined, call: callerOf({ cwd, verbs: from.verbs }),
                step: factsOf(step),
            }
            const perform = (): Promise<VerbResult<unknown>> => verb.run(context, flags)
            const profile = profileOf(verb, flags)
            // What `app check` judges runs in children, which book themselves; its own process is booked here as it is when typed (main.ts).
            const ownMb = step.command === "app check" ? heavyRules().checkMb : undefined
            return calledOf(await (profile === undefined ? perform() : coordinate({ kind: profile, label: step.command, cwd, ownMb }, perform)))
        }
    }
    return call
}
