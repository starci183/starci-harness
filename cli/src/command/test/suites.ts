import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { heavyCommand } from "./run-checks.js"
import { Refusal } from "../../shared/errors.js"
import { repositoryRoot } from "../../shared/git.js"
import { evidenceTail } from "../../shared/output.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/** The world kinds a person asks for; each runs through the app's own `test:<kind>` script, so the typecheck of the tests comes first. */
export type WorldKind = "integration" | "e2e" | "contract"

/** The variable that asks for more than one spec file at a time (`--workers`); `@starci/test-world` and `@starci/jest-preset` read it. */
export const WORKERS_ENV = "STARCI_TEST_WORLD_WORKERS"
/** The variable naming the json file the runner writes its report to. */
export const REPORT_ENV = "STARCI_TEST_REPORT"

/** One line of the runner's report: a spec file that ran, failed, or was skipped for want of a sandbox. */
export interface WorldLine {
    readonly spec: string
    readonly kind: string
    readonly outcome: "ran" | "failed" | "skipped"
    readonly ms: number
    readonly why: string
}

interface WorldData {
    readonly kind: WorldKind
    readonly argv: readonly string[]
    readonly cwd: string
    /** The workers `--workers` asked for; undefined when the app's `tests:` block of application-stacks.yaml decides. */
    readonly workers: number | undefined
    readonly specs: readonly string[]
    readonly ran: number
    readonly failed: number
    readonly skipped: number
    readonly lines: readonly WorldLine[]
    readonly summary: string
    readonly exitCode: number | null
    readonly timedOut: boolean
    readonly verdict: "passed" | "failed"
    readonly output: string
}

/** The workers `--workers` names: a positive integer; undefined when it is not given, so the app's `tests:` block of application-stacks.yaml (one when absent) decides. */
export const workersOf = (given: string | undefined): number | undefined => {
    if (given === undefined) return undefined
    const workers = Number(given)
    if (!Number.isInteger(workers) || workers < 1) throw new Refusal("TEST_WORLD_WORKERS", `--workers is a positive integer, got "${given}"`)
    return workers
}

/** A spec named on the command line as a jest path pattern: forward slashes (jest maps them to the platform separator) and every regex character escaped, so a path or a part of one matches literally. */
export const specPattern = (spec: string): string => {
    if (!spec.trim()) throw new Refusal("TEST_WORLD_SPEC", "--spec needs a file path or a nonempty part of one")
    return spec.replaceAll("\\", "/").replace(/[.*+?^${}()|[\]]/g, "\\$&")
}

/** Select exactly one Jest project, even when a person's file filter follows its name. */
export const suiteArgv = (kind: WorldKind, specs: readonly string[]): readonly string[] => [
    "npm",
    "run",
    "test:" + kind,
    ...(specs.length === 0 ? [] : ["--", "--testPathPattern=" + specs.map(specPattern).join("|")]),
]

/**
 * The command and the environment of one run: the app's script, the named specs as ONE `--testPathPattern=` flag after `--`, and the worker setting
 * in the environment. The flag is joined with `=`: npm appends the arguments to the end of the script, which ends in
 * `jest --selectProjects <kind>`, and a bare path there was read as one more project name, so every spec of the kind ran.
 */
export const worldRun = (kind: WorldKind, flags: { readonly spec: readonly string[]; readonly workers: number | undefined }, report: string): { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> } => ({
    argv: suiteArgv(kind, flags.spec),
    env: { [REPORT_ENV]: report, ...(flags.workers === undefined ? {} : { [WORKERS_ENV]: String(flags.workers) }) },
})

/** The lines of a runner report file, an empty list when the run wrote none (the typecheck failed, or no spec was selected). */
export const linesOf = (text: string): readonly WorldLine[] => {
    try {
        const parsed: unknown = JSON.parse(text)
        const lines: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "lines") : undefined
        return Array.isArray(lines) ? (lines as WorldLine[]) : []
    } catch {
        return []
    }
}

const seconds = (ms: number): string => (ms < 1000 ? `${String(Math.round(ms))}ms` : `${(ms / 1000).toFixed(1)}s`)

/** All requested paths must have run, even when Jest itself exits successfully after a retry or skip. */
export const suitePassed = (lines: readonly WorldLine[], specs: readonly string[]): boolean =>
    lines.length > 0 && lines.every((line) => line.outcome === "ran") &&
    specs.every((spec) => {
        const pattern = new RegExp(specPattern(spec), "i")
        return lines.some((line) => pattern.test(line.spec))
    })

/** One row per selected file, then the counts and their combined execution time. */
export const reportOf = (lines: readonly WorldLine[]): string => {
    const count = (outcome: WorldLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).length
    const spent = lines.reduce((total, line) => total + (line.outcome === "skipped" ? 0 : line.ms), 0)
    const mark = { failed: "FAILED  ", skipped: "skipped ", ran: "ran     " }
    const rows = lines.map((line) => `${mark[line.outcome]}${line.spec}  ${line.outcome === "skipped" ? line.why : `${seconds(line.ms)}, ${line.why}`}`)
    const skipped = count("skipped") === 0 ? "" : `, ${String(count("skipped"))} skipped`
    return [...rows, `${String(lines.length)} spec file(s): ${String(count("ran"))} ran, ${String(count("failed"))} failed${skipped}; ${seconds(spent)} spent`].join("\n")
}

/** On request only (`e2e-in-automatic-gate`). The app's script typechecks the tests before running the selected Jest project. */
const worldVerb = (kind: WorldKind) =>
    defineVerb({
        path: ["test", kind],
        summary: `run the selected ${kind} specs locally on request, on the app's data slots with exclusive specs alone. Omit --spec for the whole suite`,
        effect: "local-write",
        roles: EVERYONE,
        schema: `starci/test-${kind}`,
        flags: {
            spec: { kind: "list", summary: "run this spec file (path or literal part of a path, repeatable)" },
            workers: { kind: "string", summary: "run this many spec files at once, each on a data slot of its own, instead of the workers application-stacks.yaml declares for the kind" },
        },
        run: async (context, flags) => {
            const root = await repositoryRoot(context.cwd)
            const workers = workersOf(flags.workers)
            // an empty contract folder must not read as a passed suite: the preset then registers no project at all
            if (kind === "contract" && !hasContractSpecs(root)) {
                const summary = "No contract specs in be/src/tests/contract/. No suite ran."
                const data: WorldData = { kind, argv: [], cwd: root, workers, specs: [], ran: 0, failed: 0, skipped: 0, lines: [], summary, exitCode: 1, timedOut: false, verdict: "failed", output: "" }
                return { data, message: summary, exitCode: 1 }
            }
            const folder = mkdtempSync(join(tmpdir(), "starci-test-"))
            const reportFile = join(folder, "report.json")
            try {
                const { argv, env } = worldRun(kind, { spec: flags.spec, workers }, reportFile)
                const run = await heavyCommand(argv, root, { env, compilesFirst: true })
                let text = ""
                try {
                    text = readFileSync(reportFile, "utf8")
                } catch {
                    // the run wrote no report: the typecheck of the tests failed first, or jest found no spec
                }
                const lines = linesOf(text)
                const verdict = run.exitCode === 0 && suitePassed(lines, flags.spec) ? "passed" : "failed"
                const count = (outcome: WorldLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).length
                const output = evidenceTail(run.stdout, run.stderr)
                const data: WorldData = {
                    kind,
                    argv,
                    cwd: root,
                    workers,
                    specs: flags.spec,
                    ran: count("ran"),
                    failed: count("failed"),
                    skipped: count("skipped"),
                    lines,
                    summary: lines.length === 0 ? "no spec file ran" : reportOf(lines),
                    exitCode: run.exitCode,
                    timedOut: run.timedOut,
                    verdict,
                    output,
                }
                const ran = `${argv.join(" ")} exited ${String(run.exitCode)} (${verdict})${run.timedOut ? ", killed at the deadline" : ""}`
                return { data, message: [data.summary, ran, ...(verdict === "failed" ? [output] : [])].join("\n"), exitCode: verdict === "passed" ? 0 : 1 }
            } finally {
                rmSync(folder, { recursive: true, force: true })
            }
        },
    })

export const testIntegrationVerb = worldVerb("integration")
export const testE2eVerb = worldVerb("e2e")
export const testContractVerb = worldVerb("contract")

/** Empty layers must be visible even when the preset has only registered unit. */
export const hasContractSpecs = (root: string): boolean =>
    globSync("be/src/tests/contract/**/*.contract-spec.ts", { cwd: root, withFileTypes: true }).some((file) => file.isFile())
