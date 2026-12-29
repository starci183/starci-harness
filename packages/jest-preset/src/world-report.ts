import fs from "node:fs"
import path from "node:path"

/** The file a run writes its report (json) to, for the CLI verb that started it. */
export const REPORT_ENV = "STARCI_TEST_REPORT"

/** Whether a spec file declares itself exclusive: its `useTestWorld(...)` call carries `exclusive: true` (a latency budget, a soak, a load run), so it runs alone. */
export function isExclusive(spec: string): boolean {
  try {
    return /\buseTestWorld\s*(?:<[^>]*>)?\s*\([\s\S]{0,4000}?\bexclusive\s*:\s*true\b/.test(fs.readFileSync(spec, "utf8"))
  } catch {
    return false
  }
}

/** The nearest ancestor of `from` (itself included) that holds a `.starcistacks` folder: the app root; undefined when there is none. */
export function appRootOf(from: string): string | undefined {
  for (let at = path.resolve(from); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, ".starcistacks"))) return at
    if (path.dirname(at) === at) return undefined
  }
}

/** What one finished spec file proves: only a file that ran whole and passed at once is green. */
export type Verdict = "green" | "red" | "skipped" | "cut"

/** What the runner reads of a jest file result. */
interface FileResult {
  readonly numFailingTests: number
  readonly numPassingTests: number
  readonly numPendingTests: number
  readonly testExecError?: unknown
  readonly testResults?: readonly { readonly invocations?: number }[]
}

/**
 * `cut`: the run was interrupted. `skipped`: a live spec left a test unrun (no sandbox), which proves no whole file. `red`: a failure, no result, nothing passed, or a
 * test that passed only after a retry.
 */
export function verdictOf(result: FileResult | undefined, { sandboxed, cut }: { readonly sandboxed: boolean; readonly cut: boolean }): Verdict {
  if (cut) return "cut"
  if (result === undefined || result.numFailingTests > 0 || result.testExecError !== undefined) return "red"
  if (sandboxed && result.numPendingTests > 0) return "skipped"
  if (result.numPassingTests === 0 || (result.testResults ?? []).some((test) => (test.invocations ?? 1) > 1)) return "red"
  return "green"
}

/** One line of a run's report. */
export interface ReportLine {
  readonly spec: string
  readonly kind: string
  readonly outcome: "ran" | "failed" | "skipped"
  readonly ms: number
  readonly why: string
}

/** A duration as `4.2s`, `850ms` or `2m03s`. */
export function duration(ms: number): string {
  if (ms < 1000) return `${String(Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${String(Math.floor(ms / 60_000))}m${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`
}

/** The text of one report line. */
export function reportLine(line: ReportLine): string {
  const mark = { failed: "FAILED", skipped: "skipped", ran: "ran   " }[line.outcome]
  const note = line.outcome === "skipped" ? line.why : `${duration(line.ms)}, ${line.why}`
  return `  ${mark}${mark === "skipped" ? " " : "  "}${line.spec}  (${note})`
}

/** The one-line summary of a run's lines: counts and combined durations. */
export function summary(lines: readonly ReportLine[]): string {
  const count = (outcome: ReportLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).length
  const total = (outcome: ReportLine["outcome"]): number => lines.filter((line) => line.outcome === outcome).reduce((sum, line) => sum + line.ms, 0)
  const spent = total("ran") + total("failed")
  const skipped = count("skipped") === 0 ? "" : `, ${String(count("skipped"))} skipped`
  return `starci test: ${String(lines.length)} spec file(s), ${String(count("ran"))} ran, ${String(count("failed"))} failed${skipped}; ${duration(spent)} spent`
}
