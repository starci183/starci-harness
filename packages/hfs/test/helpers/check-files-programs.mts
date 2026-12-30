import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type * as TypeScript from "typescript"
import { programsOf } from "../../cache/app-families.mjs"
import { builtPackagesOf, programsWithBuiltReads } from "../../cache/built-packages.mjs"
import { createJestEnvironment, installedSpecMerge, snapshotOf } from "../../cache/test-family.mjs"
import { createTscRunner, parseTscOutput, readsOf, type TypesProgram } from "../../cache/types-family.mjs"
import type { CommandRun } from "../../cache/steps.mjs"
import { unmovedDeclaration, type Selection } from "../../cache/exported-types.mjs"
import { git, gitBytes } from "../../cache/git.mjs"
import { mergeBase } from "../../runtime/scripts/api/git/merge-base.mjs"
import type { HeavyNodeRun } from "../../runtime/scripts/api/node/run-node.mjs"
import type { CheckFinding } from "../../runtime/scripts/hfs/check.mjs"
import { makeTempDir } from "../../runtime/scripts/api/fs/make-temp-dir.mjs"

interface Request {
    gate: "types" | "test"
    repoRoot: string
    files: readonly string[]
    tracked: readonly string[]
    env: NodeJS.ProcessEnv
    execute: HeavyNodeRun
    run: CommandRun
    explain: (reason: string) => void
    outcomes?: Map<string, boolean>
    coverageDirectory?: string
    /** The resident worker's limit: a larger unit selection is answered as `cold` and not run. */
    residentSpecs?: number
    /** The unit specs the resident worker already selected. */
    selected?: readonly string[]
}

interface Report {
    findings: CheckFinding[]
    expanded: string[]
    checked: number
    cold?: string[]
}

function unjudged(input: Request, reason: string): Report {
    input.explain(reason)
    return { findings: [], expanded: [], checked: 0 }
}

const SOURCE = /\.(?:[cm]?[jt]sx?|json)$/iu

/** The text each of `files` had at `commit`, read in one git process. */
function textsAt(repoRoot: string, commit: string, files: readonly string[]): string[] {
    if (!files.length) return []
    const answer = gitBytes(repoRoot, ["cat-file", "--batch"], files.map(file => `${commit}:./${file}\n`).join(""))
    if (!answer.ok) throw new Error("git could not read the base contents.")
    let at = 0
    return files.map(file => {
        const end = answer.stdout.indexOf(10, at)
        const size = Number(answer.stdout.subarray(at, end).toString().split(" ")[2])
        if (end < 0 || !Number.isInteger(size)) throw new Error(`git has no base content for ${file}.`)
        const text = answer.stdout.subarray(end + 1, end + 1 + size).toString("utf8")
        at = end + size + 2
        return text
    })
}

/**
 * Which named sources differ from the merge base of HEAD with the trunk, and what every differing source held there. Never the previous run: a committed
 * change still counts, and a cold and a resident check answer alike. Without a base every named source counts as changed.
 */
function sinceTrunk(repoRoot: string, env: NodeJS.ProcessEnv, sources: readonly string[]): Selection {
    const absolute = (file: string) => path.resolve(repoRoot, file)
    const files = sources.map(absolute)
    let base: string | null = null
    for (const ref of [env.STARCI_BASE_REF?.trim(), "origin/dev", "origin/main", "main"]) {
        if (ref) base = mergeBase(repoRoot, "HEAD", ref)
        if (base) break
    }
    if (!base) return { files, changed: files, base: null }
    const listed = (args: string[]) => {
        const answer = git(repoRoot, args)
        if (!answer.ok) throw new Error("git could not compare the work tree with its base.")
        return answer.stdout.split("\0").filter(Boolean)
    }
    const added = new Set(listed(["ls-files", "--others", "--exclude-standard", "-z"]).filter(file => SOURCE.test(file)))
    const held: string[] = []
    const diff = listed(["diff", "--name-status", "--no-renames", "--relative", "-z", base])
    for (let at = 0; at + 1 < diff.length; at += 2) {
        const file = diff[at + 1] ?? ""
        if (!SOURCE.test(file)) continue
        if (diff[at] === "A") added.add(file)
        else held.push(file)
    }
    const changed = sources.filter(file => added.has(file) || held.includes(file)).map(absolute)
    if (!changed.length) return { files }
    const texts = textsAt(repoRoot, base, held)
    return { files, changed, base: Object.fromEntries([
        ...[...added].map(file => [absolute(file), null] as const),
        ...held.map((file, at) => [absolute(file), texts[at] ?? ""] as const)
    ]) }
}

/** The workspace programs of the app. A diagnostic starts at the workspace itself; the whole-gate cache keys root packages together. */
function workspacePrograms(repoRoot: string, tracked: readonly string[]): TypesProgram[] {
    const paths = new Set(tracked)
    const read = (file: string) => paths.has(file) ? fs.readFileSync(path.join(repoRoot, file), "utf8") : undefined
    return programsOf(tracked, read).map(program => ({ ...program, reads: [path.posix.dirname(program.tsconfig)] }))
}

/** True when every one of `changed` declares, told from its own two texts, what it declared at the base: then no program has to be built. */
function declaresTheSame(repoRoot: string, program: TypesProgram, changed: readonly string[], base: Readonly<Record<string, string | null>>): boolean {
    const config = path.resolve(repoRoot, program.tsconfig)
    const ts = createRequire(path.join(path.dirname(config), "package.json"))("typescript") as typeof TypeScript
    const read = ts.readConfigFile(config.split(path.sep).join("/"), ts.sys.readFile)
    if (read.error !== undefined) return false
    const { options } = ts.parseJsonConfigFileContent(read.config, { ...ts.sys, readDirectory: () => [] }, path.dirname(config), undefined, config)
    return changed.every(file => {
        const before = base[file]
        return typeof before === "string" && fs.existsSync(file) && unmovedDeclaration(ts, options, file, fs.readFileSync(file, "utf8"), before) !== null
    })
}

/**
 * The files beyond `input.files` that a change of their exported types reaches, for a tool that judges files and not programs (lint). The same base and the
 * same walk as the type check, run by the app's compiler in its own child, and only when the changed files' own declarations do not settle it.
 */
export async function dependantFiles(input: Pick<Request, "repoRoot" | "files" | "tracked" | "env" | "execute" | "explain">): Promise<string[]> {
    const { repoRoot, files, tracked, env, execute, explain } = input
    const sources = files.filter(file => /\.[cm]?[jt]sx?$/iu.test(file))
    if (!sources.length) return []
    const selection = sinceTrunk(repoRoot, env, sources)
    const { changed, base } = selection
    if (!changed?.length) return []
    const found = new Set<string>()
    const scratch = makeTempDir("check-program-files-", { env })
    try {
        for (const [index, program] of workspacePrograms(repoRoot, tracked).entries()) {
            const own = changed.filter(file => readsOf(program).some(dir => file.startsWith(path.resolve(repoRoot, dir) + path.sep)))
            if (!own.length || (base && declaresTheSame(repoRoot, program, own, base))) continue
            const run = createTscRunner({ appRoot: repoRoot, execute, diagnosticsOnly: true, selection: { ...selection, only: "dependants" } })
            const result = await run(program, path.join(scratch, index + ".tsbuildinfo"), true)
            if (result.status !== 0 || !result.added) throw new Error(`TypeScript did not name the dependants under ${program.tsconfig} (exit ${result.status}).`)
            for (const file of result.added) found.add(path.relative(repoRoot, file).split(path.sep).join("/"))
        }
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true })
    }
    if (found.size && base === null) explain("No trunk to compare with (no merge base): every importer of a named file is judged, transitively.")
    return [...found].filter(file => !files.includes(file))
}

async function types(input: Request, scratch: string): Promise<Report> {
    const { repoRoot, tracked, files, execute, explain } = input
    const built = builtPackagesOf(repoRoot, tracked)
    const programs = programsWithBuiltReads(workspacePrograms(repoRoot, tracked), built, repoRoot)
    const sources = files.filter(file => SOURCE.test(file))
    const settings = (file: string) => /^(?:package(?:-lock)?|tsconfig(?:\.[^/]+)?)\.json$/u.test(path.posix.basename(file))
    const shared = sources.some(file => !file.includes("/") && settings(file))
    const selected = programs.filter(program => shared || sources.some(file => readsOf(program).some(dir => file.startsWith(dir + "/"))))
    if (!selected.length) return unjudged(input, "No TypeScript program covers the selected paths.")
    explain(`TypeScript checks named sources in their owning programs, and whole programs for shared settings (${selected.length} of ${programs.length} programs).`)
    let checked = 0
    const findings: CheckFinding[] = []
    const configs: string[] = []
    const requested = new Set(sources.map(file => path.resolve(repoRoot, file)))
    const dependants = new Set<string>()
    let selection: Selection | undefined
    for (const [index, program] of selected.entries()) {
        const indirect = shared || sources.some(file => readsOf(program).some((dir, index) => file.startsWith(dir + "/") && (index > 0 || settings(file))))
        if (!indirect) selection ??= sinceTrunk(repoRoot, input.env, sources)
        const run = createTscRunner({ appRoot: repoRoot, execute, diagnosticsOnly: true, ...(indirect || !selection ? {} : { selection }) })
        const result = await run(program, path.join(scratch, index + ".tsbuildinfo"), true)
        const diagnostics = parseTscOutput(result.output, repoRoot, program.tsconfig)
        const complete = result.status === 0 ? result.files.length > 0 : (result.status === 1 || result.status === 2) && diagnostics.length > 0
        if (!complete) throw new Error(`TypeScript gave no verdict for ${program.tsconfig} (exit ${result.status}).`)
        const added = new Set(result.added ?? [])
        for (const file of added) dependants.add(path.relative(repoRoot, file).split(path.sep).join("/"))
        const loaded = result.files.filter(file => requested.has(path.resolve(file)) || added.has(path.resolve(file)))
        if (!indirect && !loaded.length) {
            explain(`${program.tsconfig} did not load any selected source.`)
            continue
        }
        checked += indirect ? 1 : loaded.length
        configs.push(program.tsconfig)
        for (const item of diagnostics) findings.push({
            code: "TS_DIAGNOSTIC", level: "error", engine: "tsc", path: item.path, line: item.line, column: item.column,
            message: `${item.path}:${item.line}: ${item.rule} ${item.message}`
        })
    }
    if (selection?.base === null) explain("No trunk to compare with (no merge base): every importer of a named file is judged, transitively.")
    if (dependants.size) explain(`Changed exported types against the merge base with the trunk reach ${dependants.size} dependent files, judged too.`)
    return { findings, expanded: [...configs.filter(file => !files.includes(file)), ...[...dependants].filter(file => !files.includes(file))], checked }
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
    const selected = input.selected ?? jest.specs.filter(spec => shared || direct.has(spec) || jest.closureOf(spec).some(file => requested.has(file)))
    if (!selected.length) return unjudged(input, "No unit spec or Jest dependency matches the selected files.")
    if (!input.selected) explain(shared ? "Shared configuration affects every unit spec." : `Jest runs named or colocated specs and every spec that loads a named file (${selected.length} of ${jest.specs.length}).`)
    if (input.residentSpecs !== undefined && selected.length > input.residentSpecs) {
        explain(`${selected.length} specs, over ${input.residentSpecs}: Jest runs them in its own workers, outside the resident worker, which runs one at a time.`)
        return { findings: [], expanded: [], checked: 0, cold: [...selected] }
    }
    const dir = path.join(scratch, "reports")
    fs.mkdirSync(dir)
    singleWorker = selected.length <= 2
    const result = await jest.run(selected, dir)
    const reports = input.outcomes ? [] : jest.readCoverage(dir)
    const bySpec = input.outcomes ?? new Map(reports.map(report => [path.posix.join("be", report.spec), report.passed]))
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

/** Force diagnostics from the app's own compiler and unit project with disposable build info and coverage. */
export async function checkProgramFiles(input: Request, discover = createJestEnvironment): Promise<Report> {
    const scratch = makeTempDir("check-program-files-", { env: input.env })
    try {
        return await (input.gate === "types" ? types(input, scratch) : tests(input, scratch, discover))
    } finally {
        fs.rmSync(scratch, { recursive: true, force: true })
    }
}
