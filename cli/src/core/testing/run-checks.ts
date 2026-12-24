import { captureCommand } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { testWorkerArgs, withHeavySlot, withOomNote } from "../resources/heavy.js"
import { changedCoverageScope, runsJest, scopedTests, withCoverageArgs } from "./coverage-scope.js"
import { assertKeysHanded, custodyFor, scrubbed } from "./custody.js"
import type { Custody } from "./custody.js"
export interface CheckPlace {
    readonly root: string
    readonly cwd: string
    readonly diffBase?: string
    readonly timeoutMs?: number
}
export interface CommandOptions {
    readonly timeoutMs?: number
    readonly custody?: Custody
    readonly keysOf?: string
    /** Variables for this run's child only (a world run's cache and worker switches); a custody key of the same name wins. */
    readonly env?: Readonly<Record<string, string>>
}
/**
 * A world suite's run (integration, e2e, contract) under its heavy slot. Never probed (`restartable: false`): its globalSetup starts the world's containers and
 * migrates its databases, and a contract may reach a provider's sandbox, all of which a stop part way leaves behind.
 */
export const heavyCommand = async (argv: readonly string[], cwd: string, options: CommandOptions): Promise<ToolRun> => {
    const { custody, keysOf, env, ...rest } = options
    const given = custody === undefined ? env : { ...env, ...custody.env }
    const ran = await withHeavySlot("test", argv.slice(0, 3).join(" "), cwd, { ...rest, restartable: false, ...(given === undefined ? {} : { env: given }) }, async (held) => withOomNote(await captureCommand(testWorkerArgs(argv, held), cwd, held.options), held))
    const run = custody === undefined ? ran : { ...ran, stdout: scrubbed(ran.stdout, custody.values), stderr: scrubbed(ran.stderr, custody.values) }
    if (run.exitCode !== 0 && keysOf !== undefined) await assertKeysHanded(`${run.stdout}
${run.stderr}`, keysOf)
    return run
}
export type PreparedSuite = { readonly argv: readonly string[]; readonly given: CommandOptions; readonly lead: readonly string[]; readonly live: readonly string[] } | { readonly problem: string }
export const prepareSuite = async (named: readonly string[], place: CheckPlace, allowPaths: readonly string[], options: { readonly timeoutMs?: number; readonly coverage?: "changed" }): Promise<PreparedSuite> => {
    const jest = runsJest(named, place.cwd)
    const tests = jest ? await scopedTests(named, place, allowPaths) : undefined
    if (tests !== undefined && "problem" in tests) return { problem: tests.problem }
    const scoped = tests?.argv ?? named
    const scope = options.coverage === "changed" && jest ? await changedCoverageScope(place, allowPaths) : undefined
    const argv = scope === undefined ? scoped : withCoverageArgs(scoped, scope)
    const custody = tests === undefined || tests.live.length === 0 ? undefined : await custodyFor(tests.live, place.root)
    const given: CommandOptions = { ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }), ...(custody === undefined ? {} : { custody }), ...(jest ? { keysOf: place.root } : {}) }
    const lead = [tests?.detail, scope?.detail, custody?.detail].filter((line): line is string => line !== undefined)
    return { argv, given, lead, live: tests?.live ?? [] }
}
