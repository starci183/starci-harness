#!/usr/bin/env node
import { callerOf, ownsCwd, profileOf } from "./shared/orchestrate/call.js"
import { forwardedOf, quietProgram, register, splitGlobals, usageOf } from "./shared/command-line.js"
import type { CommandLine } from "./shared/command-line.js"
import { coordinate } from "./shared/heavy/index.js"
import { syncBudgets } from "./shared/heavy/figure.js"
import { connectHeavy, heavyRules, lookAtHost } from "./shared/heavy/host.js"
import type { Kind } from "./shared/heavy/types.js"
import { readHeavyRules } from "./shared/config/runtime-config.js"
import { assertNotRemoving } from "./shared/worktree/remove-lock.js"
import { workerReady } from "./shared/hfs/check-daemon.js"
import { fileEngine, prepareAppCheck } from "./shared/hfs/hfs.js"
import { resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { CommanderError } from "commander"
import type { Command } from "commander"
import type { verbsFor } from "./registry.js"
import { asRefusal, EXIT_USAGE } from "./shared/errors.js"
import { printRefusal, printResult } from "./shared/output.js"
import type { OutputMode } from "./shared/output.js"
import { assertRole } from "./shared/role.js"
import { locateTree } from "./shared/tree.js"
import { hooksReminder } from "./shared/worktree/worktree.js"
import { primeCheckout } from "./shared/git.js"
import type { AnyVerb, VerbContext } from "./shared/verb.js"
import type { CallCommand } from "./shared/orchestrate/index.js"

/** The commands a lane's work starts with: each says in one line when the commits of its checkout are not judged. */
const HOOKS_REMINDED = new Set(["npm run", "npm exec", "lane lock", "app check", "lane gate"])

/** Hook checks and file diagnostics have separate memory histories and do not publish the app's budgets. */
const coordinatorLabel = (key: string, args: readonly string[]): string => {
    if (key === "app check" && args.some((arg) => arg === "--files" || arg.startsWith("--files="))) return "app check --files"
    const hook = key === "app check" ? ["--profile", "--staged", "--ratchet", "--build-tree", "--compute-diff", "--save-baseline", "--cache-status"].find((flag) => args.includes(flag)) : undefined
    return hook === undefined ? key : `${key} ${hook}`
}

/** How long a file check waits for its worker's reading of the host before it starts to read the host itself. */
const PING_MS = 150

/** Whether an `app check` judges the editable tree of a developer: only that one writes learned budgets into the app's own declarations. */
const editableCheck = (args: readonly string[]): boolean => !args.some((arg, i) => ["--staged", "--release", "--push-refs", "--explain", "--dry-run"].includes(arg.split("=")[0] ?? "") || (arg === "--env" && args[i + 1] !== "local") || (arg.startsWith("--env=") && arg !== "--env=local"))

const modeOf = (options: CommandLine["options"]): OutputMode => (options.json === true ? "json" : "human")

/** The kinds that write node_modules, its links or a build into the worktree they run in. */
const WRITES: ReadonlySet<Kind> = new Set<Kind>(["install", "build", "appBuild"])

/** Hands the one door for heavy work what shared/ may not import: this host's rules, and the guard of a worktree `lane remove` is unlinking (shared/worktree/remove-lock.ts). */
const connectHeavyWork = (silent: boolean): void => {
    connectHeavy({
        rules: () => readHeavyRules(),
        guard: (kind, cwd) => { if (WRITES.has(kind)) assertNotRemoving(cwd) },
        silent: () => silent,
    })
}

/** Runs one verb with its flag values: builds its context, calls the handler, prints the envelope and sets the exit code. */
const run = async ({ verb, options, flags }: CommandLine, verbs: readonly AnyVerb[], engine?: "lint" | "hfs", registry?: () => Promise<typeof verbsFor>): Promise<void> => {
    const mode = modeOf(options)
    try {
        // Only the verb the caller typed is checked; what it runs inside is part of that verb.
        assertRole(verb)
        const cwd = resolve(ownsCwd(verb) ? process.cwd() : (options.cwd ?? process.cwd()))
        const location = locateTree(cwd)
        const progress = (line: string): void => {
            if (mode === "human") process.stdout.write(`${line}\n`)
        }
        connectHeavyWork(mode === "json")
        const call: CallCommand = registry === undefined ? callerOf({ cwd, verbs }) : (step) => async () => callerOf({ cwd, verbs: (await registry())(location.tree) })(step)()
        const context: VerbContext = { cwd, tree: location.tree, treeRoot: location.root, verbs, json: mode === "json", progress, call }
        const profile = process.argv.includes("--help") || process.argv.includes("-h") ? undefined : profileOf(verb)
        const key = verb.path.join(" ")
        const label = coordinatorLabel(key, process.argv)
        const ready = engine ? workerReady(cwd, engine) : undefined
        const diagnostic = profile === "check" && label === "app check --files"
        // Admission reads the host: the reading a warm worker sends with its answer, else one of this process, started here
        // while hooks and the memory plan are prepared. The governor still awaits or refreshes it.
        if (diagnostic) void Promise.race([ready, delay(PING_MS, false, { ref: false })]).then(lookAtHost).catch(() => undefined)
        const primed = diagnostic ? primeCheckout(cwd).catch(() => undefined) : undefined
        const reminder = HOOKS_REMINDED.has(key) ? await hooksReminder(cwd) : undefined
        if (reminder !== undefined) process.stderr.write(`${reminder}\n`)
        const check = profile === "check" && key === "app check" && label !== "app check --profile" ? prepareAppCheck(cwd, process.argv, (text) => { if (mode === "human") process.stdout.write(text) }, await ready) : undefined
        if (check && "exitCode" in check) {
            process.exitCode = check.exitCode
            return
        }
        await primed
        // What earlier runs measured is written before this one reads the tree: written after it, the declaration this run judged would be another one and its records would not hold.
        if (profile !== undefined && label === "app check" && editableCheck(process.argv)) syncBudgets(cwd, heavyRules().safetyFactor)
        const perform = (): ReturnType<AnyVerb["run"]> => verb.run(context, flags)
        // What `app check` judges runs in children, which book themselves; this is its own process, until a measured figure says it needs none.
        const ownMb = key === "app check" ? Math.max(heavyRules().checkMb, check?.parentMb ?? 0) : undefined
        const result = await (profile ? coordinate({ kind: profile, label, cwd, ownMb }, perform) : perform())
        printResult(mode, verb.schema, result)
        if (result.exitCode !== undefined) process.exitCode = result.exitCode
    } catch (error: unknown) {
        const refusal = asRefusal(error)
        printRefusal(mode, refusal)
        process.exitCode = refusal.exitCode
    }
}

/** Builds the program for the tree of the working directory; `--cwd` is honoured before the verbs are chosen. */
const buildProgram = (argv: readonly string[], available: typeof verbsFor): { readonly program: Command; readonly verbs: readonly AnyVerb[] } => {
    // Operands after `--` belong to the verb (a uat script's arguments), never to the CLI.
    const ours = argv.includes("--") ? argv.slice(0, argv.indexOf("--")) : argv
    const { options } = splitGlobals(ours)
    const cwd = resolve(options.cwd ?? process.cwd())
    const verbs = available(locateTree(cwd).tree)
    const program = quietProgram().description("the StarCi command line").configureHelp({ showGlobalOptions: true })
    for (const verb of verbs) register(program, verb, verbs, (line) => run(line, verbs))
    return { program, verbs }
}

const main = async (): Promise<void> => {
    const json = process.argv.includes("--json")
    const argv: readonly string[] = process.argv.slice(2)
    // Local operations need only the check handler. A cold check that calls another command loads the registry at that step.
    const { rest } = splitGlobals(argv)
    if (rest[0] === "app" && rest[1] === "check") {
        const { localInputOf } = await import("./command/app/check-run.js")
        if (localInputOf(rest.slice(2)) !== undefined) {
            const engine = fileEngine(rest.slice(2))
            const { appCheckVerb } = await import("./command/app/check.js")
            const only: AnyVerb[] = [{ ...appCheckVerb, run: context => appCheckVerb.run(context, { args: rest.slice(2) }) }]
            const file = forwardedOf(argv, only)
            if (file) return run({ verb: file.verb, options: file.options, flags: { args: file.args } }, only, engine, async () => (await import("./registry.js")).verbsFor)
        }
    }
    const { program, verbs } = buildProgram(argv, (await import("./registry.js")).verbsFor)
    const forwarded = forwardedOf(argv, verbs)
    if (forwarded !== undefined) {
        await run({ verb: forwarded.verb, options: forwarded.options, flags: { args: forwarded.args } }, verbs)
        return
    }
    try {
        await program.parseAsync([...process.argv.slice(0, 2), ...argv])
    } catch (error: unknown) {
        if (error instanceof CommanderError) {
            if (error.code === "commander.helpDisplayed" || error.code === "commander.help" || error.code === "commander.version") return
            printRefusal(json ? "json" : "human", usageOf(error))
            process.exitCode = EXIT_USAGE
            return
        }
        throw error
    }
}

/**
 * The last resort of a failure no verb caught (an error event nobody listens to, a promise nobody awaits): the caller still gets
 * the refusal, as the json envelope under --json, and exit 1, never a silent exit. Printed once; stdout is flushed before exit.
 */
let failed = false
const lastResort = (error: unknown): void => {
    if (failed) return
    failed = true
    const refusal = asRefusal(error)
    const json = process.argv.includes("--json")
    const text = json ? `${JSON.stringify({ schema: "starci/refusal", ok: false, code: refusal.code, message: refusal.message }, null, 2)}
` : `${refusal.code}: ${refusal.message}
`
    const stream = json ? process.stdout : process.stderr
    stream.write(text, () => process.exit(1))
}
process.on("uncaughtException", lastResort)
process.on("unhandledRejection", lastResort)

await main()
