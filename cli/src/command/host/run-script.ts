import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { Refusal, UsageError } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { redactSecrets } from "../../shared/secrets.js"
import { installRefusals } from "../../shared/packages/install-guard.js"
import { sharedStateBase } from "../../shared/state/ledger.js"

/** Default and maximum timeout in seconds, and maximum script size in bytes. */
export const DEFAULT_TIMEOUT_SECONDS = 600
export const MAX_TIMEOUT_SECONDS = 3600
export const MAX_SCRIPT_BYTES = 256 * 1024

/** An environment variable name `--stdin-env` may set on the child process. */
const STDIN_ENV_NAME = /^[A-Z][A-Z0-9_]*$/

/** The runtime label chosen strictly by script file extension. */
export type OsExecRuntime = "powershell" | "bash" | "node"

/** The direct command and argv array for running one local script without a shell. */
export interface ResolvedRuntime {
    readonly runtime: OsExecRuntime
    readonly command: string
    readonly argv: readonly string[]
}

/** Validated script, working folder, runtime and timeout ready for dry-run or execution. */
export interface PreparedOsExec {
    readonly platform: NodeJS.Platform
    readonly runtime: OsExecRuntime
    readonly command: string
    readonly argv: readonly string[]
    readonly cwd: string
    readonly script: string
    readonly text: string
    readonly lines: readonly string[]
    readonly sha256: string
    readonly timeoutSeconds: number
}

/** Result of executing a prepared local script. */
export interface ExecutedOsExec {
    readonly platform: NodeJS.Platform
    readonly runtime: OsExecRuntime
    readonly cwd: string
    readonly script: string
    readonly sha256: string
    readonly stdinEnv: readonly string[]
    readonly exitCode: number
    readonly timedOut: boolean
    readonly stdout: string
    readonly stderr: string
    readonly seconds: number
    readonly log: string
}

/** The audit log every executed `host exec` appends one JSON line to. */
export const osExecLogFile = (): string => join(sharedStateBase(), "os-exec.log")

/** Resolves the runtime and direct argv strictly by lowercase file extension (contexts/update/rule/code-style.yaml: no shell string). */
export const resolveRuntime = (file: string, platform: NodeJS.Platform = process.platform): ResolvedRuntime => {
    const extension = extname(file).toLowerCase()
    if (extension === ".ps1") {
        return {
            runtime: "powershell",
            command: platform === "win32" ? "powershell.exe" : "pwsh",
            argv: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file],
        }
    }
    if (extension === ".sh") {
        return {
            runtime: "bash",
            command: "bash",
            argv: ["-euo", "pipefail", file],
        }
    }
    if (extension === ".mjs" || extension === ".mts") {
        return {
            runtime: "node",
            command: process.execPath,
            argv: [file],
        }
    }
    throw new Refusal("HOST_EXEC_RUNTIME_UNSUPPORTED", `unsupported script extension ${JSON.stringify(extension || "(none)")} for ${file}; expected .ps1, .sh, .mjs or .mts`)
}

/** Validates `--timeout` and returns whole seconds (default 600, at most 3600). */
export const parseTimeoutSeconds = (raw: string | undefined): number => {
    if (raw === undefined) return DEFAULT_TIMEOUT_SECONDS
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > MAX_TIMEOUT_SECONDS) {
        throw new UsageError(`--timeout takes whole seconds, 1 to ${String(MAX_TIMEOUT_SECONDS)}`)
    }
    return Number(raw)
}

/** Validates comma-separated `--stdin-env` variable names (A-Z, 0-9, _, no duplicates). */
export const parseStdinEnvNames = (names: string): string[] => {
    const keys = names.split(",").map((name) => name.trim())
    for (const key of keys) {
        if (!STDIN_ENV_NAME.test(key)) {
            throw new UsageError(`--stdin-env takes environment variable names (A-Z, 0-9, _), comma separated; ${JSON.stringify(key)} is not one`)
        }
    }
    if (new Set(keys).size !== keys.length) throw new UsageError("--stdin-env names a variable twice")
    return keys
}

/**
 * Parses `--stdin-env` values from stdin text: one value per line in order (CRLF or LF, one trailing line break optional).
 * Refuses wrong line counts or empty values without printing any value.
 */
export const parseStdinEnv = (names: string, text: string): Record<string, string> => {
    const keys = parseStdinEnvNames(names)
    const lines = text.replace(/\r?\n$/, "").split(/\r?\n/)
    if (lines.length !== keys.length) {
        throw new Refusal("HOST_EXEC_STDIN_LINES", `--stdin-env ${keys.join(",")} reads ${String(keys.length)} line(s) from stdin, got ${String(lines.length)}`)
    }
    const values: Record<string, string> = {}
    keys.forEach((key, index) => {
        const value = lines[index] ?? ""
        if (value === "") throw new Refusal("HOST_EXEC_STDIN_EMPTY", `--stdin-env: line ${String(index + 1)} (${key}) is empty`)
        values[key] = value
    })
    return values
}

/**
 * Scrubs output text with exact replacement of every non-empty secret value (`[REDACTED]`) and `redactSecrets`.
 * Longest secret values are replaced first so a shorter secret never partially mangles a longer one.
 */
export const scrubOutput = (text: string, secretValues: readonly string[]): string => {
    const ordered = [...new Set(secretValues.filter((value) => value !== ""))].sort((left, right) => right.length - left.length)
    let scrubbed = text
    for (const secret of ordered) {
        scrubbed = scrubbed.replaceAll(secret, "[REDACTED]")
    }
    return redactSecrets(scrubbed)
}

/** Checks every non-empty, non-`#`-comment line of the script against `installRefusals`. */
export const checkScriptGuard = (lines: readonly string[], targetCwd: string): void => {
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]?.trim() ?? ""
        if (line === "" || line.startsWith("#")) continue
        const refusals = installRefusals(line, targetCwd)
        const first = refusals[0]
        if (first !== undefined) {
            throw new Refusal("HOST_EXEC_GUARD_DENIED", `line ${String(index + 1)} refused by install guard: ${first.message}`)
        }
    }
}

/** Validates script file, working folder, runtime, timeout and install guard for both dry-run and `--execute`. */
export const prepareOsExec = (options: {
    readonly script: string
    readonly cwd: string
    readonly timeout?: string | undefined
    readonly platform?: NodeJS.Platform | undefined
}): PreparedOsExec => {
    const file = resolve(options.script)
    if (!existsSync(file)) throw new Refusal("HOST_EXEC_SCRIPT_MISSING", `no script file ${file}`)
    const fileStat = statSync(file)
    if (!fileStat.isFile()) throw new Refusal("HOST_EXEC_SCRIPT_INVALID", `${file} is not a regular file`)
    const bytes = readFileSync(file)
    if (bytes.length === 0 || bytes.length > MAX_SCRIPT_BYTES) {
        throw new Refusal("HOST_EXEC_SCRIPT_INVALID", `${file} is ${String(bytes.length)} bytes; a script is 1 to ${String(MAX_SCRIPT_BYTES)}`)
    }
    const targetCwd = resolve(options.cwd)
    if (!existsSync(targetCwd) || !statSync(targetCwd).isDirectory()) {
        throw new Refusal("HOST_EXEC_CWD_MISSING", `working folder does not exist or is not a directory: ${targetCwd}`)
    }
    const platform = options.platform ?? process.platform
    const resolved = resolveRuntime(file, platform)
    const timeoutSeconds = parseTimeoutSeconds(options.timeout)
    const text = bytes.toString("utf8").replaceAll("\r", "").trimEnd()
    const lines = text.split("\n")
    checkScriptGuard(lines, targetCwd)
    const sha256 = createHash("sha256").update(text).digest("hex")
    return {
        platform,
        runtime: resolved.runtime,
        command: resolved.command,
        argv: resolved.argv,
        cwd: targetCwd,
        script: file,
        text,
        lines,
        sha256,
        timeoutSeconds,
    }
}

/** Line-buffered stream splitter that scrubs every emitted line before handing it to `onLine`. */
const lineStreamer = (secretValues: readonly string[], onLine: ((line: string, stream: "stdout" | "stderr") => void) | undefined): {
    readonly onData: (chunk: Buffer, stream: "stdout" | "stderr") => void
    readonly flush: () => void
} => {
    const pending: Record<"stdout" | "stderr", string> = { stdout: "", stderr: "" }
    const emit = (raw: string, stream: "stdout" | "stderr"): void => {
        if (onLine === undefined) return
        onLine(scrubOutput(raw.replace(/\r$/, ""), secretValues), stream)
    }
    return {
        onData: (chunk: Buffer, stream: "stdout" | "stderr"): void => {
            if (onLine === undefined) return
            pending[stream] += chunk.toString("utf8")
            let newline = pending[stream].indexOf("\n")
            while (newline !== -1) {
                emit(pending[stream].slice(0, newline), stream)
                pending[stream] = pending[stream].slice(newline + 1)
                newline = pending[stream].indexOf("\n")
            }
        },
        flush: (): void => {
            if (onLine === undefined) return
            for (const stream of ["stdout", "stderr"] as const) {
                if (pending[stream] !== "") {
                    emit(pending[stream], stream)
                    pending[stream] = ""
                }
            }
        },
    }
}

/** Runs a prepared local script via `captureTool`, scrubs all output, and appends one JSON line to `os-exec.log`. */
export const executeOsExec = async (
    prepared: PreparedOsExec,
    options: {
        readonly secrets?: Readonly<Record<string, string>> | undefined
        readonly onLine?: ((line: string, stream: "stdout" | "stderr") => void) | undefined
        readonly logFile?: string | undefined
    } = {},
): Promise<ExecutedOsExec> => {
    const secrets = options.secrets ?? {}
    const secretValues = Object.values(secrets)
    const streamer = lineStreamer(secretValues, options.onLine)
    const started = Date.now()
    const run = await captureTool(prepared.command, prepared.argv, prepared.cwd, {
        env: secrets,
        timeoutMs: prepared.timeoutSeconds * 1000,
        onData: streamer.onData,
    })
    streamer.flush()
    const seconds = Math.round((Date.now() - started) / 100) / 10
    const stdout = scrubOutput(run.stdout, secretValues)
    const stderr = scrubOutput(run.stderr, secretValues)
    const stdinEnv = Object.keys(secrets)
    const log = options.logFile ?? osExecLogFile()
    mkdirSync(dirname(log), { recursive: true })
    appendFileSync(
        log,
        `${JSON.stringify({
            at: new Date(started).toISOString(),
            platform: prepared.platform,
            runtime: prepared.runtime,
            cwd: prepared.cwd,
            script: prepared.script,
            sha256: prepared.sha256,
            stdinEnv,
            exitCode: run.exitCode,
            timedOut: run.timedOut,
            seconds,
        })}\n`,
    )
    return {
        platform: prepared.platform,
        runtime: prepared.runtime,
        cwd: prepared.cwd,
        script: prepared.script,
        sha256: prepared.sha256,
        stdinEnv,
        exitCode: run.exitCode,
        timedOut: run.timedOut,
        stdout,
        stderr,
        seconds,
        log,
    }
}
