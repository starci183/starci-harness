import { resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { mayStopPartWay, packageAt, scriptKind, scriptText, toolKind } from "../../shared/packages/script-kind.js"
import { asToolRun, run as runHeavy, weighed } from "../../shared/heavy/index.js"
import type { Kind, RunRequest } from "../../shared/heavy/index.js"
import { isServer } from "../../shared/heavy/server.js"
import { assertNotRemoving } from "../worktree/remove-lock.js"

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

/** What an npm or npx command is run as: the kind its script or program states (command/npm/kind.ts), else a build. */
export const npmWorkload = (argv: readonly string[]): Kind | "stylelint" => {
    const { script, tool } = npmNames(argv)
    if (tool?.[0] === "stylelint") return "stylelint"
    return (script === undefined ? toolKind(tool ?? []) : scriptKind(script)) ?? "build"
}

/** Whether a governed npm or npx command may be stopped part way and run again, by its own words and those of the script it runs (command/npm/kind.ts). */
export const restartableArgv = (argv: readonly string[], cwd: string, kind: Kind): boolean => {
    const dir = argv[0] === "npm" && argv[1] === "--prefix" && argv[2] !== undefined ? resolve(cwd, argv[2]) : cwd
    const { script } = npmNames(argv)
    return mayStopPartWay([argv.join(" "), script === undefined ? "" : scriptText(packageAt(dir)?.scripts ?? {}, script)].join("\n"), dir, kind)
}

/**
 * What a command that is neither npm nor npx is run as: the kind its program states, `appBuild` for a program with a weight of its own (heavy.yaml `tools`: a
 * container build, terraform), undefined for any other (git, and another process of this CLI, which queues its work itself).
 */
export const directWorkload = (argv: readonly string[]): { readonly kind: Kind; readonly restartable: boolean } | undefined => {
    const stated = toolKind(argv)
    if (stated !== undefined) return { kind: stated, restartable: true }
    return weighed(argv) ? { kind: "appBuild", restartable: false } : undefined
}

/** An npm or npx command, by the kind its script or program states. */
const npmRequest = (argv: readonly string[], cwd: string, label: string): RunRequest => {
    const [tool, ...args] = argv
    const workload = npmWorkload(argv)
    const kind = workload === "stylelint" ? "eslint" : workload
    const direct = tool === "npx" || args[args[0] === "--prefix" ? 2 : 0] === "exec"
    return { kind, label: workload === "stylelint" ? "stylelint " + label : label, cwd, argv, restartable: restartableArgv(argv, cwd, kind), server: kind !== "test" && isServer(argv), workerFlags: direct ? "argv" : "none" }
}

/** What a command goes through the pool as; undefined for one that is no heavy work. */
const requestOf = (argv: readonly string[], cwd: string, label: string): RunRequest | undefined => {
    if (argv[0] === "npm" || argv[0] === "npx") return npmRequest(argv, cwd, label)
    const direct = directWorkload(argv)
    return direct === undefined ? undefined : { kind: direct.kind, label, cwd, argv, restartable: direct.restartable && mayStopPartWay(argv.join(" "), cwd, direct.kind) }
}

/** Runs a command given as its words. A heavy one books its memory in the pool like every other, by its own figure; any other is only run. */
export const runArgv = async (argv: readonly string[], cwd: string, label: string, onSpawn?: (pid: number) => void, door: typeof runHeavy = runHeavy): Promise<ToolRun> => {
    const [tool, ...args] = argv
    if (tool === undefined) throw new Refusal("CLI_USAGE", "name the command after --")
    const request = requestOf(argv, cwd, label)
    if (request !== undefined) {
        assertNotRemoving(cwd)
        const serial = request.kind === "test" && (argv.includes("--runInBand") || argv.includes("-i"))
        return asToolRun(await door({ ...request, onSpawn, workers: serial ? 1 : undefined }))
    }
    return captureTool(tool === "node" ? process.execPath : tool, args, cwd, onSpawn === undefined ? {} : { onSpawn })
}
