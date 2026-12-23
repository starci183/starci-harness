import { existsSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { readManifest } from "../../core/deps/packages.js"
import { laneIfAny } from "../../core/slot/holder.js"
import { assertNotRemoving } from "../../core/worktree/remove-lock.js"
import { installTarget } from "../../core/dependencies/install-guard.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { run } from "../../shared/heavy/index.js"
import type { Kind, RunRequest, RunResult } from "../../shared/heavy/index.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { isServer } from "../../core/resources/server-booking.js"
import { assertSmokeable, resolveKind, scriptKind, toolKind, writesSources } from "./kind.js"
import { outcomeOf, passThrough, timeoutMsOf } from "../../shared/outcome.js"
import type { CommandOutcome } from "../../shared/outcome.js"

/** The flags `run` and `exec` share. */
export const SHARED = {
    kind: { kind: "string", summary: "what the command is, when it does not say so itself: tsc, eslint, test, build, appBuild, install or uat" },
    smoke: { kind: "boolean", summary: "only measure its memory: it is stopped at the smoke limit, exits 4 and is never a pass (tsc, eslint, test and build only)" },
    timeout: { kind: "string", summary: "seconds from its start before it is stopped" },
} as const

/** The values of those flags, as the verb parsed them. */
interface SharedFlags {
    readonly kind: string | undefined
    readonly smoke: boolean
    readonly timeout: string | undefined
}

/** What a caller of the core functions (`npmRun`, `npmExec`) gives beside the command itself. */
export interface NpmCall {
    readonly cwd: string
    /** Needed when the command does not say its own kind. */
    readonly kind?: string | undefined
    readonly smoke?: boolean | undefined
    readonly timeoutMs?: number | undefined
    readonly env?: Readonly<Record<string, string>> | undefined
    readonly maxOutputBytes?: number | undefined
    /** The caller's own knowledge of whether the command may be stopped part way and run again; without it the command's words decide (`mayRestart`). */
    readonly restartable?: boolean | undefined
    /** The words that key the figure, when the program's name alone does not tell two jobs apart. Never an argument that may hold a secret. */
    readonly label?: string | undefined
    readonly lane?: string | undefined
    /** Gets the output as it arrives; without it nothing is shown and the result alone holds it. */
    readonly onOutput?: RunRequest["onOutput"]
}

/** The call a verb's flags make. */
export const callOf = (context: VerbContext, flags: SharedFlags): NpmCall => ({ cwd: context.cwd, kind: flags.kind, smoke: flags.smoke, timeoutMs: timeoutMsOf(flags.timeout), ...passThrough(context) })

/** A finished command, with the words and the kind it ran under. */
export type NpmResult = RunResult & Pick<RunRequest, "label" | "kind">

/**
 * The request for `argv`. `certain` is the kind the command itself states, `text` all that says whether it writes sources. Refuses NPM_ARGUMENT_NEWLINE: npm hands
 * every other character over as it is, but on Windows it drops all that follows a line break; `node` is started directly and takes any.
 */
const request = (call: NpmCall, words: string, certain: Kind | undefined, argv: readonly string[], text: string): RunRequest => {
    if (argv[0] !== "node" && argv.some((word) => /[\r\n]/u.test(word))) throw new Refusal("NPM_ARGUMENT_NEWLINE", "an argument holds a line break, which npm cannot hand over whole: put the text in a file and name the file")
    const kind = resolveKind(certain, call.kind, words)
    const smokeOnly = call.smoke === true
    if (smokeOnly) assertSmokeable(kind, words)
    const { cwd, timeoutMs, env, maxOutputBytes, lane, onOutput } = call
    const server = isServer(argv)
    return {
        kind, label: call.label ?? words, cwd, argv, lane, timeoutMs, env, maxOutputBytes, onOutput, smokeOnly,
        restartable: smokeOnly || (call.restartable ?? mayRestart(certain, text)),
        workerFlags: argv[0] === "npm" ? "none" : "argv",
        ...(server ? { server } : {}),
    }
}

/** The scripts of the package `cwd` lies in: the nearest package.json at or above it, as npm finds it. */
const scriptsOf = (cwd: string): Readonly<Record<string, string>> => {
    for (let at = cwd; ; at = dirname(at)) {
        if (existsSync(join(at, "package.json"))) return readManifest(join(at, "package.json")).scripts ?? {}
        if (dirname(at) === at) throw new Refusal("NPM_NO_MANIFEST", `no package.json in ${cwd} or above it: name the folder of the package with --cwd`)
    }
}

/** The text of a script with what npm runs around it (`pre`, `post`) and the scripts it calls by `npm run`, each once. */
const scriptText = (scripts: Readonly<Record<string, string>>, script: string, seen = new Set<string>()): string => {
    if (seen.has(script)) return ""
    seen.add(script)
    const own = [`pre${script}`, script, `post${script}`].map((name) => (Object.hasOwn(scripts, name) ? scripts[name] : "")).join("\n")
    const called = [...own.matchAll(/\bnpm\s+(?:run|run-script)\s+([\w:.-]+)/gu)].map((match) => scriptText(scripts, match[1] ?? "", seen))
    return [own, ...called].join("\n")
}

/**
 * Whether the pool may stop the command part way to measure it and run it again: only when its own name says what it is and nothing in it writes sources. An
 * unmeasured command that may not be stopped books its kind's cap. A `--smoke` is the caller's own word that it may.
 */
const mayRestart = (certain: Kind | undefined, text: string): boolean => certain !== undefined && !writesSources(text)

/** `npm run <script> -- <args>` as a request; refuses NPM_SCRIPT_UNKNOWN before anything queues. */
export const scriptRequest = (call: NpmCall, script: string, args: readonly string[]): RunRequest => {
    const scripts = scriptsOf(call.cwd)
    if (!Object.hasOwn(scripts, script)) throw new Refusal("NPM_SCRIPT_UNKNOWN", `the package at ${call.cwd} has no script "${script}"; it has ${Object.keys(scripts).join(", ") || "none"}`)
    return request(call, `npm run ${script}`, scriptKind(script), ["npm", "run", script, ...(args.length === 0 ? [] : ["--", ...args])], `${scriptText(scripts, script)}\n${args.join(" ")}`)
}

/** The command as the package manager it is, when `node` is only what starts npm's own script. */
const unwrapped = (command: readonly string[]): readonly string[] => (command[0] === "node" && /(?:^|[\\/])np[mx]-cli\.js$/u.test(command[1] ?? "") ? ["npm", ...command.slice(2)] : command)

/**
 * A program as a request: `node <file>` on this Node itself, any other by `npx --no-install`, so it is one the install already holds and never one fetched to run. A
 * package manager's install is refused, since only `npm ci` and `npm install` keep another checkout's packages safe.
 */
export const execRequest = (call: NpmCall, command: readonly string[]): RunRequest => {
    const [tool, file] = command
    if (tool === undefined || tool.startsWith("-")) throw new UsageError("name the program after --: starci npm exec -- eslint .")
    if (tool === "node" && (file === undefined || file.startsWith("-"))) throw new UsageError("name the file node runs: starci npm exec --kind <kind> -- node <file>")
    if (installTarget(unwrapped(command), call.cwd) !== undefined) throw new Refusal("NPM_EXEC_INSTALL", `${command.slice(0, 2).join(" ")} changes node_modules: run starci npm ci or starci npm install <package>`)
    const words = tool === "node" ? `npm exec node ${basename(file ?? "")}` : `npm exec ${tool}`
    return request(call, words, toolKind(command), tool === "node" ? command : ["npx", "--no-install", "--", ...command], command.join(" "))
}

/** Runs a request for the caller's lane and returns what it came to, output included; it prints nothing. `door` is the one door for heavy work, or a spec's own. */
export const perform = async (asked: RunRequest, door: typeof run = run): Promise<NpmResult> => {
    assertNotRemoving(asked.cwd)
    const result = await door({ ...asked, lane: asked.lane ?? (await laneIfAny(asked.cwd)) })
    return { ...result, label: asked.label, kind: asked.kind }
}

/** What the verb answers for a finished command. */
export const answer = (context: VerbContext, result: NpmResult, smoke: boolean): VerbResult<CommandOutcome> => outcomeOf(context, result.label, result.kind, result, smoke)
