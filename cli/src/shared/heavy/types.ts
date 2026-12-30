import type { DatabaseSync } from "node:sqlite"

/**
 * The words of the one door for heavy work (shared/heavy/index.ts `run`), shared by the files of this folder: what a caller asks (`RunRequest`), what it gets
 * back (`RunResult`), and the two ports the function writes through, the ledger (ledger.ts) and the log of a run (log.ts).
 */

/** What a heavy command is, for its limits and its first figure: a typecheck, a lint, a test run, a package build, an app's own build, an install, a container. */
export const RUN_KINDS = ["tsc", "eslint", "test", "build", "appBuild", "install", "uat"] as const
export type Kind = (typeof RUN_KINDS)[number]

/** What a coordinator is: a verb that runs other work and has a row of its own, so that the `parent_id` of its children points at a real one. */
export const COORDINATOR_KINDS = ["gate", "land", "batch", "check", "task"] as const
export type CoordinatorKind = (typeof COORDINATOR_KINDS)[number]

/** How a run takes its memory: `real` books its figure, `smoke` measures a command nothing has measured, `coordinator` calls other runs. */
export type RunMode = "real" | "smoke" | "coordinator"

/** The kinds a smoke may be: never an app's build, an install or a container, whose stop part way leaves work behind it. */
export const SMOKE_KINDS = ["tsc", "eslint", "test", "build"] as const satisfies readonly Kind[]

/** The state of a run. It only moves forward: queued, running, then one final state that never changes. */
export type State = "queued" | "running" | "passed" | "failed" | "measured" | "stopped" | "lost"
/**
 * The final states. `passed` is exit 0 and nothing more (no verdict on a check). `failed` ended by itself with an error, or went past `maxOutputBytes`.
 * `stopped` was ended from outside: its deadline (TIMED_OUT), a kill, the commit floor. Only `passed` is green. `measured` gives a figure and no verdict: a `smokeOnly` run, or an automatic
 * smoke stopped at its limit, whose real run is a new row. `lost` needs proof that its holder is gone.
 */
export type EndState = Exclude<State, "queued" | "running">

/** One heavy command, as its caller asks for it. */
export interface RunRequest {
    readonly kind: Kind
    /** The words that name the command to a person and key its figure; never its arguments. */
    readonly label: string
    readonly cwd: string
    /** Run without a shell; `npm`, `npx` and `node` go through this Node's own. */
    readonly argv: readonly string[]
    readonly lane?: string | undefined
    /** The run that started this one; default: the run this process runs under (the ids `STARCI_HEAVY_PARENTS` carries). */
    readonly parentId?: string | undefined
    /** The run this one repeats: a retry is a new row, never a changed one. */
    readonly retryOf?: string | undefined
    /** Measure and stop there (`--smoke`): the run ends `measured`, never `passed`. */
    readonly smokeOnly?: boolean | undefined
    /** Its rank among the waiting runs of the same root run, higher first; it never counts against another root's. */
    readonly priority?: number | undefined
    /** The deadline, counted from the start of the child and never from the queue. */
    readonly timeoutMs?: number | undefined
    /** Added to the child's environment. */
    readonly env?: Readonly<Record<string, string>> | undefined

    /** Read once after the child ended: its answer is the run's peak, null for unmeasured (no figure is recorded). The client's own RSS is never recorded then. */
    readonly containerPeakMb?: (() => Promise<number | null>) | undefined
    /** Each chunk as it arrives. `run()` prints no child output itself; the log of the run gets it either way. */
    readonly onOutput?: ((chunk: Buffer, stream: "stdout" | "stderr") => void) | undefined
    /** Told once, at admission (never at queueing), what the run was given. */
    readonly onStart?: ((at: RunStart) => void) | undefined
    /** The most workers a test run may take; `RunResult.workers` says how many it was given. */
    readonly workers?: number | undefined
    /** Past this many bytes of output the run fails with a reason: output is never cut silently. */
    readonly maxOutputBytes?: number | undefined

    // Facts of the command that its argv does not say. None names a figure.
    /** The child's whole environment instead of this process's (`env` is still added). */
    readonly baseEnv?: NodeJS.ProcessEnv | undefined
    /** Written to the child's stdin, which is then closed. */
    readonly input?: string | undefined
    /** How the worker count reaches a test runner: `argv` when the argv names it (the default), `script` also after `--` of an `npm run`, `none` never. */
    readonly workerFlags?: "argv" | "script" | "none" | undefined
    /** A test run whose script compiles before the runner starts, under the same heap: its parent gets the compiler's cap, not the runner's. */
    readonly compilesFirst?: boolean | undefined
    /** The folder whose sources it judges, when it runs from another one; its figure is kept under it. */
    readonly workloadDir?: string | undefined
    readonly cacheMode?: "cache" | "no-cache" | "unknown" | undefined
    /** False when a stop part way leaves work that running it again does not undo (a publish, a migration, sources a `--fix` rewrites): never smoked. */
    readonly restartable?: boolean | undefined
    /** It serves until it is stopped: once up it books what it takes. */
    readonly server?: boolean | undefined
    /** Its output may carry values of secrets no redactor knows by their shape: none of it goes to the log of the run. */
    readonly privateOutput?: boolean | undefined
    /** Told the child's pid once it started. */
    readonly onSpawn?: ((pid: number) => void) | undefined
}

/** What the ledger keeps of a request: a command's, or a coordinator's, which has no argv. */
export interface RunOpening extends Pick<RunRequest, "label" | "cwd" | "lane" | "parentId" | "retryOf" | "smokeOnly"> {
    readonly kind: Kind | CoordinatorKind
}

/** What a run was given at its admission. */
export interface RunStart {
    readonly startedAt: string
    readonly reservedMb: number
    readonly workers?: number | undefined
}

/** The `reason` of a run that was ended because it did not work for its whole budget (deadline.ts). */
export const TIMED_OUT = "timeout"

/** The `reason` of a smoke stopped at `smoke.maxSeconds`. */
export const SMOKE_LIMIT = "smoke limit"

/** What a run came to. */
export interface RunResult {
    /** The id of its row; of the last one when a smoke was stopped and the command ran again for real. */
    readonly id: string
    readonly state: State
    /** Null when it did not exit by itself (its deadline, a stop). */
    readonly exitCode: number | null
    /** What was read, also of a run that was stopped or did not end cleanly; `state` says whether it is the whole answer. */
    readonly stdout: string
    readonly stderr: string
    /** The peak of its process tree (a container's own peak for `uat`), in MiB; null when it was not measured. */
    readonly peakMb: number | null
    /** Why it did not pass, in one clause: TIMED_OUT, SMOKE_LIMIT, the exit code. */
    readonly reason?: string | undefined
    readonly queuedAt: string
    /** Null when it never started. */
    readonly startedAt: string | null
    readonly endedAt: string
    /** The workers a test run was given. */
    readonly workers?: number | undefined
}

/** Where the MiB a run books come from, best first. `kind` is what the measured jobs of its kind on this host take, `cap` the kind's own limit: with either, nothing measured the command or its family, so it is smoked. */
export type FigureSource = "history" | "partial" | "declared" | "family" | "kind" | "cap"

/** The memory figure of a command (figure.ts). */
export interface Figure {
    readonly mb: number
    readonly source: FigureSource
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
    readonly peakMb: number | null
    readonly reason?: string | undefined
}

/** The table `runs` (ledger.ts). */
export interface Ledger {
    /** Writes the row `queued`, held by this process, before any child exists, and returns its id. A coordinator that books nothing passes no figure. */
    readonly open: (request: RunOpening, figure: Figure | null, mode: RunMode) => string
    /** queued > running, with the child just spawned (a coordinator has none), and the mode the pool admitted it in when that is not the one it was opened with; false when the row is not queued. */
    readonly start: (id: string, child?: RunProcess, mode?: RunMode) => boolean
    /** running (or queued, for a run refused in the queue) > a final state, once; the peak and `figure` land in the same transaction. */
    readonly finish: (id: string, end: RunEnd, figure?: (db: DatabaseSync) => void) => boolean
    /** Marks `lost` every unfinished row whose holder, and child when it has one, are proven gone; returns how many. */
    readonly sweep: () => number
}

/** One step of an orchestrator as its log names it. */
export interface PlannedStep {
    /** Its id among the steps given together. */
    readonly id: string
    /** The words of its command, or its id when it is a judge. */
    readonly label: string
    /** The kind of heavy work it is, where the plan says so; `judge` for a step that starts nothing itself. */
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
