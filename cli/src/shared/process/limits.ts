import { basename } from "node:path"
import type { Kind, RunRequest } from "./types.js"

/** What a child is started with: how long it may go without working, the heap of a node tool, and the workers of a test run. Each is one rule for every computer. */

/** How many minutes a kind may go without working (deadline.ts). One that is not named may serve, or wait for a daemon, for as long as it likes. */
const IDLE_MINUTES: Readonly<Partial<Record<Kind, number>>> = { install: 15, tsc: 10, eslint: 10 }

/** The budget without work of a run, in ms: its caller's, else that of its kind. */
export const budgetMsOf = ({ kind, timeoutMs }: Pick<RunRequest, "kind" | "timeoutMs">): number | undefined => {
    const minutes = IDLE_MINUTES[kind]
    return timeoutMs ?? (minutes === undefined ? undefined : minutes * 60_000)
}

/** The most that runs side by side on `cores`: half of them, at most four and at least one. It holds for the children of one command and for the workers of one test run. */
export const sideBySide = (cores: number): number => Math.max(1, Math.min(4, Math.floor(cores / 2)))

/** The workers of a test run: `sideBySide`, or fewer when its caller asks for fewer; undefined for any other kind. */
export const workersOf = ({ kind, workers }: Pick<RunRequest, "kind" | "workers">, cores: number): number | undefined =>
    kind === "test" ? Math.max(1, Math.min(workers ?? Infinity, sideBySide(cores))) : undefined

/** The heap a node tool may grow to, in MiB. It takes what it needs and no more: the largest builds of an app were seen over 8 GB. */
const HEAP_MB = 12_288
const HEAP = /--max-old-space-size[= ](\d+)/u

/** The heap cap `options` (a NODE_OPTIONS) names, in MiB. */
const heapIn = (options: string): number | undefined => {
    const named = HEAP.exec(options)?.[1]
    return named === undefined ? undefined : Number(named)
}

/** NODE_OPTIONS of a child: `inherited`, with a heap cap when it names none. */
export const nodeOptions = (inherited: string): string => (heapIn(inherited) === undefined ? `${inherited} --max-old-space-size=${String(HEAP_MB)}`.trim() : inherited)

/**
 * The variable naming the workers a test run was given. Jest and vitest get them as `--maxWorkers` (`testWorkerArgs`); a runner the argv does not
 * name (a package's `npm test` running `node --test`) reads it and runs that many spec processes at once, never the cores less one it would take unbounded.
 */
export const TEST_WORKERS_ENV = "STARCI_TEST_WORKERS"

/** The size past which jest starts a worker afresh between two spec files: one keeps what every file it ran has loaded. */
const WORKER_LIMIT = "1536MB"

const runnerFlags = (workers: number, isJest: boolean, sets: (flag: string) => boolean): readonly string[] =>
    [...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(workers)}`]), ...(!isJest || sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${WORKER_LIMIT}`])]

/** The test runners that take their workers as flags. */
const RUNNER = /^(jest|vitest)(?:\.[cm]?js)?$/

/**
 * The argv of a test runner (jest or vitest, named in the argv) with its `workers` as `--maxWorkers` and, for jest, the limit of each, unless the argv sets them
 * already. An argv that names neither runner is returned as it is, but for node's own runner (`node --test`), which takes them as `--test-concurrency`.
 */
export const testWorkerArgs = (argv: readonly string[], workers: number): readonly string[] => {
    const runner = argv.map((part) => RUNNER.exec(basename(part))?.[1]).find((name) => name !== undefined)
    const sets = (flag: string): boolean => argv.some((part) => part.startsWith(flag))
    if (runner !== undefined) return [...argv, ...runnerFlags(workers, runner === "jest", sets)]
    const at = argv.indexOf("--test")
    const own = argv.slice(0, Math.max(at, 0)).some((part) => /^node(?:\.exe)?$/iu.test(basename(part)))
    return own && !sets("--test-concurrency") ? argv.toSpliced(at + 1, 0, `--test-concurrency=${String(workers)}`) : argv
}

/**
 * The argv of a run with the workers it was given, as `workerFlags` says they reach the runner: `testWorkerArgs`, and with `script` also after the `--` of
 * an `npm run <script>` (a release gate's `test:integration`, wrapped in `cmd.exe /c` on Windows). A run asked to stay in one process has none.
 */
export const argvOf = (request: Pick<RunRequest, "argv" | "workerFlags">, workers: number | undefined): readonly string[] => {
    const { argv, workerFlags = "argv" } = request
    if (workers === undefined || workerFlags === "none" || argv.includes("--runInBand") || argv.includes("-i")) return argv
    const named = testWorkerArgs(argv, workers)
    const script = argv.findIndex((part, at) => /^npm(?:\.cmd)?$/u.test(basename(part)) && argv[at + 1] === "run")
    if (named !== argv || workerFlags !== "script" || script < 0) return named
    const flags = runnerFlags(workers, true, (flag) => argv.slice(script).some((part) => part.startsWith(flag)))
    return flags.length === 0 ? argv : [...argv, ...(argv.slice(script).includes("--") ? [] : ["--"]), ...flags]
}

/** The heap-exhaustion signatures of node and jest in a command's output. */
const HEAP_EXHAUSTED = /heap out of memory|ERR_WORKER_OUT_OF_MEMORY|ran out of memory/i

/** The line that names the cause when a command's output shows that node ran out of the heap `options` gave it; empty otherwise. */
export const heapNote = (output: string, options: string): string =>
    HEAP_EXHAUSTED.test(output) ? `starci: heap cap ${String(heapIn(options))} MB reached; NODE_OPTIONS=--max-old-space-size=<MiB> sets another\n` : ""

/** The time budgets @starci/hfs reads from its environment: that of its ESLint children, which grows with their files, and that of the worker of its boot proof. */
export const HFS_BUDGETS: Readonly<Record<string, string>> = {
    STARCI_ESLINT_TIMEOUT_MINUTES: String(IDLE_MINUTES.eslint),
    STARCI_ESLINT_MINUTES_PER_1000_FILES: "5",
    STARCI_BOOT_PROOF_TIMEOUT_MS: "300000",
}
