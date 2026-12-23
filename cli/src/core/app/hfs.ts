import { allocation, parentKey } from "../../shared/allocation.js"
import { spawnSync } from "node:child_process"
import { dirname, resolve } from "node:path"
import { availableParallelism } from "node:os"
import { hfsLimitsEnv } from "../../shared/heavy/child.js"
import { heavyRules } from "../../shared/heavy/host.js"
import { run as runHeavy, TIMED_OUT, type RunResult, type State } from "../../shared/heavy/index.js"
import { appRootOf, formatPlan, MEMORY_PLAN_ENV, MEMORY_REEXEC_ENV, measureScope, needsReexec, planMemory } from "../resources/memory-plan.js"
import type { HeavyNodeRequest, HeavyNodeRun } from "@starci/hfs/runtime/scripts/api/node/run-node.mjs"
import type { HeavyCommandRun } from "@starci/hfs"
import { loadPolicy } from "../config/policy.js"
import { hostAgeIdentity } from "../config/secret-env.js"
import type { FlagSpec, VerbContext, VerbResult } from "../../shared/verb.js"
import { packageVersion } from "../version.js"
import { ALLOW_SKEW_ENV, runSkew, writes, type Skew } from "./skew.js"

/** The `starci app` verbs @starci/hfs implements; each is one verb file of this folder. */
export type HfsVerb = "add" | "artifact" | "remove" | "check" | "ci" | "coverage" | "audit" | "uiaudit" | "shape" | "gallery" | "data" | "db" | "desktop" | "emit" | "release" | "scaffold" | "secret" | "slot" | "stack" | "stacks" | "sync" | "world"

/**
 * What the CLI hands @starci/hfs besides its version, for the verbs that use it: the caller's role an urgent release record names, and the harness .config/secret.env's age identity
 * every verb that opens a sealed member reads last (`hostIdentity`, handed to @starci/hfs as its own io port, never inside
 * `harness`; `hostAgeIdentity` of the verb's working directory when the caller names none: this CLI's .config/secret.env, then the harness home's).
 */
export interface HfsHarness {
    readonly hostIdentity?: { readonly label: string; readonly read: () => string | undefined }
    readonly role?: string
}

/** What one `starci app` run did: the @starci/hfs argv, its exit code and, under `--json`, what it printed. */
export interface HfsRunData {
    readonly verb: HfsVerb
    readonly argv: readonly string[]
    readonly exitCode: number
    /** The parsed json report of a verb that prints one, else its stdout text; null outside `--json`, where it streamed. */
    readonly output: unknown
    readonly stderr: string
    /** Set when this CLI is not the starci-harness the app pins (HFS_CLI_HFS_SKEW, skew.ts): its verdict is another version's. */
    readonly skew?: Skew
}

/**
 * The one flag of a `starci app` verb: every argument after its path, handed to @starci/hfs as typed. @starci/hfs owns the
 * verb's flags, their parsing and its help (`starci app <verb> --help`); the CLI declares none of them.
 */
export const FORWARDED = {
    args: { kind: "rest", summary: "the verb's arguments and flags, as @starci/hfs takes them (starci app <verb> --help prints them)" },
} as const satisfies Readonly<Record<string, FlagSpec>>

/** Where `--name` stands in an argv (`--name value` or `--name=value`), before any `--`. */
const indexesOf = (args: readonly string[], name: string): number[] => {
    const end = args.includes("--") ? args.indexOf("--") : args.length
    return args.slice(0, end).flatMap((token, at) => (token === `--${name}` || token.startsWith(`--${name}=`) ? [at] : []))
}

/**
 * The value of the last `--name` of a forwarded argv, for the few flags the CLI reads before it forwards (the CI gate of a
 * production deploy, an executed release); @starci/hfs still parses and judges them.
 */
export const argValue = (args: readonly string[], name: string): string | undefined => {
    const at = indexesOf(args, name).at(-1)
    if (at === undefined) return undefined
    const token = args[at] ?? ""
    return token.includes("=") ? token.slice(token.indexOf("=") + 1) : args[at + 1]
}

/** Whether a forwarded argv sets the boolean `--name` (given bare, or `=true`). */
export const argSet = (args: readonly string[], name: string): boolean =>
    indexesOf(args, name).some((at) => {
        const token = args[at] ?? ""
        return !token.includes("=") || token.slice(token.indexOf("=") + 1) === "true"
    })

/** A forwarded argv without `--name` and its value: a flag the CLI resolves itself and @starci/hfs never sees. */
export const withoutArg = (args: readonly string[], name: string): string[] => {
    const drop = new Set(indexesOf(args, name).flatMap((at) => ((args[at] ?? "").includes("=") ? [at] : [at, at + 1])))
    return args.filter((_token, at) => !drop.has(at))
}

/** The operands of a forwarded argv that come before its first option: the action and what it names (`secret set <slug> <KEY>`, its `--env` aside). */
export const leadingOperands = (args: readonly string[]): string[] => {
    const first = args.findIndex((token) => token.startsWith("-"))
    return first < 0 ? [...args] : args.slice(0, first)
}

const parsed = (text: string): unknown => {
    try {
        return JSON.parse(text) as unknown
    } catch {
        return text
    }
}

/** What the CLI reads of a node child request beyond the shape of the installed @starci/hfs. */
type NodeRequest = HeavyNodeRequest & {
    readonly cacheMode?: "cache" | "no-cache" | undefined
    readonly workers?: number | undefined
    /** False for a child that rewrites sources (`--fix`): stopped part way it would leave one half written, so it is never smoked. */
    readonly restartable?: boolean | undefined
}

/** A run of the one door as @starci/hfs reads a child: the spawn's shape, how the run ended, when it ran (epoch ms) and what it took. */
interface ChildResult {
    readonly status: number | null
    readonly signal: null
    readonly stdout: string
    readonly stderr: string
    readonly error?: NodeJS.ErrnoException
    readonly peakMb?: number
    readonly state: State
    readonly startedAt?: number
    readonly endedAt: number
    readonly workers?: number
}

/** A run that did not exit by itself names why: its deadline as ETIMEDOUT, a capture that was not whole as CLI_TOOL_INCOMPLETE. */
export const childResult = (ran: RunResult): ChildResult => ({
    status: ran.exitCode,
    signal: null,
    stdout: ran.stdout,
    stderr: ran.stderr,
    state: ran.state,
    endedAt: Date.parse(ran.endedAt),
    ...(ran.startedAt === null ? {} : { startedAt: Date.parse(ran.startedAt) }),
    ...(ran.peakMb === null ? {} : { peakMb: ran.peakMb }),
    ...(ran.workers === undefined ? {} : { workers: ran.workers }),
    ...(ran.state !== "passed" && ran.exitCode === null
        ? { error: ran.reason === TIMED_OUT ? Object.assign(new Error("child deadline reached"), { code: "ETIMEDOUT" }) : Object.assign(new Error(ran.reason ?? "the run did not complete"), { code: "CLI_TOOL_INCOMPLETE" }) }
        : {}),
})

/** Whether a node tool @starci/hfs runs rewrites sources: `--fix` in its own arguments, or in the check's (ESLint's list runner reads it from its job file). */
const fixes = (args: readonly string[], check: readonly string[] = process.argv): boolean => args.includes("--fix") || check.includes("--fix")

/** The HFS child execution port: each Node tool of a check goes through the one door (shared/heavy) with its kind, on its own; `app check` reserves its coordinator separately. */
export const hfsNodeRunner = (door = runHeavy): HeavyNodeRun => async (request: NodeRequest) => {
    const flag = request.kind === "tsc" ? request.args.findIndex((arg) => arg === "-p" || arg === "--project") : -1
    const project = flag < 0 ? undefined : request.args[flag + 1]
    // The packages lint uses the root ESLint config, but it does not lint the app sides again.
    const packages = request.kind === "eslint" && request.args.at(-1) === "packages" && request.args.includes("--max-warnings=0")
    return childResult(
        await door({
            kind: request.kind,
            label: request.label,
            cwd: request.cwd,
            argv: [process.execPath, ...request.args],
            baseEnv: request.env ?? process.env,
            env: { NODE_OPTIONS: request.env?.NODE_OPTIONS ?? (request.env === undefined ? process.env.NODE_OPTIONS ?? "" : "") },
            cacheMode: request.cacheMode ?? "unknown",
            maxOutputBytes: request.maxBuffer,
            timeoutMs: request.timeoutMs,
            workers: request.workers,
            // A fixing run rewrites sources at its end: a stop then could leave one half written.
            restartable: request.restartable ?? !fixes(request.args),
            ...(packages ? { workloadDir: resolve(request.cwd, "packages") } : {}),
            ...(project?.endsWith(".json") ? { workloadDir: dirname(resolve(request.cwd, project)) } : {}),
        }),
    )
}

/** Size the real app check before admission. A launcher waiting for its heap-sized replacement holds no check reservation. */
export const prepareAppCheck = (cwd: string, argv: readonly string[], write: (text: string) => void): { parentMb: number } | { exitCode: number } | undefined => {
    const rules = heavyRules()
    const plan = planMemory(measureScope(appRootOf(cwd)), rules)
    if (plan === null) return undefined
    if (!needsReexec(plan)) {
        process.env[MEMORY_PLAN_ENV] = JSON.stringify(plan)
        if (argv.includes("--explain")) write(formatPlan(plan, rules, availableParallelism()).join("\n") + "\n")
        return { parentMb: plan.parentMb }
    }
    const kept = (process.env.NODE_OPTIONS ?? "").replaceAll(/--max-old-space-size=\d+/g, "").trim()
    const flags = process.execArgv.filter((flag) => !flag.startsWith("--max-old-space-size"))
    const run = spawnSync(process.execPath, [`--max-old-space-size=${String(plan.parentMb)}`, ...flags, ...process.argv.slice(1)], {
        stdio: "inherit",
        env: { ...process.env, [parentKey]: allocation.getStore() ?? process.env[parentKey], [MEMORY_REEXEC_ENV]: String(process.pid), NODE_OPTIONS: kept },
    })
    return { exitCode: run.status ?? 1 }
}

/**
 * The runner of the dev verbs' heavy commands (`starci app stack up`: `npm ci`, a compose build or up), of an app check's CI-parity steps and Sonar scan and of the
 * rows `starci app release gate` still runs itself: one run of the one door per command, without a shell. A `build` @starci/hfs asks for is an app's own build
 * (`appBuild`, the heaviest), never the package build the CLI's own `build` kind is. These are the app's commands: what a stop part way leaves the harness cannot
 * vouch for, so none is smoked.
 */
export const hfsCommandRunner = (door = runHeavy): HeavyCommandRun => async (request: Parameters<HeavyCommandRun>[0]) =>
    childResult(
        await door({
            kind: request.kind === "build" ? "appBuild" : request.kind,
            label: request.label,
            cwd: request.cwd,
            argv: request.argv,
            baseEnv: request.env,
            env: { NODE_OPTIONS: request.env.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? "" },
            workerFlags: "script",
            restartable: false,
        }),
    )

/** Sets on this process what @starci/hfs reads from its environment: the limits of .config/heavy.yaml and what a branch profile may lower (policy/loosening.yaml). */
export const applyHfsEnv = (context: Pick<VerbContext, "treeRoot">): void => {
    const policy = loadPolicy(context.treeRoot)
    Object.assign(process.env, hfsLimitsEnv(heavyRules()), {
        STARCI_PROFILE_BRANCHES: policy.loosening.branchProfiles.branches.join(","),
        STARCI_PROFILE_GATES: policy.loosening.branchProfiles.gates.join(","),
        STARCI_OPTIONAL_GATES: policy.loosening.optionalGates.gates.join(","),
    })
}

/**
 * Runs `starci app <verb>` in @starci/hfs, in-process, in the verb's working directory. Its stderr (an app check's progress) streams
 * as it prints it in either mode; in human mode its stdout streams too and the CLI adds nothing, and under `--json` the CLI passes
 * `--json` to a verb that `printsJson` and carries what it printed in the one envelope on stdout. The CLI passes its own version as `harness`: it is the starci-harness an app is judged and scaffolded at,
 * never a pin bundled in @starci/hfs. The exit code is @starci/hfs's (0 clean, 1 findings or red, 2 refusal or usage, 3 an unarmed mutation).
 * `stdin`, when given, replaces the process stdin of a verb that reads one (`app secret set`): what it returns stays in memory
 * and reaches @starci/hfs alone. `extra` adds the role of HfsHarness. The limits of .config/heavy.yaml @starci/hfs reads from its
 * environment (`hfsLimitsEnv`: the ESLint heap, the boot proof's budget) and the branch profile policy are set on this process
 * first, so the children it spawns inherit them.
 */
export const runHfs = async (context: VerbContext, verb: HfsVerb, argv: readonly string[], printsJson: boolean, stdin?: () => string, extra: HfsHarness = {}): Promise<VerbResult<HfsRunData>> => {
    const full = context.json && printsJson ? [...argv, "--json"] : [...argv]
    // A CLI that is not the app's pinned starci-harness judges with another version's templates and rules: say so, and refuse the writes it would make (HFS_CLI_HFS_SKEW).
    const skew = runSkew(verb, appRootOf(context.cwd))
    if (skew !== null) {
        process.stderr.write(`${skew.message}\n`)
        if (writes(verb, argv) && process.env[ALLOW_SKEW_ENV] !== "1") {
            process.stderr.write(`starci app ${verb}: refused; ${ALLOW_SKEW_ENV}=1 runs it anyway\n`)
            return { data: { verb, argv: full, exitCode: 2, output: null, stderr: skew.message, skew }, message: "", exitCode: 2 }
        }
    }
    let stdout = ""
    let stderr = ""
    // What an app's branch profile may lower (policy/loosening.yaml branchProfiles, after the
    // app's own overlay narrowed it), which @starci/hfs reads from its environment.
    applyHfsEnv(context)
    const { hostIdentity = hostAgeIdentity(context.cwd), ...more } = extra
    const harness = { version: packageVersion(), ...more }
    const runHeavyNode = hfsNodeRunner()
    const stackIo = { heavy: hfsCommandRunner() }
    const io = context.json
        ? { cwd: context.cwd, harness, stdin, hostIdentity, runHeavyNode, stackIo, stdout: (text: string) => { stdout += text }, stderr: (text: string) => { stderr += text; process.stderr.write(text) } }
        : { cwd: context.cwd, harness, stdin, hostIdentity, runHeavyNode, stackIo, stdout: (text: string) => { process.stdout.write(text) }, stderr: (text: string) => { process.stderr.write(text) } }
    const { main } = await import("@starci/hfs")
    const exitCode = await main([verb, ...full], io)
    const data: HfsRunData = { verb, argv: full, exitCode, output: context.json ? parsed(stdout.trim()) : null, stderr, ...(skew === null ? {} : { skew }) }
    return { data, message: "", exitCode }
}
