import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import type { HeavyRules, TestRunSizing } from "./rules.js"
import type { RunRequest } from "./types.js"

/**
 * What a heavy child is started with: its heap cap, the workers of a test run and the cap of each, and the line that names the cause when one of them was
 * reached. Its booking is the pool's affair (pool.ts); these are the limits of the process itself.
 */

/** `inherited` NODE_OPTIONS with its `--max-old-space-size` replaced by `mb`. */
export const withHeap = (inherited: string, mb: number): string => `${inherited.replaceAll(/--max-old-space-size=\d+/g, "").trim()} --max-old-space-size=${String(mb)}`.trim()

/**
 * The script a test run's parent preloads (`--require`). Jest forks its workers with the parent's environment and flags, so the parent's heap would be
 * every worker's; this gives each fork the worker cap as its heap instead and drops itself from the fork's NODE_OPTIONS.
 */
const WORKER_HEAP_FILE = "starci-jest-worker-heap-1.cjs"
const WORKER_HEAP_SOURCE = `const cp = require("node:child_process")
const mb = Number(process.env.STARCI_WORKER_HEAP_MB)
const ours = /--require[= ](?:"[^"]*starci-jest-worker-heap[^"]*"|\\S*starci-jest-worker-heap\\S*)/g
if (mb > 0) {
  const fork = cp.fork
  cp.fork = function (file, ...rest) {
    const at = rest.findIndex((part) => part !== null && typeof part === "object" && !Array.isArray(part))
    const given = at < 0 ? {} : rest[at]
    const env = given.env ?? process.env
    const kept = (env.NODE_OPTIONS ?? "").replace(/--max-old-space-size=\\d+/g, "").replace(ours, "").trim()
    const options = { ...given, execArgv: (given.execArgv ?? process.execArgv).filter((flag) => !flag.startsWith("--max-old-space-size")), env: { ...env, NODE_OPTIONS: \`\${kept} --max-old-space-size=\${mb}\`.trim() } }
    if (at < 0) rest.push(options)
    else rest[at] = options
    return fork.call(this, file, ...rest)
  }
}
`

/** Writes the preload once and returns its path, slash-separated so NODE_OPTIONS takes it on any host. */
const workerHeapPreload = (): string => {
    const file = join(tmpdir(), WORKER_HEAP_FILE)
    if (!existsSync(file) || readFileSync(file, "utf8") !== WORKER_HEAP_SOURCE) writeFileSync(file, WORKER_HEAP_SOURCE)
    return file.replaceAll("\\", "/")
}

/**
 * The variable naming the workers a test run was admitted with. Jest and vitest get them as `--maxWorkers` (`testWorkerArgs`); a runner the argv does not
 * name (a package's `npm test` running `node --test`) reads it and runs that many spec processes at once, never the cores less one it would take unbounded.
 */
export const TEST_WORKERS_ENV = "STARCI_TEST_WORKERS"

/**
 * The environment a test run's parent takes from its sizing: NODE_OPTIONS with the parent's heap and the preload that gives each worker the worker
 * cap as its heap, STARCI_WORKER_HEAP_MB for it, and TEST_WORKERS_ENV.
 */
export const testRunEnv = (sizing: TestRunSizing, inherited: string, preload: string = workerHeapPreload()): Readonly<Record<string, string>> => ({
    NODE_OPTIONS: `${withHeap(inherited, sizing.parentMb)} --require=${preload}`,
    STARCI_WORKER_HEAP_MB: String(sizing.workerMb),
    [TEST_WORKERS_ENV]: String(sizing.workers),
})

/** The test runners that take their workers as flags. */
const RUNNER = /^(jest|vitest)(?:\.[cm]?js)?$/

/**
 * The argv of a test runner (jest or vitest, named in the argv) with `--maxWorkers` of the sizing it was admitted with and, for jest,
 * `--workerIdleMemoryLimit` at the worker cap (a worker that grows past it is recycled), each unless the argv sets it already. An argv that
 * names neither runner is returned as it is, but for node's own runner (`node --test`), which takes them as `--test-concurrency`.
 */
export const testWorkerArgs = (argv: readonly string[], sizing: TestRunSizing): readonly string[] => {
    const runner = argv.map((part) => RUNNER.exec(basename(part))?.[1]).find((name) => name !== undefined)
    const sets = (flag: string): boolean => argv.some((part) => part.startsWith(flag))
    if (runner === undefined) {
        const at = argv.indexOf("--test")
        const own = argv.slice(0, Math.max(at, 0)).some((part) => /^node(?:\.exe)?$/iu.test(basename(part)))
        return own && !sets("--test-concurrency") ? argv.toSpliced(at + 1, 0, `--test-concurrency=${String(sizing.workers)}`) : argv
    }
    return [...argv, ...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(sizing.workers)}`]), ...(runner !== "jest" || sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`])]
}

/**
 * The argv of a test run with the workers it was sized to, as `workerFlags` says they reach the runner: `testWorkerArgs`, and with `script` also after the `--` of
 * an `npm run <script>` (a release gate's `test:integration`, wrapped in `cmd.exe /c` on Windows). A run asked to stay in one process has none.
 */
export const sizedArgv = (request: Pick<RunRequest, "argv" | "workerFlags">, sizing: TestRunSizing | undefined): readonly string[] => {
    const { argv, workerFlags = "argv" } = request
    if (sizing === undefined || workerFlags === "none" || argv.includes("--runInBand") || argv.includes("-i")) return argv
    const named = testWorkerArgs(argv, sizing)
    const script = argv.findIndex((part, at) => /^npm(?:\.cmd)?$/u.test(basename(part)) && argv[at + 1] === "run")
    if (named !== argv || workerFlags !== "script" || script < 0) return named
    const sets = (flag: string): boolean => argv.slice(script).some((part) => part.startsWith(flag))
    const flags = [...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(sizing.workers)}`]), ...(sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`])]
    return flags.length === 0 ? argv : [...argv, ...(argv.slice(script).includes("--") ? [] : ["--"]), ...flags]
}

/** The limits one child runs under. */
export interface ChildLimits {
    /** The heap cap of its node process (a test run's parent), in MiB. */
    readonly heapMb: number
    readonly test?: TestRunSizing | undefined
}

/** The heap-exhaustion signatures of node and jest in a command's output. */
const HEAP_EXHAUSTED = /heap out of memory|ERR_WORKER_OUT_OF_MEMORY|ran out of memory/i

/** Whether a command's output shows it ran out of heap. */
export const ranOutOfHeap = (output: string): boolean => HEAP_EXHAUSTED.test(output)

/** The line that names the cause when a command's output shows it ran out of memory: the caps it ran under and the memory free at its admission. Empty otherwise. */
export const oomNote = (output: string, limits: ChildLimits, freeMb: number): string => {
    if (!ranOutOfHeap(output)) return ""
    const workers = limits.test === undefined ? "" : ` (workers ${String(limits.test.workerMb)} MB each)`
    return `starci: heap cap ${String(limits.heapMb)} MB reached${workers}; free RAM was ${String(freeMb)} MB at admission; the caps are in .config/heavy.yaml\n`
}

/** The limits @starci/hfs reads from its environment, from their one owner here: the heap of its ESLint children, their time budget and that of the boot proof's worker. */
export const hfsLimitsEnv = (rules: HeavyRules): Readonly<Record<string, string>> => ({
    STARCI_ESLINT_HEAP_MB: String(rules.caps.eslint.capMb),
    STARCI_BOOT_PROOF_TIMEOUT_MS: String(rules.bootProofTimeoutSeconds * 1000),
    ...(rules.timeoutMinutes.eslint === undefined ? {} : { STARCI_ESLINT_TIMEOUT_MINUTES: String(rules.timeoutMinutes.eslint) }),
    ...(rules.timeoutMinutesPer1000Files.eslint === undefined ? {} : { STARCI_ESLINT_MINUTES_PER_1000_FILES: String(rules.timeoutMinutesPer1000Files.eslint) }),
})
