import fs from "node:fs"
import path from "node:path"
import { EXCEPTIONS_FILE } from "../../audit/judge.mjs"
import { CI_WORKFLOW, parityStepsFor, shellArgv } from "../../cache/parity-family.mjs"
import { formatPredictions, predict, readCodecovTargets, readSonarGate } from "../../cache/quality-baselines.mjs"
import { propertiesOf } from "../../cache/sonar-scan-family.mjs"
import type { CommandRun } from "../../cache/steps.mjs"
import { uiAuditFindings } from "../../cache/uiaudit-family.mjs"
import { skillRoot } from "../../runtime/engine/runtime-root.mjs"
import { makeTempDir } from "../../runtime/scripts/api/fs/make-temp-dir.mjs"
import type { HeavyNodeRun } from "../../runtime/scripts/api/node/run-node.mjs"
import { coverageScopeOf, coverageTargetOf } from "../../runtime/scripts/gates/sonar-gate.mjs"
import type { CheckFinding } from "../../runtime/scripts/hfs/check.mjs"
import { parseLcov } from "../../runtime/scripts/hfs/rules/coverage-below.mjs"

/** A direct selection, with the whole tracked path list available for rules spanning several files. */
export interface ProjectFiles {
    gate: string
    repoRoot: string
    tracked: readonly string[]
    files: readonly string[]
    env: NodeJS.ProcessEnv
    execute: HeavyNodeRun
    run: CommandRun
    explain: (reason: string) => void
}

interface Report {
    findings: CheckFinding[]
    expanded: string[]
    checked: number
    lines?: string[]
}

type UnitCoverage = (input: ProjectFiles & { gate: "test"; coverageDirectory: string }) => Promise<Report>

function empty(reason: string): Report {
    return { findings: [], expanded: [], lines: [reason], checked: 0 }
}

function screens(input: ProjectFiles): Report {
    const { touched, findings, capped, pending } = uiAuditFindings({ repoRoot: input.repoRoot, changed: input.files, base: null, explicit: true })
    if (touched.length) input.explain("Gallery records are checked for screens and shapes that use the selected files.")
    const lines = touched.length ? [] : ["No linked gallery screen or shape was judged."]
    if (pending?.length) lines.push("Pending screens excluded: " + pending.join(", "))
    if (capped?.length) lines.push("Incomplete import walk: " + capped.join(", "))
    return { findings, expanded: touched, checked: touched.length, lines }
}

async function audit(input: ProjectFiles): Promise<Report> {
    const { repoRoot, tracked, files, env } = input
    const isAuditInput = (file: string) => file === CI_WORKFLOW || file === EXCEPTIONS_FILE || /(?:^|\/)package(?:-lock)?\.json$/u.test(file)
    if (!files.some(isAuditInput)) return empty("No selected file changes the dependency audit inputs. No registry request.")
    const steps = parityStepsFor(repoRoot).filter(step => step.family === "audit")
    if (steps.length !== 1 || !steps[0]) return empty("The app has no unique production audit step.")
    const command = steps[0].run
    if (!/^npx --no-install starci app audit(?: --omit-dev)? --level=(?:info|low|moderate|high|critical)$/u.test(command)) {
        return empty("The audit command differs from the managed production audit. Check the workflow.")
    }
    const expanded = tracked.filter(file => !files.includes(file) && isAuditInput(file))
    input.explain("npm audit asks the registry about the dependency graph of the entire lockfile.")
    const result = await input.run({ kind: "install", label: "app check audit", cwd: repoRoot, argv: shellArgv(command, process.platform, env), env })
    if (result.error || result.status === null) throw new Error("The production audit did not complete.")
    const findings = result.status === 0 ? [] : [{ code: "CI_PARITY_STEP_FAILED", level: "error", engine: "audit", path: CI_WORKFLOW,
        message: "Production dependency audit failed. Run " + command + " to see the complete report." }]
    return { checked: 1, findings, expanded }
}

function predictions(input: ProjectFiles, lcov: string): { lines: string[]; count: number } {
    const { files, repoRoot, gate } = input
    const read = (name: string) => fs.readFileSync(path.join(repoRoot, name), "utf8")
    const parsed = parseLcov(lcov)
    const measured = coverageTargetOf(coverageScopeOf(propertiesOf(read("sonar-project.properties"))))
    const changed: Record<string, number[]> = {}
    const coverage: Record<string, { instrumented: number[]; covered: number[] }> = {}
    if (parsed.problems.length) throw new Error("Invalid coverage report from the selected tests.")
    for (const record of parsed.records) {
        if (record.problems.length) throw new Error("Invalid source record in the selected coverage.")
        const source = String(record.source).replaceAll("\\", "/")
        const key = path.isAbsolute(source) ? path.relative(repoRoot, source).split(path.sep).join("/") : source
        const file = key.startsWith("be/") ? key : "be/" + key
        if (!files.includes(file) || !measured(file)) continue
        const points = Array.from(record.lines as Map<string, number>)
        if (!points.length) continue
        const instrumented = points.map(([line]) => Number(line))
        changed[file] = instrumented
        coverage[file] = { instrumented, covered: points.filter(([, hits]) => hits > 0).map(([line]) => Number(line)) }
    }
    const metrics = predict({ changed, coverage, measured, baseCoverage: undefined, clones: [],
        gate: readSonarGate(fs.readFileSync(path.join(skillRoot, "knowledge", "sonar-gate.yaml"), "utf8")),
        targets: readCodecovTargets(read("codecov.yml")) })
    const selected = metrics.filter(entry => entry.provider === gate && entry.metric.endsWith("coverage"))
    const lines = formatPredictions(selected).map(line => line.replaceAll("changed lines", "selected lines").replace("new-code coverage", "selected coverage").replace("patch coverage", "selected coverage"))
    return { lines, count: Object.keys(coverage).length }
}

async function collectOnce(input: ProjectFiles, collect: UnitCoverage) {
    const coverageDirectory = makeTempDir("files-coverage-")
    try {
        const result = await collect({ ...input, gate: "test", coverageDirectory })
        const file = path.join(coverageDirectory, "lcov.info")
        const lcov = result.checked && !result.findings.length && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined
        return { result, lcov }
    } finally {
        fs.rmSync(coverageDirectory, { recursive: true, force: true })
    }
}

/** One invocation and one file selection. Keep only its fresh output until the last consumer returns. */
export function selectedCoverage(collect: UnitCoverage) {
    let pending: ReturnType<typeof collectOnce> | undefined
    return async (input: ProjectFiles): Promise<Report> => {
        if (pending) input.explain("Shares the Jest run for this selection.")
        pending ??= collectOnce(input, collect)
        const { result, lcov } = await pending
        if (input.gate === "test") return result
        input.explain("Related unit suites supply local coverage for selected sources. No scanner upload or project verdict.")
        if (!lcov) return { ...result, checked: 0, lines: ["No fresh coverage available for selected sources."] }
        const { lines, count } = predictions(input, lcov)
        return { ...result, checked: count, lines }
    }
}

/** Run only the requested diagnostics. No check session or previous coverage data participates. */
export async function checkProjectFiles(input: ProjectFiles, collect?: UnitCoverage): Promise<Report> {
    switch (input.gate) {
        case "uiaudit": return screens(input)
        case "audit": return audit(input)
        case "sonar":
        case "codecov":
            if (!collect) throw new Error("The selected quality gate needs a unit runner.")
            return selectedCoverage(collect)(input)
        default: throw new Error("Unsupported project gate " + input.gate)
    }
}
