import { residentClient, warmFiles, workerChannel } from "./check-daemon.js"
import { allocation, parentKey } from "../allocation.js"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname, join, resolve } from "node:path"
import { Refusal } from "../errors.js"
import { hfsLimitsEnv } from "../heavy/child.js"
import { heavyRules } from "../heavy/host.js"
import { appRootOf, formatPlan, MEMORY_PLAN_ENV, MEMORY_REEXEC_ENV, measureScope, needsReexec, planMemory } from "../heavy/memory-plan.js"
import { run as runHeavy, TIMED_OUT, type RunResult, type State } from "../heavy/index.js"
import { orchestrate } from "../orchestrate/index.js"
import type { Orchestrate } from "@starci/hfs/runtime/scripts/api/node/plan.mjs"
import type { HeavyCommandRun } from "@starci/hfs"
import { loadPolicy } from "../config/policy.js"
import { hostAgeIdentity } from "../config/secret-env.js"
import type { FlagSpec, VerbContext, VerbResult } from "../verb.js"
import { packageVersion } from "../cli-package.js"
import { runSkew } from "./skew.js"

/** The `starci app` verbs @starci/hfs implements; each is one verb file of this folder. */
export type HfsVerb = "add" | "artifact" | "remove" | "check" | "ci" | "coverage" | "audit" | "uiaudit" | "shape" | "draw" | "gallery" | "data" | "db" | "desktop" | "emit" | "release" | "scaffold" | "secret" | "slot" | "stack" | "stacks" | "world"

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

/** Identify a single source-only worker request. HFS still parses and validates every argument. */
export function fileEngine(args: readonly string[]): "hfs" | "lint" | undefined {
    let gate: "hfs" | "lint" | undefined
    let files = false
    for (let i = 0; i < args.length; i++) {
        const token = args[i] ?? ""
        const at = token.indexOf("=")
        const flag = at < 0 ? token : token.slice(0, at)
        if (flag !== "--gate" && flag !== "--files") return undefined
        const value = at < 0 ? args[++i] : token.slice(at + 1)
        if (!value || value.startsWith("-")) return undefined
        if (flag === "--gate") {
            if (gate || (value !== "hfs" && value !== "lint")) return undefined
            gate = value
        } else {
            if (!value.split(",").every(file => /\.[cm]?[jt]sx?$/u.test(file))) return undefined
            files = true
        }
    }
    return files ? gate : undefined
}

/** Whether HFS can use a local diagnostic worker. */
export const usesResidentCheck = (args: readonly string[]): boolean =>
    indexesOf(args, "files").length > 0 || argSet(args, "compute-diff")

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

/** A run that did not exit by itself names why: its deadline as ETIMEDOUT, which is a verdict and no interruption, a capture that was not whole as CLI_TOOL_INCOMPLETE. */
export const childResult = (ran: RunResult): ChildResult => ({
    status: ran.exitCode,
    signal: null,
    stdout: ran.stdout,
    stderr: ran.stderr,
    state: ran.reason === TIMED_OUT ? "failed" : ran.state,
    endedAt: Date.parse(ran.endedAt),
    ...(ran.startedAt === null ? {} : { startedAt: Date.parse(ran.startedAt) }),
    ...(ran.peakMb === null ? {} : { peakMb: ran.peakMb }),
    ...(ran.workers === undefined ? {} : { workers: ran.workers }),
    ...(ran.state !== "passed" && ran.exitCode === null
        ? { error: ran.reason === TIMED_OUT ? Object.assign(new Error("child deadline reached"), { code: "ETIMEDOUT" }) : Object.assign(new Error(ran.reason ?? "the run did not complete"), { code: "CLI_TOOL_INCOMPLETE" }) }
        : {}),
})

/**
 * Runs the plan a verb of @starci/hfs hands over (`app check`, `app emit`): every step is a command of this CLI or a judge of that package, under one row of the ledger. The package
 * names what must run and judges what comes back; it starts nothing itself.
 */
const planOrchestrator = (context: VerbContext, verb: HfsVerb): Orchestrate => (steps) => orchestrate(steps, { call: context.call, label: `app ${verb}`, cwd: context.cwd, kind: "check" })

/** Size the real app check before admission. A launcher waiting for its heap-sized replacement holds no check reservation. */
export const prepareAppCheck = (cwd: string, argv: readonly string[], write: (text: string) => void, client = false): { parentMb: number } | { exitCode: number } => {
    const rules = heavyRules()
    // An admitted worker owns the graph or TypeScript program. Its client holds no
    // source program or coverage records. Cold and whole checks retain the full plan.
    const scope = client ? { coverageMb: 0, recordMb: 0, largestMb: 0 } : measureScope(appRootOf(cwd))
    const plan = planMemory(scope, rules)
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
 * The runner of the dev verbs' heavy commands (`starci app stack up`: `npm ci`, a compose build or up) and of the
 * rows `starci app check --release` still runs itself: one run of the one door per command, without a shell. A `build` @starci/hfs asks for is an app's own build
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

/** Sets on this process what @starci/hfs reads from its environment: the limits of .config/heavy.yaml and what a branch profile may lower (contexts/lane/data/loosening.yaml). */
export const applyHfsEnv = (): void => {
    // Only the exception lists vary by checkout. Neither list is handed to HFS.
    const policy = loadPolicy()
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
    // A CLI that is not the app's pinned starci-harness judges with another version's templates and rules, so it does not judge at all (HFS_CLI_HFS_SKEW).
    const skew = runSkew(verb, appRootOf(context.cwd))
    if (skew !== null) throw new Refusal(skew.code, skew.message)
    let stdout = ""
    let stderr = ""
    // What an app's branch profile may lower (contexts/lane/data/loosening.yaml branchProfiles, after the
    // app's own overlay narrowed it), which @starci/hfs reads from its environment.
    applyHfsEnv()
    const { hostIdentity = hostAgeIdentity(context.cwd), ...more } = extra
    const harness = { version: packageVersion(), ...more }
    const stackIo = { heavy: hfsCommandRunner() }
    const io = context.json
        ? { cwd: context.cwd, harness, stdin, hostIdentity, orchestrate: planOrchestrator(context, verb), stackIo, stdout: (text: string) => { stdout += text }, stderr: (text: string) => { stderr += text; process.stderr.write(text) } }
        : { cwd: context.cwd, harness, stdin, hostIdentity, orchestrate: planOrchestrator(context, verb), stackIo, stdout: (text: string) => { process.stdout.write(text) }, stderr: (text: string) => { process.stderr.write(text) } }
    const gate = verb === "check" ? fileEngine(argv) : undefined
    if (gate && existsSync(workerChannel(context.cwd, gate))) {
        const files = indexesOf(argv, "files").flatMap(at => (argv[at]?.startsWith("--files=") ? argv[at].slice(8) : argv[at + 1] ?? "").split(","))
        let answer: Awaited<ReturnType<typeof warmFiles>>
        const [step] = await io.orchestrate([{ id: "file diagnostics", judge: async () => {
            answer = await warmFiles(context.cwd, gate, files, context.json)
        } }])
        if (step?.state !== "passed") throw new Error(step?.reason ?? "File diagnostics interrupted")
        if (answer) {
            io.stdout(answer.stdout)
            io.stderr(answer.stderr)
            const data: HfsRunData = { verb, argv: full, exitCode: answer.exitCode, output: context.json ? parsed(stdout.trim()) : null, stderr }
            return { data, message: "", exitCode: answer.exitCode }
        }
    }
    const { main, residentCheck } = await import("@starci/hfs")
    const resident = verb === "check" && typeof residentCheck === "function" && usesResidentCheck(full)
        ? residentClient(context.cwd) : undefined
    const exitCode = await main([verb, ...full], { ...io, resident })
    const data: HfsRunData = { verb, argv: full, exitCode, output: context.json ? parsed(stdout.trim()) : null, stderr }
    return { data, message: "", exitCode }
}

/** The app root above `cwd`: the nearest folder holding hfs.json and .starcistacks/application-stacks.yaml. */
export const appRootAbove = (cwd: string): string => {
    let dir = resolve(cwd)
    for (;;) {
        if (existsSync(join(dir, "hfs.json")) && existsSync(join(dir, ".starcistacks", "application-stacks.yaml"))) return dir
        const parent = dirname(dir)
        if (parent === dir) throw new Refusal("APP_NOT_FOUND", `${cwd} is in no app (no hfs.json with .starcistacks/application-stacks.yaml above it)`)
        dir = parent
    }
}

/** The sealed members of one app: one opened as its values, one sealed again with its own recipients. */
export interface AppStore {
    readonly open: (file: string) => Readonly<Record<string, string>>
    readonly seal: (file: string, values: Readonly<Record<string, string>>) => void
}

/** The app's sealed store: opens and re-seals a member with the identity and the recipients `starci app secret` uses (the member's own recipients). */
export const appStore = async (root: string): Promise<AppStore> => {
    const { defaultSops } = await import("@starci/hfs/runtime/scripts/hfs/secret-sops.mjs")
    const { readMap, writeSecret } = await import("@starci/hfs/runtime/scripts/hfs/secret-store.mjs")
    const { envelopeOf } = await import("@starci/hfs/runtime/scripts/hfs/secret-document.mjs")
    const sops = (): unknown => defaultSops(process.env, root, process.platform, undefined, hostAgeIdentity(root))
    return {
        open: (file) => readMap(file, sops()),
        seal: (file, values) => {
            writeSecret({ file, values: { ...values }, age: [...envelopeOf(readFileSync(file, "utf8")).recipients], sops: sops() })
        },
    }
}
