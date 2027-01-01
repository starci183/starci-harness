/**
 * The words of the one door for the processes that do work (index.ts `run`), shared by the files of this folder: what a caller asks (`RunRequest`), what it gets
 * back (`RunResult`), and the two ports the function writes through, the ledger (ledger.ts) and the log of a run (log.ts).
 */

/** What a command is, for its time budget and its workers: a typecheck, a lint, a test run, a package build, an app's own build, an install, a container. */
export const RUN_KINDS = ["tsc", "eslint", "test", "build", "appBuild", "install", "uat"] as const
export type Kind = (typeof RUN_KINDS)[number]

/** What a coordinator is: a verb that runs other work and has a row of its own, so that the `parent_id` of its children points at a real one. */
export type CoordinatorKind = "gate" | "land" | "batch" | "check" | "task"

/** The state of a run. It only moves forward: queued, running, then one final state that never changes. */
export type State = "queued" | "running" | "passed" | "failed" | "stopped" | "lost"
/**
 * The final states. `passed` is exit 0 and nothing more (no verdict on a check). `failed` ended by itself with an error, or went past `maxOutputBytes`.
 * `stopped` was ended from outside: its time budget (TIMED_OUT), a kill, an interruption. Only `passed` is green. `lost` needs proof that its holder is gone.
 */
export type EndState = Exclude<State, "queued" | "running">

/** One command, as its caller asks for it. */
export interface RunRequest {
    readonly kind: Kind
    /** The words that name the command to a person; never its arguments. */
    readonly label: string
    readonly cwd: string
    /** Run without a shell; `npm`, `npx` and `node` go through this Node's own. */
    readonly argv: readonly string[]
    readonly lane?: string | undefined
    /** The run that started this one; default: the run this process runs under (the ids `STARCI_RUN_PARENTS` carries). */
    readonly parentId?: string | undefined
    /** How long it may go without working, counted from the start of the child; default: the budget of its kind (limits.ts). */
    readonly timeoutMs?: number | undefined
    /** Added to the child's environment. */
    readonly env?: Readonly<Record<string, string>> | undefined
    /** The child's whole environment instead of this process's (`env` is still added). */
    readonly baseEnv?: NodeJS.ProcessEnv | undefined
    /** Written to the child's stdin, which is then closed. */
    readonly input?: string | undefined
    /** Past this many bytes of output the run fails with a reason: output is never cut silently. */
    readonly maxOutputBytes?: number | undefined
    /** The most workers a test run may take; `RunResult.workers` says how many it was given. */
    readonly workers?: number | undefined
    /** How the worker count reaches a test runner: `argv` when the argv names it (the default), `script` also after `--` of an `npm run`, `none` never. */
    readonly workerFlags?: "argv" | "script" | "none" | undefined
    /** Its output may carry values of secrets no redactor knows by their shape: none of it goes to the log of the run. */
    readonly privateOutput?: boolean | undefined
    /** Each chunk as it arrives. `run()` prints no child output itself; the log of the run gets it either way. */
    readonly onOutput?: ((chunk: Buffer, stream: "stdout" | "stderr") => void) | undefined
    /** Called once, right before the child starts, its wait for a turn over; a throw fails the run. */
    readonly onStart?: (() => void) | undefined
    /** Told the child's pid once it started. */
    readonly onSpawn?: ((pid: number) => void) | undefined
}

/** What the ledger keeps of a request: a command's, or a coordinator's, which has no argv. */
export interface RunOpening extends Pick<RunRequest, "label" | "cwd" | "lane" | "parentId"> {
    readonly kind: Kind | CoordinatorKind
}

/** The `reason` of a run that was ended because it did not work for its whole budget (deadline.ts). */
export const TIMED_OUT = "timeout"

/** The `reason` of a run `starci lane kill` ended. */
export const KILLED = "killed"

/** What a run came to. */
export interface RunResult {
    /** The id of its row. */
    readonly id: string
    readonly state: State
    /** Null when it did not exit by itself (its budget, a stop). */
    readonly exitCode: number | null
    /** What was read, also of a run that was stopped or did not end cleanly; `state` says whether it is the whole answer. */
    readonly stdout: string
    readonly stderr: string
    /** Why it did not pass, in one clause: TIMED_OUT, KILLED, the exit code. */
    readonly reason?: string | undefined
    readonly queuedAt: string
    /** Null when it never started. */
    readonly startedAt: string | null
    readonly endedAt: string
    /** The workers a test run was given. */
    readonly workers?: number | undefined
}

/** A process, as proof that it still runs or is gone: a pid means nothing without its start and the boot it belongs to. */
export interface RunProcess {
    readonly pid: number
    readonly startedAt: string
    readonly bootedAt: string
}

/** How a run ended. */
export interface RunEnd {
    readonly state: EndState
    readonly exitCode: number | null
    readonly reason?: string | undefined
}

/** The table `runs` (ledger.ts). */
export interface Ledger {
    /** Writes the row `queued`, held by this process, before any child exists, and returns its id. */
    readonly open: (request: RunOpening) => string
    /** queued > running, with the child just spawned (a coordinator has none); false when the row is not queued. */
    readonly start: (id: string, child?: RunProcess) => boolean
    /** running (or queued, for a run that never started) > a final state, once; false when the row has ended already. */
    readonly finish: (id: string, end: RunEnd) => boolean
    /** Whether the row was ended by someone else while its run still goes on, as `starci lane kill` does. */
    readonly ended: (id: string) => boolean
    /** Marks `lost` every unfinished row whose holder, and child when it has one, are proven gone; returns how many. */
    readonly sweep: () => number
}

/** One step of an orchestrator as its log names it. */
export interface PlannedStep {
    /** Its id among the steps given together. */
    readonly id: string
    /** The words of its command, or its id when it is a judge. */
    readonly label: string
    /** The kind of work it is, where the plan says so; `judge` for a step that starts nothing itself. */
    readonly kind?: string | undefined
}

/** The log of one run (log.ts): JSON lines in a file of its own, and what the console shows. */
export interface RunLog {
    readonly path: string
    readonly event: (level: "info" | "warn" | "error", message: string, fields?: Readonly<Record<string, unknown>>) => void
    /** The steps an orchestrator named, in their order, before any of them starts; those a judge asks for later are a line of their own. The file only. */
    readonly plan: (steps: readonly PlannedStep[]) => void
    readonly output: (chunk: Buffer, stream: "stdout" | "stderr") => void
    /** Call once the child ended: writes the output still held back (an unfinished line, the end of a log past its size limit). An event may follow it. */
    readonly close: () => void
}
