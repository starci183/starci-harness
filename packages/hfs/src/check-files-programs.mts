import fs from "node:fs"
import { indexSpecs, snapshotOf } from "../check/related-specs.mjs"
import { runUnitSpecs, writeLcov } from "../check/test-family.mjs"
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

async function tests(input: Request, scratch: string, index: typeof indexSpecs): Promise<Report> {
    const { repoRoot, files, tracked, execute, explain, coverageDirectory } = input
    if (!tracked.some(file => file.startsWith("be/"))) return unjudged(input, "This app has no back-end unit project.")
    const jest = await index(repoRoot)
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
    const run = await runUnitSpecs({ appRoot: repoRoot, execute, scratch, only: selected, coverage: coverageDirectory !== undefined, workers: selected.length <= 2 ? 1 : undefined })
    const findings = selected.filter(spec => run.specs.get(spec) !== true).map((spec): CheckFinding => ({ code: "JEST_SPEC_FAILED", level: "error", engine: "jest", path: spec,
        message: run.specs.has(spec) ? `${spec} failed.` : `${spec} did not report a result${run.died === undefined ? "" : ` (${run.died})`}.` }))
    if (coverageDirectory && findings.length === 0) writeLcov({ appRoot: repoRoot, coverage: run.coverage, outDir: coverageDirectory })
    return { findings, expanded: selected.filter(spec => !requested.has(spec)), checked: selected.length }
}

/** Runs the named unit specs through the app's own unit project with disposable coverage. */
export async function checkProgramFiles(input: Request, index = indexSpecs): Promise<Report> {
    const scratch = makeTempDir("check-program-files-", { env: input.env })
    try {
        return await tests(input, scratch, index)
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true })
    }
}
