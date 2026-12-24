import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { mayStopPartWay, packageAt, scriptKind, scriptText, toolKind } from "../../command/npm/kind.js"
import { asToolRun, run as runHeavy, weighed } from "../../shared/heavy/index.js"
import type { Kind } from "../../shared/heavy/index.js"
import { loadSlotRules, slotKind, slotRoot, withSlot } from "../resources/slots.js"
import { isServer } from "../../shared/heavy/server.js"
import { assertNotRemoving } from "../worktree/remove-lock.js"
import { laneHolder, waitSeconds } from "./holder.js"

/** The words of an npm or npx command from the script or tool it names, never a package being installed or a word in the tool's arguments. */
const npmNames = (argv: readonly string[]): { readonly script?: string; readonly tool?: readonly string[] } => {
    let at = 1
    if (argv[0] === "npm") {
        if (argv[at] === "--prefix") at += 2
        const subcommand = argv[at++]
        const script = argv[at]
        if (subcommand === "test") return { script: "test" }
        if (subcommand === "run" || subcommand === "run-script") return script === undefined ? {} : { script }
        if (subcommand !== "exec") return {}
    } else if (argv[0] !== "npx") return {}
    while (["--no-install", "--yes", "-y", "--offline", "--quiet"].includes(argv[at] ?? "")) at++
    if (argv[at] === "--") at++
    return { tool: argv.slice(at) }
}

/** A slot limits concurrent launches. A known command uses its own memory budget inside that slot (command/npm/kind.ts says which). */
export const npmWorkload = (argv: readonly string[], fallback: Kind = "build"): Kind | "stylelint" => {
    const { script, tool } = npmNames(argv)
    if (tool?.[0] === "stylelint") return "stylelint"
    return (script === undefined ? toolKind(tool ?? []) : scriptKind(script)) ?? fallback
}

/** Whether a governed npm or npx command may be stopped part way and run again, by its own words and those of the script it runs (command/npm/kind.ts). */
export const restartableArgv = (argv: readonly string[], cwd: string, kind: Kind): boolean => {
    const dir = argv[0] === "npm" && argv[1] === "--prefix" && argv[2] !== undefined ? resolve(cwd, argv[2]) : cwd
    const { script } = npmNames(argv)
    return mayStopPartWay([argv.join(" "), script === undefined ? "" : scriptText(packageAt(dir)?.scripts ?? {}, script)].join("\n"), dir, kind)
}

/**
 * What a command that is neither npm nor npx is run as: the kind its program states, `appBuild` for a program with a weight of its own (heavy.yaml `tools`: a
 * container build, terraform), undefined for any other, which the slot alone bounds (git, and another process of this CLI, which queues its work itself).
 */
export const directWorkload = (argv: readonly string[]): { readonly kind: Kind; readonly restartable: boolean } | undefined => {
    const stated = toolKind(argv)
    if (stated !== undefined) return { kind: stated, restartable: true }
    return weighed(argv) ? { kind: "appBuild", restartable: false } : undefined
}

/** Runs a command under a slot already taken. The slot bounds how many start; what a heavy one takes it books in the pool like every other, by its own figure. */
export const runArgv = async (argv: readonly string[], cwd: string, label: string, heavy: Kind | undefined, onSpawn?: (pid: number) => void, door: typeof runHeavy = runHeavy): Promise<ToolRun> => {
    const [tool, ...args] = argv
    if (tool === undefined) throw new Refusal("CLI_USAGE", "name the command after --: starci slot run <kind> -- <command...>")
    const serial = argv.includes("--runInBand") || argv.includes("-i")
    if (tool === "npm" || tool === "npx") {
        assertNotRemoving(cwd)
        const workload = npmWorkload(argv, heavy)
        const kind = workload === "stylelint" ? "eslint" : workload
        const task = workload === "stylelint" ? "stylelint " + label : label
        const direct = tool === "npx" || args[args[0] === "--prefix" ? 2 : 0] === "exec"
        return asToolRun(
            await door({
                kind, label: task, cwd, argv, onSpawn,
                restartable: restartableArgv(argv, cwd, kind),
                server: kind !== "test" && isServer(argv),
                workers: kind === "test" && serial ? 1 : undefined,
                workerFlags: direct ? "argv" : "none",
            }),
        )
    }
    const direct = directWorkload(argv)
    if (direct !== undefined) {
        assertNotRemoving(cwd)
        const { kind } = direct
        return asToolRun(await door({ kind, label, cwd, argv, onSpawn, restartable: direct.restartable && mayStopPartWay(argv.join(" "), cwd, kind), workers: kind === "test" && serial ? 1 : undefined }))
    }
    return captureTool(tool === "node" ? process.execPath : tool, args, cwd, onSpawn === undefined ? {} : { onSpawn })
}

/**
 * `starci slot run <kind> -- <command...>`: take a slot of the kind under the lane's name and this process's pid, run the command,
 * release the slot when it ends, however it ends. A killed run leaves a slot whose pid is gone, which the next take reclaims.
 */
export const slotRunVerb = defineVerb({
    path: ["slot", "run"],
    summary: "run one command while holding a machine-wide slot of a kind (a dev stack under stack, a full gate or push under gate; npm's slots are taken by starci npm alone): the slot, a row of core.sqlite, records this process's pid and start and the command's own pid as its child, and is released the moment the command ends (its exit, an error or a signal); a run killed outright leaves a row whose pid is dead, reclaimed at the next take or list",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/slot-run",
    flags: {
        kind: { kind: "string", summary: "the slot kind (.config/slots.yaml kinds)", required: true, positional: true },
        command: { kind: "rest", summary: "the command and its arguments, after -- (a compiler, linter, test run, build or container among them also books its memory in the pool)", required: true },
        lane: { kind: "string", summary: "the lane that holds it (default: STARCI_LANE, else the branch lane/<lane>)" },
        wait: { kind: "string", summary: "seconds to wait for a free slot before SLOT_BUSY (default: until one frees)" },
        out: { kind: "string", summary: "also write the command's whole output to this file" },
        dir: { kind: "string", summary: "the lanes folder, where foreign slot lock files of older copies are honoured too (default: STARCI_LANES_DIR, else slots.root of .config/slots.yaml, else <harness state>/slots); the slots themselves are rows of core.sqlite, the same from every folder" },
    },
    run: async (context, flags) => {
        // An install in here would skip what keeps another checkout's packages safe, and the rest needs no slot.
        if (flags.kind === "npm") throw new Refusal("SLOT_NPM_OWNED", "the npm slots belong to starci npm: use starci npm ci, npm install <package>, npm run <script> or npm exec -- <program>")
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
