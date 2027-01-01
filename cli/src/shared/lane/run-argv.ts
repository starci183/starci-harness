import { Refusal } from "../errors.js"
import type { ToolRun } from "../exec.js"
import { scriptKind, toolKind } from "../packages/script-kind.js"
import { asToolRun, run as runProcess } from "../process/index.js"
import type { Kind } from "../process/index.js"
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
    }
    while (["--no-install", "--yes", "-y", "--offline", "--quiet"].includes(argv[at] ?? "")) at++
    if (argv[at] === "--") at++
    return { tool: argv.slice(at) }
}

/** What a command given as its words is run as: the kind its program states, or the script or program an npm or npx command names (shared/packages/script-kind.ts), else a build. */
export const kindOfArgv = (argv: readonly string[]): Kind => {
    const { script, tool } = argv[0] === "npm" || argv[0] === "npx" ? npmNames(argv) : { tool: argv }
    return (script === undefined ? toolKind(tool ?? []) : scriptKind(script)) ?? "build"
}

/** Runs a command given as its words. */
export const runArgv = async (argv: readonly string[], cwd: string, label: string, onSpawn?: (pid: number) => void, door: typeof runProcess = runProcess): Promise<ToolRun> => {
    const [tool] = argv
    if (tool === undefined) throw new Refusal("CLI_USAGE", "name the command after --")
    assertNotRemoving(cwd)
    const kind = kindOfArgv(argv)
    const serial = kind === "test" && (argv.includes("--runInBand") || argv.includes("-i"))
    // A script's own command takes no worker flag of ours; a program named outright does.
    const script = tool === "npm" && npmNames(argv).tool === undefined
    return asToolRun(await door({ kind, label, cwd, argv, onSpawn, workers: serial ? 1 : undefined, workerFlags: script ? "none" : "argv" }))
}
