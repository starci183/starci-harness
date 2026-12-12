import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { loginOf, sessionFor } from "../../harness/vps/fleet.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import { machinesBase } from "../../harness/machines.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/** The log every executed `vps exec` appends one json line to: when, which server and login, which script (its sha256), how it ended. */
export const execLogFile = (): string => join(machinesBase(), "vps-exec.log")

/** The most a script may take, in seconds, and the size of a script file. */
const MAX_TIMEOUT_SECONDS = 3600
const MAX_SCRIPT_BYTES = 256 * 1024

/**
 * `starci vps exec <id> --script <file> [--timeout <s>] [--execute]`: the escape hatch when no `starci vps` primitive fits. It runs a local
 * script file as root (`sudo -n` when the sealed login is the ops user) over the server's sealed login, streams its stdout and stderr
 * (redacted), and appends one line to `<runtime>/vps-exec.log`. Without --execute it prints the script and its sha256 and runs nothing. A
 * script that repeats becomes a primitive in a lane (skills/install-vps).
 */
export const vpsExecVerb = defineVerb({
    path: ["vps", "exec"],
    summary: "run a local script file as root on a managed server over its sealed login (sudo -n when the login is the ops user), its output streamed and redacted, one line appended to <runtime>/vps-exec.log: the escape hatch when no `starci vps` primitive fits, never raw ssh; without --execute it prints the script and its sha256 and runs nothing",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-exec@1",
    flags: {
        id: SERVER_ID,
        script: { kind: "string", summary: "the local script file (bash, run under set -euo pipefail)", required: true },
        timeout: { kind: "string", summary: `seconds before ssh is killed (default ops/vps.yaml ssh.commandTimeoutSeconds, at most ${String(MAX_TIMEOUT_SECONDS)})` },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const file = resolve(flags.script)
        if (!existsSync(file)) throw new Refusal("VPS_EXEC_SCRIPT_MISSING", `no script file ${file}`)
        const bytes = readFileSync(file)
        if (bytes.length === 0 || bytes.length > MAX_SCRIPT_BYTES) throw new Refusal("VPS_EXEC_SCRIPT_INVALID", `${file} is ${String(bytes.length)} bytes; a script is 1 to ${String(MAX_SCRIPT_BYTES)}`)
        const script = bytes.toString("utf8").replaceAll("\r", "").trimEnd()
        if (flags.timeout !== undefined && (!/^\d+$/.test(flags.timeout) || Number(flags.timeout) < 1 || Number(flags.timeout) > MAX_TIMEOUT_SECONDS)) throw new UsageError(`--timeout takes whole seconds, 1 to ${String(MAX_TIMEOUT_SECONDS)}`)
        const timeoutSeconds = flags.timeout === undefined ? scope.policy.ssh.commandTimeoutSeconds : Number(flags.timeout)
        const sha256 = createHash("sha256").update(script).digest("hex")
        const head = `vps exec ${scope.server.id}: ${file} (sha256 ${sha256}, ${String(script.split("\n").length)} lines, timeout ${String(timeoutSeconds)}s)`
        if (!flags.execute) return { data: { server: scope.server.id, script: file, sha256, execute: false }, message: [`${head}: dry run (add --execute to run it as root)`, ...script.split("\n").map((line) => `  | ${line}`)].join("\n") }
        const store = await ownerStore()
        const user = loginOf(scope.server, store).user
        const session = await sessionFor(scope.policy, scope.server, store)
        const started = Date.now()
        let run
        try {
            context.progress(`${head}: running as root (login ${user})`)
            run = await session.run({ script, root: true, timeoutMs: timeoutSeconds * 1000, onLine: (line, stream) => { context.progress(`${stream === "stderr" ? "! " : "  "}${line}`) } })
        } finally {
            session.close()
        }
        const seconds = Math.round((Date.now() - started) / 100) / 10
        const log = execLogFile()
        mkdirSync(dirname(log), { recursive: true })
        appendFileSync(log, `${JSON.stringify({ at: new Date(started).toISOString(), server: scope.server.id, user, script: file, sha256, exitCode: run.exitCode, timedOut: run.timedOut, seconds })}\n`)
        const message = `${head}: exit ${String(run.exitCode)}${run.timedOut ? " (timed out)" : ""} in ${String(seconds)}s; logged in ${log}`
        return { data: { server: scope.server.id, script: file, sha256, execute: true, exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout, stderr: run.stderr, log }, message, ...(run.exitCode === 0 ? {} : { exitCode: 1 }) }
    },
})
