import { basename, isAbsolute, relative, resolve, sep } from "node:path"
import { laneIfAny } from "../../shared/lane/holder.js"
import { assertNotRemoving } from "../../shared/worktree/remove-lock.js"
import { installTarget } from "../../shared/packages/install-guard.js"
import { EXIT_USAGE, Refusal, UsageError } from "../../shared/errors.js"
import { run } from "../../shared/heavy/index.js"
import type { Kind, RunRequest, RunResult } from "../../shared/heavy/index.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { isServer } from "../../shared/heavy/server.js"
import { assertSmokeable, resolveKind } from "./kind.js"
import { mayStopPartWay, packageAt, scriptKind, scriptText, toolKind } from "../../shared/packages/script-kind.js"
import { handedOn, outcomeOf } from "../../shared/outcome.js"
import type { CommandOutcome, HandedOn } from "../../shared/outcome.js"

/** The flags `run` and `exec` share. */
export const SHARED = {
    kind: { kind: "string", summary: "what the command is, when it does not say so itself: tsc, eslint, test, build, appBuild, install or uat" },
    smoke: { kind: "boolean", summary: "only measure its memory: it is stopped at the smoke limit, exits 4 and is never a pass (tsc, eslint, test and build only)" },
    timeout: { kind: "string", summary: "seconds it may go without working (no processor time, no output) before it is stopped" },
} as const

/** The values of those flags, as the verb parsed them. */
interface SharedFlags {
    readonly kind: string | undefined
    readonly smoke: boolean
    readonly timeout: string | undefined
}

/** What a caller of the core functions (`npmRun`, `npmExec`) gives beside the command itself. Without `onOutput` nothing is shown and the result alone holds the output. */
export interface NpmCall extends HandedOn {
    readonly cwd: string
    /** Needed when the command does not say its own kind. */
    readonly kind?: string | undefined
    readonly smoke?: boolean | undefined
    /** The caller's own knowledge of whether the command may be stopped part way and run again; without it the command's words decide (`mayRestart`). */
    readonly restartable?: boolean | undefined
    /** The words that key the figure, when the program's name alone does not tell two jobs apart. Never an argument that may hold a secret. */
    readonly label?: string | undefined
    readonly cacheMode?: RunRequest["cacheMode"]
    /** The folder whose sources it judges, in or under `cwd` (`tsc -p <folder>/tsconfig.json`): the pool measures those for its estimate. */
    readonly workloadDir?: string | undefined
    /** The most workers a test run may take. */
    readonly workers?: number | undefined
    readonly lane?: string | undefined
}

/** The call a verb's flags make, over what the orchestrator that called it knows of the command. */
export const callOf = (context: VerbContext, flags: SharedFlags): NpmCall => ({ ...context.step, cwd: context.cwd, kind: flags.kind ?? context.step?.kind, smoke: flags.smoke, ...handedOn(context, flags.timeout) })

/** A finished command, with the words and the kind it ran under. */
export type NpmResult = RunResult & Pick<RunRequest, "label" | "kind">

/** The folder to measure, as an absolute path; refuses RUN_WORKLOAD_OUTSIDE for one that is not in the command's own, whose figure it would then spoil. */
const workloadOf = (cwd: string, folder: string | undefined): string | undefined => {
    if (folder === undefined) return undefined
    const path = resolve(cwd, folder)
    const from = relative(resolve(cwd), path)
    if (from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from)) throw new Refusal("RUN_WORKLOAD_OUTSIDE", `${path} is not in ${cwd}, the folder the command runs in: name a folder the command judges`, EXIT_USAGE)
    return path
}

/**
 * The request for `argv`. `certain` is the kind the command itself states, `text` all that says whether it writes sources. Refuses NPM_ARGUMENT_NEWLINE: npm hands
 * every other character over as it is, but on Windows it drops all that follows a line break; `node` is started directly and takes any.
 */
const request = (call: NpmCall, words: string, certain: Kind | undefined, argv: readonly string[], text: string): RunRequest => {
    if (argv[0] !== "node" && argv.some((word) => /[\r\n]/u.test(word))) throw new Refusal("NPM_ARGUMENT_NEWLINE", "an argument holds a line break, which npm cannot hand over whole: put the text in a file and name the file")
    const kind = resolveKind(certain, call.kind, words)
    const smokeOnly = call.smoke === true
    if (smokeOnly) assertSmokeable(kind, words)
    const { cwd, timeoutMs, env, baseEnv, maxOutputBytes, priority, cacheMode, workers, lane, onOutput } = call
    const server = isServer(argv)
    return {
        kind, label: call.label ?? words, cwd, argv, lane, timeoutMs, env, baseEnv, maxOutputBytes, priority, cacheMode, workers, workloadDir: workloadOf(cwd, call.workloadDir), onOutput, smokeOnly,
        restartable: smokeOnly || (call.restartable ?? mayRestart(certain, text, cwd)),
        workerFlags: argv[0] === "npm" ? "none" : "argv",
        ...(server ? { server } : {}),
    }
}

/** The scripts of the package `cwd` lies in. */
const scriptsOf = (cwd: string): Readonly<Record<string, string>> => {
    const manifest = packageAt(cwd)
    if (manifest === undefined) throw new Refusal("NPM_NO_MANIFEST", `no package.json in ${cwd} or above it: name the folder of the package with --cwd`)
    return manifest.scripts ?? {}
}

/**
 * Whether the pool may stop the command part way to measure it and run it again: only when its own name says what it is and nothing in it leaves work behind. An
 * unmeasured command that may not be stopped books its kind's cap. A `--smoke` is the caller's own word that it may.
 */
const mayRestart = (certain: Kind | undefined, text: string, cwd: string): boolean => certain !== undefined && mayStopPartWay(text, cwd, certain)

/** `npm run <script> -- <args>` as a request; refuses NPM_SCRIPT_UNKNOWN before anything queues. */
export const scriptRequest = (call: NpmCall, script: string, args: readonly string[]): RunRequest => {
    const scripts = scriptsOf(call.cwd)
    if (!Object.hasOwn(scripts, script)) throw new Refusal("NPM_SCRIPT_UNKNOWN", `the package at ${call.cwd} has no script "${script}"; it has ${Object.keys(scripts).join(", ") || "none"}`)
    return request(call, `npm run ${script}`, scriptKind(script), ["npm", "run", script, ...(args.length === 0 ? [] : ["--", ...args])], `${scriptText(scripts, script)}\n${args.join(" ")}`)
}

/** Where `node <options> <file>` names its file, after the options V8 and Node read; -1 when it names none, or is told a program as text. */
const fileAt = (command: readonly string[]): number => {
    const at = command.findIndex((word, index) => index > 0 && !word.startsWith("-"))
    return command.slice(1, Math.max(at, 1)).some((word) => /^(?:-[a-z]*[ep]|--(?:eval|print)(?:=.*)?)$/u.test(word)) ? -1 : at
}

/** The command as the package manager it is, when `node` is only what starts npm's own script. */
const unwrapped = (command: readonly string[]): readonly string[] => {
    const at = command[0] === "node" ? fileAt(command) : -1
    return at !== -1 && /(?:^|[\\/])np[mx]-cli\.js$/u.test(command[at] ?? "") ? ["npm", ...command.slice(at + 1)] : command
}

/**
 * A program as a request: `node <file>` on this Node itself, with the options that stand before the file, any other by `npx --no-install`, so it is one the install already holds and never one fetched to run. A
 * package manager's install is refused, since only `npm ci` and `npm install` keep another checkout's packages safe.
 */
export const execRequest = (call: NpmCall, command: readonly string[]): RunRequest => {
    const [tool] = command
    const file = command[fileAt(command)]
    if (tool === undefined || tool.startsWith("-")) throw new UsageError("name the program after --: starci npm exec -- eslint .")
    if (tool === "node" && toolKind(command) === undefined && file === undefined) throw new UsageError("name the file node runs, or its test runner: starci npm exec --kind <kind> -- node <file>, starci npm exec -- node --test <files>")
    if (installTarget(unwrapped(command), call.cwd) !== undefined) throw new Refusal("NPM_EXEC_INSTALL", `${command.slice(0, 2).join(" ")} changes node_modules: run starci npm ci or starci npm install <package>`)
    const ran = file === undefined || command.indexOf("--test") > 0 && command.indexOf("--test") < command.indexOf(file) ? "--test" : basename(file)
    return request(call, tool === "node" ? `npm exec node ${ran}` : `npm exec ${tool}`, toolKind(command), tool === "node" ? command : ["npx", "--no-install", "--", ...command], command.join(" "))
}

/** Runs a request for the caller's lane and returns what it came to, output included; it prints nothing. `door` is the one door for heavy work, or a spec's own. */
export const perform = async (asked: RunRequest, door: typeof run = run): Promise<NpmResult> => {
    assertNotRemoving(asked.cwd)
    const result = await door({ ...asked, lane: asked.lane ?? (await laneIfAny(asked.cwd)) })
    return { ...result, label: asked.label, kind: asked.kind }
}

/** What the verb answers for a finished command. */
export const answer = (context: VerbContext, result: NpmResult, smoke: boolean): VerbResult<CommandOutcome> => outcomeOf(context, result.label, result.kind, result, smoke)
