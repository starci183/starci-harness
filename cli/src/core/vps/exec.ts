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
import { guestScript, guestTransport } from "./seal.js"

/** The log every executed `vps exec` appends one json line to: when, which server and login, which script (its sha256), how it ended. */
export const execLogFile = (): string => join(machinesBase(), "vps-exec.log")

/** The most a script may take, in seconds, and the size of a script file. */
const MAX_TIMEOUT_SECONDS = 3600
const MAX_SCRIPT_BYTES = 256 * 1024

/** An environment variable name `--stdin-env` may set on the remote script (the export names ssh.ts accepts). */
const STDIN_ENV_NAME = /^[A-Z][A-Z0-9_]*$/

/**
 * The values `--stdin-env A,B` hands the remote script: the local stdin, one line per name in order (CRLF or LF, one trailing line
 * break optional). They reach the server as `export` lines before the script on ssh's stdin (ssh.ts remoteInput), so no value is in
 * argv, the script file, the log or the output (ssh.ts scrubs each value from what the server answers). A name that repeats, a missing
 * line, an extra line or an empty value is refused, naming the line, never its content.
 */
export const stdinSecrets = (names: string, text: string): Record<string, string> => {
    const keys = names.split(",").map((name) => name.trim())
    for (const key of keys) if (!STDIN_ENV_NAME.test(key)) throw new UsageError(`--stdin-env takes environment variable names (A-Z, 0-9, _), comma separated; ${JSON.stringify(key)} is not one`)
    if (new Set(keys).size !== keys.length) throw new UsageError("--stdin-env names a variable twice")
    const lines = text.replace(/\r?\n$/, "").split(/\r?\n/)
    if (lines.length !== keys.length) throw new Refusal("VPS_EXEC_STDIN_LINES", `--stdin-env ${keys.join(",")} reads ${String(keys.length)} line(s) from stdin, got ${String(lines.length)}`)
    const values: Record<string, string> = {}
    keys.forEach((key, index) => {
        const value = lines[index] ?? ""
        if (value === "") throw new Refusal("VPS_EXEC_STDIN_EMPTY", `--stdin-env: line ${String(index + 1)} (${key}) is empty`)
        values[key] = value
    })
    return values
}

/**
 * `starci vps exec <id> --script <file> [--timeout <s>] [--execute]`: the escape hatch when no `starci vps` primitive fits. It runs a local
 * script file as root (`sudo -n` when the sealed login is the ops user) over the server's sealed login, streams its stdout and stderr
 * (redacted), and appends one line to `<runtime>/vps-exec.log`. `--stdin-env A,B` reads one value per line from the local stdin and hands each
 * to the script as an exported variable on ssh's stdin (stdinSecrets), so a pipe from `sops -d` reaches the server and nowhere else; the log keeps the names. Without --execute it prints the script and its sha256 and runs nothing. A
 * script that repeats becomes a primitive in a lane (skills/install-vps).
 */
export const vpsExecVerb = defineVerb({
    path: ["vps", "exec"],
    summary: "run a local script file as root on a managed server over its sealed login (sudo -n when the login is the ops user), its output streamed and redacted, one line appended to <runtime>/vps-exec.log: the escape hatch when no `starci vps` primitive fits, never raw ssh; without --execute it prints the script and its sha256 and runs nothing",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-exec",
    flags: {
        id: SERVER_ID,
        "guest-member": { kind: "string", summary: "run as the guest deployment user through the server's sealed vps-ci transport, with --guest-ip" },
        "guest-ip": { kind: "string", summary: "require this exact guest IPv4 before the pinned connection (requires --guest-member)" },
        script: { kind: "string", summary: "the local script file (bash, run under set -euo pipefail)", required: true },
        "stdin-env": { kind: "string", summary: "comma-separated variable names the script reads from its environment: the local stdin holds one value per line, in order; each reaches the server as an export on ssh's stdin, never argv, a file or the output" },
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
        const stdinEnv = flags["stdin-env"]
        const member = flags["guest-member"]
        const ip = flags["guest-ip"]
        if ((member === undefined) !== (ip === undefined) || (member !== undefined && stdinEnv !== undefined)) throw new UsageError("--guest-member and --guest-ip go together without --stdin-env")
        if (member !== undefined && !/[\\/]\.starcistacks[\\/](?:prod|staging)[\\/][a-z0-9-]+[\\/]secrets[\\/]vps-ci\.enc\.yaml$/u.test(resolve(member))) throw new UsageError("--guest-member must name a deployed unit's vps-ci.enc.yaml")
        const command = ip === undefined ? script : guestScript(ip)
        const guest = member === undefined ? undefined : { member: resolve(member), ip }
        const target = guest ? `guest ${ip} with ${guest.member}` : "root"
        const sha256 = createHash("sha256").update(script).digest("hex")
        const head = `vps exec ${scope.server.id}: ${file} (sha256 ${sha256}, ${String(script.split("\n").length)} lines, timeout ${String(timeoutSeconds)}s)`
        if (!flags.execute) return { data: { server: scope.server.id, script: file, sha256, guest, execute: false }, message: [`${head}: dry run (add --execute to run it as ${target})`, ...script.split("\n").map((line) => `  | ${line}`)].join("\n") }
        const secrets = member !== undefined ? guestTransport(scope, member, script) : stdinEnv === undefined ? {} : stdinSecrets(stdinEnv, readFileSync(0, "utf8"))
        const store = await ownerStore()
        const user = loginOf(scope.server, store).user
        const session = await sessionFor(scope.policy, scope.server, store)
        const started = Date.now()
        let run
        try {
            context.progress(`${head}: running as ${target} (login ${user})`)
            run = await session.run({ script: command, root: true, secrets, timeoutMs: timeoutSeconds * 1000, onLine: (line, stream) => { context.progress(`${stream === "stderr" ? "! " : "  "}${line}`) } })
        } finally {
            session.close()
        }
        const seconds = Math.round((Date.now() - started) / 100) / 10
        const log = execLogFile()
        mkdirSync(dirname(log), { recursive: true })
        appendFileSync(log, `${JSON.stringify({ at: new Date(started).toISOString(), server: scope.server.id, user, script: file, guest, sha256, stdinEnv: Object.keys(secrets), exitCode: run.exitCode, timedOut: run.timedOut, seconds })}\n`)
        const message = `${head}: exit ${String(run.exitCode)}${run.timedOut ? " (timed out)" : ""} in ${String(seconds)}s; logged in ${log}`
        return { data: { server: scope.server.id, script: file, sha256, execute: true, exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout, stderr: run.stderr, log }, message, ...(run.exitCode === 0 ? {} : { exitCode: 1 }) }
    },
})
