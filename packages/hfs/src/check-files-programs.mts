import fs from "node:fs"
import path from "node:path"
import { createJestEnvironment, installedSpecMerge, snapshotOf } from "../check/test-family.mjs"
import type { CommandRun } from "../check/steps.mjs"
import type { HeavyNodeRun } from "../runtime/scripts/api/node/run-node.mjs"
import type { CheckFinding } from "../runtime/scripts/hfs/check/check.mjs"
import { makeTempDir } from "../runtime/scripts/api/fs/make-temp-dir.mjs"

interface Request {
    gate: "test"
    repoRoot: string
    files: readonly string[]
    tracked: readonly string[]
    env: NodeJS.ProcessEnv
    execute: HeavyNodeRun
    run: CommandRun
    explain: (reason: string) => void
    coverageDirectory?: string
}

interface Report {
    findings: CheckFinding[]
    expanded: string[]
    checked: number
}

function unjudged(input: Request, reason: string): Report {
    input.explain(reason)
    return { findings: [], expanded: [], checked: 0 }
}

async function tests(input: Request, scratch: string, discover: typeof createJestEnvironment): Promise<Report> {
    const { repoRoot, files, tracked, execute, explain, coverageDirectory } = input
    if (!tracked.some(file => file.startsWith("be/"))) return unjudged(input, "This app has no back-end unit project.")
    let singleWorker = false
    const jest = await discover({
        appRoot: repoRoot, side: "be", diagnosticsOnly: true,
        execute: request => {
            const args = request.args.map(arg => arg === "--coverage" && !coverageDirectory ? "--coverage=false" : arg)
            return execute({ ...request, ...(singleWorker ? { workers: 1 } : {}), args: coverageDirectory ? [...args, "--coverageDirectory", path.join(scratch, "coverage")] : args })
        }
    })
    const requested = new Set(files)
    const shared = files.some(file => /^(?:be\/)?(?:package(?:-lock)?\.json|jest\.config\.[^/]+|tsconfig(?:\.[^/]+)?\.json)$/u.test(file))
    const direct = new Set(jest.specs.filter(spec => requested.has(spec) || requested.has(snapshotOf(spec))))
    for (const spec of jest.specs) {
        const source = spec.replace(/\.(?:spec|test)(?=\.[cm]?[jt]sx?$)/u, "")
        if (source !== spec && requested.has(source)) direct.add(spec)
    }
    // A colocated spec never stands for the specs that reach its source through another module.
    const selected = jest.specs.filter(spec => shared || direct.has(spec) || jest.closureOf(spec).some(file => requested.has(file)))
    if (!selected.length) return unjudged(input, "No unit spec or Jest dependency matches the selected files.")
    explain(shared ? "Shared configuration affects every unit spec." : `Jest runs named or colocated specs and every spec that loads a named file (${selected.length} of ${jest.specs.length}).`)
    const dir = path.join(scratch, "reports")
    fs.mkdirSync(dir)
    singleWorker = selected.length <= 2
    const result = await jest.run(selected, dir)
    const reports = jest.readCoverage(dir)
    const bySpec = new Map(reports.map(report => [path.posix.join("be", report.spec), report.passed]))
    const findings: CheckFinding[] = []
    for (const spec of selected) {
        const report = bySpec.get(spec)
        if (report !== true) findings.push({ code: "JEST_SPEC_FAILED", level: "error", engine: "jest", path: spec,
            message: report !== undefined ? `${spec} failed.` : `${spec} did not report a result.` })
    }
    if (result.status !== 0 && !findings.length) throw new Error(`Jest exited with status ${result.status} after reporting its unit specs.`)
    if (coverageDirectory && findings.length === 0) {
        const root = path.join(repoRoot, "be")
        installedSpecMerge(repoRoot)((function* () { for (const report of reports) yield report.sources })(),
            { outDir: coverageDirectory, reportRoot: root, recordRoot: root })
    }
    return { findings, expanded: selected.filter(spec => !requested.has(spec)), checked: selected.length }
}

/** Runs the named unit specs through the app's own unit project with disposable coverage. */
export async function checkProgramFiles(input: Request, discover = createJestEnvironment): Promise<Report> {
    const scratch = makeTempDir("check-program-files-", { env: input.env })
    try {
        return await tests(input, scratch, discover)
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true })
    }
}
