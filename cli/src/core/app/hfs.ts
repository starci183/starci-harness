import { allocation, parentKey } from "../../shared/allocation.js"
import { spawnSync } from "node:child_process"
import { basename, dirname, resolve } from "node:path"
import { availableParallelism } from "node:os"
import { heavyRoomMb, hfsLimitsEnv, loadHeavyRules, programOf, testWorkerArgs, withHeavySlot, withOomNote, type Held } from "../resources/heavy.js"
import { type Scope, appRootOf, formatPlan, MEMORY_PLAN_ENV, MEMORY_REEXEC_ENV, measureScope, needsReexec, planMemory } from "../resources/memory-plan.js"
import { captureCommand } from "../../shared/exec.js"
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

/** What the CLI reads of a node child request beyond the shape of the installed @starci/hfs: what @starci/hfs 6.2 names. */
type NodeRequest = HeavyNodeRequest & {
    readonly cacheMode?: "cache" | "no-cache" | undefined
    readonly files?: number | undefined
    readonly workers?: number | undefined
    readonly onAdmit?: ((admitted: { readonly workers?: number | undefined; readonly heapMb?: number | undefined }) => void) | undefined
}

/**
 * The HFS child execution port: admission and worker limits apply to each actual Node tool, each child admitted by the governor on its own (`app check`
 * reserves its coordinator separately). A request that names the number of files it judges (`files`) has its kind's liveness budget scaled with it
 * (`heavyTimeoutMinutes`); one that names `workers` caps a test run's workers at them. Each runs under its heap cap, a test run with the workers the RAM
 * free at its admission holds (`withHeavySlot`); `onAdmit` is told what it was admitted with, and the answer carries the tree's measured RAM peak (`peakProbe`).
 */
/** Whether a node tool @starci/hfs runs rewrites sources: `--fix` in its own arguments, or in the check's (ESLint's list runner reads it from its job file). */
const fixes = (args: readonly string[], check: readonly string[] = process.argv): boolean => args.includes("--fix") || check.includes("--fix")

export const hfsNodeRunner = (admit = withHeavySlot, capture = captureCommand): HeavyNodeRun => async (request: NodeRequest) => {
    let peakMb: number | undefined
    const flag = request.kind === "tsc" ? request.args.findIndex((arg) => arg === "-p" || arg === "--project") : -1
    const project = flag < 0 ? undefined : request.args[flag + 1]
    // The packages lint uses the root ESLint config, but it does not lint the app sides again.
    const packages = request.kind === "eslint" && request.args.at(-1) === "packages" && request.args.includes("--max-warnings=0")
    const ran = await admit(
        request.kind,
        request.label,
        request.cwd,
        {
            ...(packages ? { workloadDir: resolve(request.cwd, "packages") } : {}),
            ...(project?.endsWith(".json") ? { workloadDir: dirname(resolve(request.cwd, project)) } : {}),
            cacheMode: request.cacheMode ?? (["eslint", "tsc", "test"].includes(request.kind) ? "unknown" : "no-cache"),
            baseEnv: request.env ?? process.env,
            onPeakMb: (mb) => { peakMb = mb },
            env: { NODE_OPTIONS: request.env?.NODE_OPTIONS ?? (request.env === undefined ? process.env.NODE_OPTIONS ?? "" : "") },
            captureBytes: request.maxBuffer,
            ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
            ...(request.files === undefined ? {} : { files: request.files }),
            ...(request.workers === undefined ? {} : { workers: request.workers }),
            // A fixing run (`app check --fix`, a linter given --fix) rewrites sources at its end: a stop then could leave one half written, so it is never probed.
            ...(fixes(request.args) ? { restartable: false } : {}),
        },
        async (held) => {
            request.onAdmit?.({ workers: held.test?.workers, heapMb: held.heapMb })
            const argv = [process.execPath, ...request.args]
            const run = withOomNote(await capture(request.kind === "test" && !argv.includes("--runInBand") ? testWorkerArgs(argv, held) : argv, request.cwd, held.options), held)
            return {
                status: run.timedOut ? null : run.exitCode,
                signal: null,
                stdout: run.stdout,
                stderr: run.stderr,
                ...(run.timedOut ? { error: Object.assign(new Error("child deadline reached"), { code: "ETIMEDOUT" }) } : {}),
            }
        },
    )
    return peakMb === undefined ? ran : { ...ran, peakMb }
}

/** Size the real app check before admission. A launcher waiting for its heap-sized replacement holds no check reservation. */
export const prepareAppCheck = (cwd: string, argv: readonly string[], write: (text: string) => void): { parentMb: number; source: Scope["source"] } | { exitCode: number } | undefined => {
    const rules = loadHeavyRules()
    const plan = planMemory(measureScope(appRootOf(cwd)), rules)
    if (plan === null) return undefined
    if (!needsReexec(plan)) {
        process.env[MEMORY_PLAN_ENV] = JSON.stringify(plan)
        if (argv.includes("--explain")) write(formatPlan(plan, rules, availableParallelism()).join("\n") + "\n")
        return { parentMb: plan.parentMb, source: plan.scope.source }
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
 * The argv of a governed test command with the workers its slot was sized to: a jest or vitest named in it gets `--maxWorkers` and, for jest, `--workerIdleMemoryLimit`
 * (`testWorkerArgs`); an `npm run <script>` (a release gate's `test:integration`, wrapped in `cmd.exe /c` on Windows) has them handed to its script after `--`,
 * each unless the argv sets it already. Any other argv is returned as it is: its NODE_OPTIONS still carry the parent's heap and the worker heap preload.
 */
export const sizedTestArgv = (argv: readonly string[], held: Held): readonly string[] => {
    const named = testWorkerArgs(argv, held)
    const sizing = held.test
    const script = argv.findIndex((part, at) => /^npm(?:\.cmd)?$/.test(basename(part)) && argv[at + 1] === "run")
    if (named !== argv || sizing === undefined || script < 0) return named
    const sets = (flag: string): boolean => argv.slice(script).some((part) => part.startsWith(flag))
    const flags = [...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(sizing.workers)}`]), ...(sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`])]
    return flags.length === 0 ? argv : [...argv, ...(argv.slice(script).includes("--") ? [] : ["--"]), ...flags]
}

/**
 * The governed runner of the dev verbs' heavy commands (`starci app stack up`: `npm ci`, a compose build or up), of an app check's CI-parity steps and
 * Sonar scan and of the rows `starci app release gate` still runs itself (a `test` kind is sized, `sizedTestArgv`): one row of the host-wide semaphore per command, run without a shell, the result handed back as the spawn seam's shape with the tree's
 * measured RAM peak; `onAdmit`, when the request names one, is told once it was admitted. A `build` @starci/hfs asks for is an app's own build, governed
 * as `appBuild` (its weight is the heaviest), never as the package build the CLI's own `build` kind is.
 */
export const hfsCommandRunner = (admit = withHeavySlot, capture = captureCommand): HeavyCommandRun => async (request: Parameters<HeavyCommandRun>[0] & { readonly onAdmit?: ((admitted: { readonly heapMb?: number | undefined }) => void) | undefined }) => {
    let peakMb: number | undefined
    // The app's own commands (its stack's installs and compose, a release gate's world suites, its CI-parity steps): what a stop part way leaves, the harness
    // cannot vouch for, so none is probed.
    const ran = await admit(request.kind === "build" ? "appBuild" : request.kind, request.label, request.cwd, { program: programOf(request.argv), restartable: false, baseEnv: request.env, env: { NODE_OPTIONS: request.env.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? "" }, onPeakMb: (mb) => { peakMb = mb } }, async (held) => {
        request.onAdmit?.({ heapMb: held.heapMb })
        const run = withOomNote(await capture(request.kind === "test" ? sizedTestArgv(request.argv, held) : request.argv, request.cwd, held.options), held)
        return {
            status: run.timedOut ? null : run.exitCode,
            stdout: run.stdout,
            stderr: run.stderr,
            ...(run.timedOut ? { error: Object.assign(new Error("child deadline reached"), { code: "ETIMEDOUT" }) } : {}),
        }
    })
    return peakMb === undefined ? ran : { ...ran, peakMb }
}

/** Sets on this process what @starci/hfs reads from its environment: the limits of .config/liveness.yaml and what a branch profile may lower (policy/loosening.yaml). */
export const applyHfsEnv = (context: Pick<VerbContext, "treeRoot">): void => {
    const policy = loadPolicy(context.treeRoot)
    Object.assign(process.env, hfsLimitsEnv(), {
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
 * and reaches @starci/hfs alone. `extra` adds the role of HfsHarness. The limits of .config/liveness.yaml @starci/hfs reads from its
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
    const heavyRoom = (): number => heavyRoomMb()
    const io = context.json
        ? { cwd: context.cwd, harness, stdin, hostIdentity, runHeavyNode, heavyRoom, stackIo, stdout: (text: string) => { stdout += text }, stderr: (text: string) => { stderr += text; process.stderr.write(text) } }
        : { cwd: context.cwd, harness, stdin, hostIdentity, runHeavyNode, heavyRoom, stackIo, stdout: (text: string) => { process.stdout.write(text) }, stderr: (text: string) => { process.stderr.write(text) } }
    const { main } = await import("@starci/hfs")
    const exitCode = await main([verb, ...full], io)
    const data: HfsRunData = { verb, argv: full, exitCode, output: context.json ? parsed(stdout.trim()) : null, stderr, ...(skew === null ? {} : { skew }) }
    return { data, message: "", exitCode }
}
