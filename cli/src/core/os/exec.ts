import { readFileSync } from "node:fs"
import { executeOsExec, parseStdinEnv, parseStdinEnvNames, prepareOsExec } from "../services/os-exec.js"
import type { OsExecRuntime } from "../services/os-exec.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"

/** The structured output of `starci host exec` (dry-run or executed). */
export interface OsExecData {
    readonly platform: NodeJS.Platform
    readonly runtime: OsExecRuntime
    readonly cwd: string
    readonly script: string
    readonly sha256: string
    readonly execute: boolean
    readonly exitCode?: number
    readonly timedOut?: boolean
    readonly stdout?: string
    readonly stderr?: string
    readonly log?: string
}

/**
 * `starci host exec --script <file> [--cwd <dir>] [--stdin-env A,B] [--timeout <s>] [--execute]`:
 * runs a local `.ps1`, `.sh`, `.mjs` or `.mts` script directly (no shell string), checked against the install guard,
 * with streamed and captured output scrubbed of secrets and one audit line appended to `<shared state>/os-exec.log`.
 * Without `--execute`, prints the runtime, sha256 and script without running it.
 */
export const hostExecVerb = defineVerb({
    path: ["host", "exec"],
    summary: "run a local script file (.ps1, .sh, .mjs or .mts) directly on this host with install-guard checks, secret redaction and an audit line in <shared state>/os-exec.log; dry run until --execute",
    effect: "host",
    roles: ["owner"],
    schema: "starci/host-exec",
    flags: {
        script: { kind: "string", required: true, summary: "the local script file (.ps1, .sh, .mjs or .mts; 1 to 262144 bytes)" },
        cwd: { kind: "string", summary: "the working folder the script runs in (default: current folder)" },
        "stdin-env": { kind: "string", summary: "comma-separated variable names (A-Z, 0-9, _) read one value per line from stdin into the child process's environment, never argv, a file or output" },
        timeout: { kind: "string", summary: "seconds before the process is killed (default 600, at most 3600)" },
        execute: { kind: "boolean", summary: "run the script on this host and append one audit line to <shared state>/os-exec.log (default: dry run printing the runtime, sha256 and script)" },
    },
    run: async (context, flags): Promise<VerbResult<OsExecData>> => {
        const prepared = prepareOsExec({
            script: flags.script,
            cwd: flags.cwd ?? context.cwd,
            timeout: flags.timeout,
        })
        const stdinEnv = flags["stdin-env"]
        if (stdinEnv !== undefined) parseStdinEnvNames(stdinEnv)
        const head = `host exec (${prepared.runtime}): ${prepared.script} in ${prepared.cwd} (sha256 ${prepared.sha256}, ${String(prepared.lines.length)} lines, timeout ${String(prepared.timeoutSeconds)}s)`
        if (!flags.execute) {
            return {
                data: {
                    platform: prepared.platform,
                    runtime: prepared.runtime,
                    cwd: prepared.cwd,
                    script: prepared.script,
                    sha256: prepared.sha256,
                    execute: false,
                },
                message: [
                    `${head}: dry run (add --execute to run it)`,
                    ...prepared.lines.map((line) => `  | ${line}`),
                ].join("\n"),
            }
        }
        const secrets = stdinEnv === undefined ? {} : parseStdinEnv(stdinEnv, readFileSync(0, "utf8"))
        context.progress(`${head}: running`)
        const run = await executeOsExec(prepared, {
            secrets,
            onLine: (line, stream) => {
                context.progress(`${stream === "stderr" ? "! " : "  "}${line}`)
            },
        })
        const message = `${head}: exit ${String(run.exitCode)}${run.timedOut ? " (timed out)" : ""} in ${String(run.seconds)}s; logged in ${run.log}`
        return {
            data: {
                platform: run.platform,
                runtime: run.runtime,
                cwd: run.cwd,
                script: run.script,
                sha256: run.sha256,
                execute: true,
                exitCode: run.exitCode,
                timedOut: run.timedOut,
                stdout: run.stdout,
                stderr: run.stderr,
                log: run.log,
            },
            message,
            ...(run.exitCode === 0 ? {} : { exitCode: 1 }),
        }
    },
})
