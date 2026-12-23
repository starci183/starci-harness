import { readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureCommand, captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { testWorkerArgs, withHeavySlot } from "../resources/heavy.js"
import type { HeavyKind } from "../resources/heavy.js"
import { loadSlotRules, slotKind, slotRoot, withSlot } from "../resources/slots.js"
import { isServer } from "../resources/server-booking.js"
import { assertNotRemoving } from "../worktree/remove-lock.js"
import { laneHolder, waitSeconds } from "./holder.js"

/** Name the invoked tool, never a package being installed or a word in the tool's arguments. */
const npmTool = (argv: readonly string[]): string | undefined => {
    let at = 1
    if (argv[0] === "npm") {
        if (argv[at] === "--prefix") at += 2
        const subcommand = argv[at++]
        if (subcommand === "run" || subcommand === "run-script") return argv[at]
        if (subcommand === "test") return "test"
        if (subcommand !== "exec") return undefined
    } else if (argv[0] !== "npx") return undefined
    while (["--no-install", "--yes", "-y", "--offline", "--quiet"].includes(argv[at] ?? "")) at++
    if (argv[at] === "--") at++
    const tool = argv[at]
    if ((tool === "next" || tool === "vite") && argv[at + 1] === "build") return "appBuild"
    return tool
}

/** A slot limits concurrent launches. A known command uses its own memory budget inside that slot. */
export const npmWorkload = (argv: readonly string[], fallback: HeavyKind = "build"): HeavyKind | "stylelint" => {
    const tool = npmTool(argv)
    if (tool === "eslint" || tool === "lint") return "eslint"
    if (tool === "stylelint") return "stylelint"
    if (tool === "tsc" || tool === "typecheck") return "tsc"
    if (tool === "jest" || tool === "vitest" || tool === "test") return "test"
    if (tool === "build" || tool === "appBuild") return tool
    return fallback
}

/** The manifest of the package an npm argv runs in (its `--prefix`, else `cwd`), or undefined when it cannot be read. */
const manifestOf = (argv: readonly string[], cwd: string): { readonly scripts: Readonly<Record<string, string>>; readonly world: boolean } | undefined => {
    const dir = argv[0] === "npm" && argv[1] === "--prefix" && argv[2] !== undefined ? resolve(cwd, argv[2]) : cwd
    try {
        const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
        const names = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})]
        return { scripts: manifest.scripts ?? {}, world: names.includes("@starci/test-world") }
    } catch {
        return undefined
    }
}

/** The text of an npm script and of every `npm run` script it names in turn, each once. */
const scriptText = (scripts: Readonly<Record<string, string>>, name: string, seen: Set<string> = new Set()): string => {
    if (seen.has(name)) return ""
    seen.add(name)
    const text = scripts[name] ?? ""
    return [text, ...[...text.matchAll(/npm(?:\.cmd)? run(?:-script)? ([\w:.-]+)/gu)].map((match) => scriptText(scripts, match[1] ?? "", seen))].join("\n")
}

const FIXES = /(?:^|\s)--(?:fix|write)(?=[\s=]|$)/mu
const WORLD_SUITE = /\b(?:integration|e2e|contract)\b/u

/**
 * Whether a governed npm or npx command may be stopped part way and run again (RunOptions `restartable`, a probe of core/resources/heavy.ts): not when it, or
 * the script it runs, rewrites sources (`--fix`, `--write`), nor a test run of a package with a test world (`@starci/test-world`) unless it selects only the
 * unit project, since a world's globalSetup starts containers and migrates databases that a stop leaves behind. Pure but for the manifest it reads.
 */
export const restartableArgv = (argv: readonly string[], cwd: string, kind: HeavyKind): boolean => {
    const manifest = manifestOf(argv, cwd)
    const at = argv[0] === "npm" && argv[1] === "--prefix" ? 3 : 1
    const verb = argv[0] === "npm" ? argv[at] : undefined
    const script = verb === "test" ? "test" : verb === "run" || verb === "run-script" ? argv[at + 1] : undefined
    const text = [argv.join(" "), script === undefined || manifest === undefined ? "" : scriptText(manifest.scripts, script)].join("\n")
    if (FIXES.test(text)) return false
    if (kind !== "test" || manifest?.world !== true) return true
    return !WORLD_SUITE.test(text) && /--selectProjects[ =]unit(?![\w,-])/u.test(text)
}

/** Other programs govern their own heavy children. */
export const runArgv = async (argv: readonly string[], cwd: string, label: string, heavy: HeavyKind | undefined, onSpawn?: (pid: number) => void): Promise<ToolRun> => {
    const [tool, ...args] = argv
    if (tool === undefined) throw new Refusal("CLI_USAGE", "name the command after --: starci slot run <kind> -- <command...>")
    const spawned = onSpawn === undefined ? {} : { onSpawn }
    if (tool === "npm" || tool === "npx") {
        assertNotRemoving(cwd)
        const workload = npmWorkload(argv, heavy)
        const kind = workload === "stylelint" ? "eslint" : workload
        const task = workload === "stylelint" ? "stylelint " + label : label
        const direct = tool === "npx" || args[args[0] === "--prefix" ? 2 : 0] === "exec"
        const serial = argv.includes("--runInBand") || argv.includes("-i")
        const restartable = restartableArgv(argv, cwd, kind) ? {} : { restartable: false }
        const options = kind === "test" && serial ? { ...spawned, ...restartable, workers: 1 } : { ...spawned, ...restartable, ...(isServer(argv) ? { server: true } : {}) }
        const adjustWorkers = kind === "test" && direct && !serial
        return withHeavySlot(kind, task, cwd, options, (held) => captureCommand(adjustWorkers ? testWorkerArgs(argv, held) : argv, cwd, held.options))
    }
    return captureTool(tool === "node" ? process.execPath : tool, args, cwd, spawned)
}

/**
 * `starci slot run <kind> -- <command...>`: take a slot of the kind under the lane's name and this process's pid, run the command,
 * release the slot when it ends, however it ends. A killed run leaves a slot whose pid is gone, which the next take reclaims.
 */
export const slotRunVerb = defineVerb({
    path: ["slot", "run"],
    summary: "run one command while holding a machine-wide slot of a kind (npm ci under npm, a full gate or push under gate): the slot, a row of core.sqlite, records this process's pid and start and the command's own pid as its child, and is released the moment the command ends (its exit, an error or a signal); a run killed outright leaves a row whose pid is dead, reclaimed at the next take or list",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/slot-run",
    flags: {
        kind: { kind: "string", summary: "the slot kind (.config/slots.yaml kinds)", required: true, positional: true },
        command: { kind: "rest", summary: "the command and its arguments, after -- (npm and npx run through the heavy-command governor)", required: true },
        lane: { kind: "string", summary: "the lane that holds it (default: STARCI_LANE, else the branch lane/<lane>)" },
        wait: { kind: "string", summary: "seconds to wait for a free slot before SLOT_BUSY (default: until one frees)" },
        out: { kind: "string", summary: "also write the command's whole output to this file" },
        dir: { kind: "string", summary: "the lanes folder, where foreign slot lock files of older copies are honoured too (default: STARCI_LANES_DIR, else slots.root of .config/slots.yaml, else <harness state>/slots); the slots themselves are rows of core.sqlite, the same from every folder" },
    },
    run: async (context, flags) => {
        const rules = loadSlotRules()
        const root = slotRoot(flags.dir, rules)
        const kind = slotKind(rules, flags.kind)
        const holder = await laneHolder(context.cwd, flags.lane)
        const label = `slot run ${flags.kind}: ${flags.command.join(" ").slice(0, 80)}`
        const outcome = await withSlot(root, rules, flags.kind, holder, { waitSeconds: waitSeconds(flags.wait), say: context.progress }, async (taken) => {
            context.progress(`${flags.kind} slot ${String(taken.n)} held by ${holder} (pid ${String(process.pid)})`)
            // The command's process is recorded on the slot as its child: slot list shows it, slot kill reaches it.
            const run = await runArgv(flags.command, context.cwd, label, kind.heavy, taken.spawned)
            return { taken, run }
        })
        const { run, taken } = outcome
        if (flags.out !== undefined) writeFileSync(resolve(context.cwd, flags.out), `${run.stdout}\n${run.stderr}`)
        for (const text of [run.stdout, run.stderr]) if (text !== "") context.progress(text)
        return {
            data: { kind: flags.kind, n: taken.n, where: taken.where, holder, reclaimed: taken.reclaimed, waitedSeconds: taken.waitedSeconds, exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout.slice(-4000), stderr: run.stderr.slice(-4000) },
            message: `${flags.command.join(" ")} exited ${String(run.exitCode)} under ${flags.kind} slot ${String(taken.n)} (released)`,
            exitCode: run.exitCode === 0 ? 0 : 1,
        }
    },
})
