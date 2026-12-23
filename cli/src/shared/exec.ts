import { allocation, parentKey } from "./allocation.js"
import { spawn, spawnSync } from "node:child_process"
import type { ChildProcess, ChildProcessByStdio } from "node:child_process"
import type { Readable, Writable } from "node:stream"
import { existsSync, readFileSync } from "node:fs"
import { setPriority } from "node:os"
import { dirname, join } from "node:path"
import { Refusal } from "./errors.js"

const MAX_BUFFER = 64 * 1024 * 1024

/** The exit code a run gets when its timeout killed it (the coreutils `timeout` convention). */
export const EXIT_TIMEOUT = 124

/** How long a run waits for its output pipes to close once its process exited or was killed. */
const PIPE_GRACE_MS = 5000

/** The captured output of one finished tool run. */
export interface ToolOutput {
    readonly stdout: string
    readonly stderr: string
}

/** The full result of a tool run whose failure is an answer, not an error (a red lint, a red typecheck); `timedOut` when its deadline killed it. */
export interface ToolRun extends ToolOutput {
    readonly exitCode: number
    readonly timedOut: boolean
}

/** How one tool runs: a deadline after which its whole process tree is killed, and extra environment variables. */
export interface RunOptions {
    /** Opt-in complete capture: overflow, a signal or unclosed output pipes refuses instead of returning partial text. */
    readonly captureBytes?: number
    readonly timeoutMs?: number
    /** Scope of indexed inputs when a command runs from a monorepo root. */
    readonly workloadDir?: string
    /** The program the command runs, for the weight of one that is no node tool (core/resources/heavy.ts `heavy.tools`). */
    readonly program?: string | undefined
    /** The command serves until it is stopped: once up, the governor books what it takes (core/resources/server-booking.ts). */
    readonly server?: boolean
    /**
     * False when a stop part way leaves work outside the command's own process tree that running it again does not undo (a test world's containers and
     * migrations, a publish, the sources `--fix` rewrites): the governor never probes it (core/resources/heavy.ts `governed`).
     */
    readonly restartable?: boolean
    /** Cache reuse known at the point this child was selected. */
    readonly cacheMode?: "cache" | "no-cache" | "unknown"
    /** How many source files the command judges: the heavy-command budget of a kind that scales with its work (core/resources/heavy.ts `heavyTimeoutMinutes`) grows with it. */
    readonly files?: number
    /** The most workers a test run may take (what the caller can use); the heavy governor's room may give fewer (core/resources/heavy.ts `testRunSizing`). */
    readonly workers?: number
    /** Peak RSS in MiB after a governed process returns. */
    readonly onPeakMb?: (mb: number) => void
    readonly env?: Readonly<Record<string, string>>
    /** The whole environment instead of this process's: a host service must not inherit the agent session that started it. */
    readonly baseEnv?: NodeJS.ProcessEnv
    /** The OS priority the child runs at once started (os.constants.priority; core/resources/heavy.ts lowers its heavy commands). */
    readonly priority?: number
    /** Told the child's pid once it started (the heavy-command semaphore records it). */
    readonly onSpawn?: (pid: number) => void
    /** Shut down a single owned helper (no descendants) on cancellation. */
    readonly helperSignal?: AbortSignal
    /** Written to the child's stdin, which is then closed; without it the child's stdin is ignored. */
    readonly input?: string
    /** Told every chunk of output as it arrives, beside the capture (a streaming caller splits and shows it live). */
    /** For continuous monitoring, deliver stdout without retaining the samples. */
    readonly streamOnly?: boolean
    readonly onData?: (chunk: Buffer, stream: "stdout" | "stderr") => void
}

interface Finished extends ToolRun {
    readonly signal?: NodeJS.Signals | null
    /** Why the process never started (ENOENT, EINVAL, EACCES ...), or undefined when it ran. */
    readonly notStarted: string | undefined
    readonly incomplete?: "overflow" | "signal" | "pipes" | "error"
}

const errorCode = (error: unknown): unknown => (typeof error === "object" && error !== null && "code" in error ? error.code : undefined)

/**
 * OpenSSH's banner about a key exchange without post-quantum protection (OpenSSH 10 against an older server): three `** ` lines on stderr
 * before anything the remote command says, never the reason a command failed.
 */
const SSH_PQ_NOISE = /^\*\* (?:WARNING: connection is not using a post-quantum|This session may be vulnerable|The server may need to be upgraded)/i

/** The non-empty stderr lines of a tool, trimmed, without OpenSSH's post-quantum banner. */
const stderrLines = (stderr: string): string[] =>
    stderr
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !SSH_PQ_NOISE.test(line))

/** The line of a tool's stderr that says what went wrong: git's `fatal:` or `error:` line, else the first that is no warning or hint. */
export const headline = (stderr: string): string => {
    const lines = stderrLines(stderr)
    return lines.find((line) => /^(?:fatal|error)\b/i.test(line)) ?? lines.find((line) => !/^(?:warning|hint)\b/i.test(line)) ?? lines[0] ?? ""
}

/** The last lines of a remote step's stderr (where `set -e` scripts and docker put the real error), joined by ` | `, without the ssh banner. */
export const stderrTail = (stderr: string, count = 3): string => stderrLines(stderr).slice(-count).join(" | ")

/** True while a process with this pid runs on this host; EPERM means it runs under another user. */
export const pidAlive = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch (error: unknown) {
        return errorCode(error) === "EPERM"
    }
}

// A timeout must take the grandchildren too (npm's node, tsc, eslint workers): on Windows only taskkill /T reaches them,
// elsewhere the child leads its own process group and the whole group is killed.
const killTree = (child: ChildProcess): void => {
    const pid = child.pid
    if (pid === undefined) return
    if (!killPidTree(pid)) child.kill("SIGKILL")
}

/**
 * Kills a process this CLI started and its whole tree: taskkill /T on Windows, the process group elsewhere (the child must lead it,
 * spawned detached). Only ever a pid this process started; false when the group kill failed.
 */
export const killPidTree = (pid: number): boolean => {
    if (process.platform === "win32") {
        spawnSync(join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "taskkill.exe"), ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
        return true
    }
    try {
        process.kill(-pid, "SIGKILL")
        return true
    } catch {
        return false
    }
}

/** Collects one output stream up to MAX_BUFFER; the rest is dropped rather than failing the run. */
const collector = (limit = MAX_BUFFER, overflow?: () => void): { readonly push: (chunk: Buffer) => void; readonly text: () => string } => {
    const chunks: Buffer[] = []
    let size = 0
    return {
        push: (chunk: Buffer): void => {
            if (size + chunk.length > limit && overflow !== undefined) { overflow(); return }
            if (size >= limit) return
            chunks.push(chunk)
            size += chunk.length
        },
        text: (): string => {
            const text = Buffer.concat(chunks).toString("utf8")
            return overflow === undefined ? text.trim() : text
        },
    }
}

/** Sets a started child's OS priority; a child that already exited, or a host that refuses it, keeps the priority it has. */
const lowerPriority = (pid: number, priority: number): void => {
    try {
        setPriority(pid, priority)
    } catch {
        // A refused priority leaves the run as it is; it never fails it.
    }
}

/** Refuses a capture bound that is not a positive integer. */
const assertCaptureBytes = (captureBytes: number | undefined): void => {
    if (captureBytes !== undefined && (!Number.isSafeInteger(captureBytes) || captureBytes < 1)) throw new Refusal("CLI_USAGE", "captureBytes is a positive integer")
}

/** The line a timed-out run adds to its stderr, after `separator`; none for a run that did not time out. */
const timeoutNote = (timedOut: boolean, timeoutMs: number | undefined, separator: string): string =>
    timedOut ? `${separator}timed out after ${String(Math.round((timeoutMs ?? 0) / 1000))}s; the process tree was killed` : ""

/** Whether a run leads its own process group (POSIX), so a timeout or an overflow can end the whole tree. */
const detaches = (options: RunOptions): boolean => (options.timeoutMs !== undefined || options.captureBytes !== undefined) && process.platform !== "win32"

/** The error code a process that never started failed with, or a generic name for it. */
const startFailureOf = (error: unknown): string => {
    const code = errorCode(error)
    return typeof code === "string" ? code : "spawn failed"
}

const execute = (tool: string, args: readonly string[], cwd: string, options: RunOptions): Promise<Finished> =>
    new Promise((settle) => {
        assertCaptureBytes(options.captureBytes)
        let timedOut = false
        let notStarted: string | undefined
        let timer: NodeJS.Timeout | undefined
        let incomplete: Finished["incomplete"]
        const overflow = options.captureBytes === undefined ? undefined : (): void => {
            if (incomplete !== undefined || timedOut) return
            incomplete = "overflow"
            killTree(child)
            setTimeout(() => { finish(null) }, PIPE_GRACE_MS).unref()
        }
        const stdout = collector(options.captureBytes, overflow)
        const stderr = collector(options.captureBytes, overflow)
        const base = options.baseEnv ?? process.env
        const parents = allocation.getStore()
        const env = { ...base, ...(parents ? { [parentKey]: parents } : {}), ...options.env }
        const detached = detaches(options)
        let child: ChildProcessByStdio<Writable | null, Readable, Readable>
        try {
            child =
                options.input === undefined
                    ? spawn(tool, [...args], { cwd, env, windowsHide: true, detached, stdio: ["ignore", "pipe", "pipe"] })
                    : spawn(tool, [...args], { cwd, env, windowsHide: true, detached, stdio: ["pipe", "pipe", "pipe"] })
        } catch (error: unknown) {
            // Windows refuses a .cmd or .bat synchronously (spawn EINVAL), before any process exists.
            settle({ exitCode: 1, stdout: "", stderr: error instanceof Error ? error.message : String(error), notStarted: startFailureOf(error), timedOut: false })
            return
        }
        if (child.pid !== undefined) {
            if (options.priority !== undefined) lowerPriority(child.pid, options.priority)
            options.onSpawn?.(child.pid)
        }
        child.stdout.on("data", (chunk: Buffer) => { if (!options.streamOnly) stdout.push(chunk); options.onData?.(chunk, "stdout") })
        child.stderr.on("data", (chunk: Buffer) => { stderr.push(chunk); options.onData?.(chunk, "stderr") })
        // A child that exits before reading its input closes the pipe: the write error is its own early exit, never this run's.
        child.stdin?.on("error", () => undefined)
        child.stdin?.end(options.input)
        const cancelHelper = (): void => {
            if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
        }
        let done = false
        const finish = (code: number | null, signal: NodeJS.Signals | null = null): void => {
            if (done) return
            done = true
            options.helperSignal?.removeEventListener("abort", cancelHelper)
            if (timer !== undefined) clearTimeout(timer)
            const errors = stderr.text()
            const separator = errors === "" ? "" : "\n"
            const note = timeoutNote(timedOut, options.timeoutMs, separator)
            if (signal !== null && !timedOut && incomplete === undefined) incomplete = "signal"
            settle({ exitCode: timedOut ? EXIT_TIMEOUT : (code ?? 1), stdout: stdout.text(), stderr: `${errors}${note}`, notStarted, timedOut, ...(incomplete === undefined ? {} : { incomplete, signal }) })
        }
        child.on("error", (error: Error) => {
            stderr.push(Buffer.from(error.message))
            if (options.captureBytes !== undefined && child.pid !== undefined && incomplete === undefined && !timedOut) incomplete = "error"
            // A process that never started (it has no pid) emits no close; a kill error of a running one waits for its close.
            if (child.pid === undefined) {
                notStarted = startFailureOf(error)
                finish(null)
            }
        })
        child.on("close", finish)
        if (options.helperSignal?.aborted) cancelHelper()
        else options.helperSignal?.addEventListener("abort", cancelHelper, { once: true })
        // `close` waits for the output pipes too, which a grandchild that outlives the process (a detached daemon a postinstall
        // or a build started) can hold open forever: once the process itself exited, the run ends at most PIPE_GRACE_MS later.
        child.on("exit", (code: number | null) => {
            setTimeout(() => {
                if (done) return
                if (options.captureBytes !== undefined && incomplete === undefined && !timedOut) incomplete = "pipes"
                child.stdout.destroy()
                child.stderr.destroy()
                finish(code)
            }, PIPE_GRACE_MS).unref()
        })
        if (options.timeoutMs !== undefined) {
            timer = setTimeout(() => {
                timedOut = true
                killTree(child)
                // A tree the kill could not reach keeps its pipes: the run ends anyway once the grace passes.
                setTimeout(() => {
                    finish(null)
                }, PIPE_GRACE_MS).unref()
            }, options.timeoutMs)
        }
    })

/**
 * The refusal of a process that never started: CLI_TOOL_MISSING for ENOENT, CLI_TOOL_NOT_STARTED otherwise (EINVAL is what
 * Windows answers for a .cmd or .bat, which cannot run without a shell). Nothing ran, so the call had no effect.
 */
export class ToolNotStarted extends Refusal {
    public readonly reason: string

    public constructor(tool: string, cause: string) {
        const hint = cause === "EINVAL" ? "; a .cmd or .bat cannot run without a shell, name the .exe (or node.exe and its script) instead" : ""
        super(cause === "ENOENT" ? "CLI_TOOL_MISSING" : "CLI_TOOL_NOT_STARTED", cause === "ENOENT" ? `${tool} is not installed or not on PATH` : `${tool} could not be started: ${cause}${hint}`)
        this.name = "ToolNotStarted"
        this.reason = cause
    }
}

/** The refusal of a complete capture that did not complete: why, and what was read until then, which is never the command's whole answer. */
export class ToolIncomplete extends Refusal {
    public constructor(public readonly why: "overflow" | "signal" | "pipes" | "error", public readonly partial: ToolRun) {
        super("CLI_TOOL_INCOMPLETE", `child capture did not complete (${why})`)
    }
}

/** Runs a host tool without a shell (no quoting surprises) and refuses with a named code when it is missing, fails or times out. */
export const runTool = async (tool: string, args: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolOutput> => {
    const run = await execute(tool, args, cwd, options)
    if (run.notStarted !== undefined) throw new ToolNotStarted(tool, run.notStarted)
    if (options.captureBytes !== undefined && run.incomplete !== undefined) throw new Refusal("CLI_TOOL_INCOMPLETE", `child capture did not complete (${run.incomplete})`)
    if (run.timedOut) throw new Refusal("CLI_TOOL_TIMEOUT", `${tool} ${args.join(" ")} ${headline(run.stderr)}`)
    const reason = headline(run.stderr) || `exit ${String(run.exitCode)}`
    if (run.exitCode !== 0) throw new Refusal("CLI_TOOL_FAILED", `${tool} ${args.join(" ")} failed: ${reason}`)
    return { stdout: run.stdout, stderr: run.stderr }
}

/**
 * Runs a host tool and returns its exit code and output instead of throwing on a non-zero exit; a timeout exits EXIT_TIMEOUT with
 * `timedOut`. A process that never started is refused with ToolNotStarted.
 */
export const captureTool = async (tool: string, args: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolRun> => {
    const run = await execute(tool, args, cwd, options)
    if (run.notStarted !== undefined) throw new ToolNotStarted(tool, run.notStarted)
    if (options.captureBytes !== undefined && run.incomplete !== undefined) {
        const refusal = new ToolIncomplete(run.incomplete, { exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr, timedOut: run.timedOut })
        // Unix reports a fatal V8 abort as a signal. Preserve its diagnostic for the linter without accepting partial output.
        if (run.incomplete === "signal" && run.signal === "SIGABRT") {
            const diagnostic = /^FATAL ERROR: [^\r\n]{1,256}$/mu.exec(run.stderr)?.[0]
            if (diagnostic !== undefined) Object.defineProperty(refusal, "abortDiagnostic", { value: diagnostic })
        }
        throw refusal
    }
    return { exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr, timedOut: run.timedOut }
}

/** Runs a short host tool synchronously (for code that cannot await, such as opening the ledger), killed after `timeoutMs` when given; never throws. */
export const captureToolSync = (tool: string, args: readonly string[], cwd: string, timeoutMs?: number): ToolRun => {
    const run = spawnSync(tool, [...args], { cwd, windowsHide: true, encoding: "utf8", maxBuffer: MAX_BUFFER, ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }) })
    if (run.error !== undefined) return { exitCode: 1, stdout: "", stderr: run.error.message, timedOut: "code" in run.error && run.error.code === "ETIMEDOUT" }
    return { exitCode: run.status ?? 1, stdout: run.stdout.trim(), stderr: run.stderr.trim(), timedOut: false }
}

/** npm's own entry script next to this Node (npm.cmd cannot run without a shell on Windows); undefined when Node ships without npm. */
const npmEntry = (): string | undefined => {
    const nodeDir = dirname(process.execPath)
    const candidates = [join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"), join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js")]
    return candidates.find((candidate) => existsSync(candidate))
}

/** The version of the npm bundled with this Node, read from its own package.json; undefined when Node ships without npm. */
export const npmVersion = (): string | undefined => {
    const entry = npmEntry()
    if (entry === undefined) return undefined
    const manifest: unknown = JSON.parse(readFileSync(join(dirname(entry), "..", "package.json"), "utf8"))
    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : undefined
}

/** Runs npm through the current Node, so no shell is involved on any platform. */
export const runNpm = async (args: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolOutput> => {
    const entry = npmEntry()
    if (entry === undefined) throw new Refusal("CLI_TOOL_MISSING", "npm is not bundled with this Node.js")
    return runTool(process.execPath, [entry, ...args], cwd, options)
}

/** Runs npm through the current Node and returns its exit code instead of throwing. */
export const captureNpm = async (args: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolRun> => {
    const entry = npmEntry()
    if (entry === undefined) throw new Refusal("CLI_TOOL_MISSING", "npm is not bundled with this Node.js")
    return captureTool(process.execPath, [entry, ...args], cwd, options)
}

/** Runs one argv without a shell; `npm` and `npx` go through the current Node's own scripts, so Windows .cmd shims are never needed. */
export const captureCommand = async (argv: readonly string[], cwd: string, options: RunOptions = {}): Promise<ToolRun> => {
    const [tool, ...args] = argv
    if (tool === undefined) throw new Refusal("CLI_USAGE", "an empty command cannot run")
    if (tool === "npm" || tool === "npx") {
        const entry = npmEntry()
        if (entry === undefined) throw new Refusal("CLI_TOOL_MISSING", "npm is not bundled with this Node.js")
        const script = tool === "npm" ? entry : join(dirname(entry), "npx-cli.js")
        return captureTool(process.execPath, [script, ...args], cwd, options)
    }
    if (tool === "node") return captureTool(process.execPath, args, cwd, options)
    return captureTool(tool, args, cwd, options)
}

/**
 * Starts a long-lived host program (a desktop app, or a process that replaces this one) without a shell and without waiting for
 * it: detached, so this CLI exits while it runs, and resolves its pid once it started. Its output is ignored, or with `output:
 * "inherit"` written to this process's own stdout and stderr handles (the same log file, appended, or the same terminal). Refuses
 * with ToolNotStarted when the program could not be started.
 */
export const startDetached = (argv: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env, output: "ignore" | "inherit" = "ignore"): Promise<number> =>
    new Promise((settle, refuse) => {
        const [tool, ...args] = argv
        if (tool === undefined) {
            refuse(new Refusal("CLI_USAGE", "an empty command cannot run"))
            return
        }
        let child: ChildProcess
        try {
            child = spawn(tool, args, { cwd, env, windowsHide: true, detached: true, stdio: output === "inherit" ? ["ignore", 1, 2] : "ignore" })
        } catch (error: unknown) {
            const code = errorCode(error)
            refuse(new ToolNotStarted(tool, typeof code === "string" ? code : "spawn failed"))
            return
        }
        child.once("error", (error: Error) => {
            const code = errorCode(error)
            refuse(new ToolNotStarted(tool, typeof code === "string" ? code : error.message))
        })
        child.once("spawn", () => {
            child.unref()
            settle(child.pid ?? 0)
        })
    })

/** Runs a host tool and reports whether it succeeded, never throwing; for probes such as doctor. */
export const probeTool = async (tool: string, args: readonly string[], cwd: string): Promise<string | undefined> => {
    try {
        return (await runTool(tool, args, cwd)).stdout
    } catch {
        return undefined
    }
}
