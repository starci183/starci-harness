// One engine per process. Reuse the compiler and plugin instances, never a previous verdict.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type { HeavyNodeRun } from "../../runtime/scripts/api/node/run-node.mjs"
import type { LinterRunner } from "../../lint/run.mjs"
import { HFS_EDITOR_RULES } from "../../runtime/scripts/hfs/architecture/surface.mjs"
import { checkSources, comparable, fileStamp, lookupsHold, noLookups, watchLookups } from "../../cache/source-program.mjs"
import { locateDeclaration, openHfs } from "../../runtime/scripts/hfs/slots.mjs"
import { createArchitectureWatcher } from "../../cache/architecture-index.mjs"

// Jest inside this process runs one spec after another; measured, a larger selection is faster in Jest's own workers.
export const RESIDENT_SPEC_LIMIT = 15

export const architectureWatcher: ReturnType<typeof createArchitectureWatcher> = createArchitectureWatcher()
// The daemon is replaced when its HFS package changes. Keep only its last app declaration.
let structure: { file: string; repoRoot: string; text: string; resolver: ReturnType<typeof openHfs> } | undefined
export function residentResolver(repoRoot: string) {
    const { file } = locateDeclaration(repoRoot)
    const text = fs.readFileSync(file, "utf8")
    if (structure?.file === file && structure.text === text && structure.repoRoot === repoRoot) return structure.resolver
    const resolver = openHfs({ repoRoot })
    structure = { file, repoRoot, text, resolver }
    return resolver
}

// typescript-eslint's project service watches nothing on disk: a file it has read stays as it was read, so a lint of an importer would answer from before
// an edit. The worker keeps the services that parser makes and, before every lint, tells them what moved.
interface Snapshot { getText(start: number, end: number): string; getLength(): number }
interface ScriptInfo { fileName: string; isDynamic?: boolean; isScriptOpen(): boolean; getSnapshot(): Snapshot }
interface ProjectService {
    host: { readFile(file: string, encoding?: string): string | undefined }
    filenameToScriptInfo: ReadonlyMap<string, ScriptInfo>
    closeClientFile(file: string): void
    onSourceFileChanged(info: ScriptInfo, kind: number): void
}
// The stamp is taken before the read, as for the compiler's kept program: an edit between the two shows at the next request.
const services: { service: ProjectService; stamps: Map<string, string | undefined>; lookups: ReturnType<typeof noLookups> }[] = []
const watched = new WeakSet<object>()
const CHANGED = 1

type Modules = NodeJS.Dict<NodeJS.Module>
const loaded = (modules: Modules, tail: RegExp): { exports: unknown }[] => Object.entries(modules).flatMap(([file, found]) => found && tail.test(file.split(path.sep).join("/")) ? [found] : [])

/** Wraps the factory of every loaded copy of typescript-eslint's project service, before it makes one. */
function watchServices(modules: Modules): void {
    for (const found of loaded(modules, /@typescript-eslint\/project-service\/dist\/createProjectService\.js$/u)) {
        const exported = found.exports as { createProjectService: (...input: unknown[]) => { service: ProjectService } }
        if (watched.has(exported)) continue
        watched.add(exported)
        const create = exported.createProjectService
        exported.createProjectService = (...input) => {
            const made = create(...input)
            const { service } = made
            const stamps = new Map<string, string | undefined>()
            const read = service.host.readFile
            service.host.readFile = (file, encoding) => {
                stamps.set(comparable(file), fileStamp(file))
                return read.call(service.host, file, encoding)
            }
            // What the resolutions missed and read, held as the compiler's kept program holds it.
            const lookups = noLookups()
            watchLookups(service.host as unknown as Parameters<typeof watchLookups>[0], () => lookups)
            services.push({ service, stamps, lookups })
            return made
        }
    }
}

/** False when a file a service holds is gone or a lookup would now answer otherwise: what that changes for the programs cannot be told one file at a time. */
function refreshServices(): boolean {
    for (const { service, stamps, lookups } of services) {
        // A missed name that is there now, or a moved package.json or listed folder, changes what an import means.
        if (!lookupsHold(lookups, fileStamp)) return false
        for (const info of [...service.filenameToScriptInfo.values()]) {
            if (info.isDynamic) continue
            const key = comparable(info.fileName)
            // A file the lint opened holds the text it was linted with, not what a read found.
            if (info.isScriptOpen()) {
                const now = fs.existsSync(info.fileName) ? fs.readFileSync(info.fileName, "utf8").replace(/^\uFEFF/u, "") : undefined
                if (now === undefined) return false
                const held = info.getSnapshot()
                if (held.getText(0, held.getLength()) === now) continue
                service.closeClientFile(info.fileName)
            } else if (!stamps.has(key) || stamps.get(key) === fileStamp(info.fileName)) continue
            if (!fs.existsSync(info.fileName)) return false
            stamps.set(key, fileStamp(info.fileName))
            service.onSourceFileChanged(info, CHANGED)
        }
    }
    return true
}

interface Linter { lintFiles(files: string[]): Promise<object[]>; calculateConfigForFile?(file: string): Promise<unknown> }
const linters = new Map<string, Linter>()
// The CLI retires this worker on installed package, configuration or inventory changes.
export const residentScopes = new Map<string, (file: string) => boolean>()

export const residentLint: LinterRunner = async ({ cwd, pkg, list }) => {
    if (pkg !== "eslint" || !list) throw new Error("Only selected ESLint files run here")
    const require = createRequire(path.join(cwd, "package.json"))
    if (!refreshServices()) {
        // The parser forgets everything it holds, and the next lint reads the app afresh.
        for (const found of loaded(require.cache, /@typescript-eslint\/typescript-estree\/dist\/clear-caches\.js$/u)) (found.exports as { clearCaches(): void }).clearCaches()
        services.length = 0
    }
    let linter = linters.get(cwd)
    if (!linter) {
        const { ESLint } = require("eslint") as { ESLint: new (options: object) => Linter }
        linter = new ESLint({ cwd, fix: false, globInputPaths: false, ruleFilter: ({ ruleId }: { ruleId: string }) => !HFS_EDITOR_RULES.has(ruleId) })
        linters.set(cwd, linter)
        // Loading the config loads the parser; its service is made at the first parse.
        if (list[0]) await linter.calculateConfigForFile?.(list[0])
        watchServices(require.cache)
    }
    const results = await linter.lintFiles([...list])
    const notes = (globalThis as unknown as Record<symbol, Map<string, unknown>>)[Symbol.for("starci.foreign-reads")]
    notes?.clear()
    return { results }
}

interface JestApi {
    runCLI(args: object, projects: string[]): Promise<{ results: { success: boolean; testResults: {
        testFilePath: string; numFailingTests: number; numPassingTests: number; testExecError?: unknown; skipped?: boolean
    }[] } }>
}

export const residentNode = (outcomes: Map<string, boolean>): HeavyNodeRun => async request => {
    const { args, cwd } = request
    const require = createRequire(path.join(cwd, "package.json"))
    const output = { signal: null, stderr: "", stdout: "" }
    if (request.kind === "tsc") {
        const [, compiler, hiddenFile, mode, flag, project] = args
        if (!compiler || !hiddenFile || !project || flag !== "-p" || mode !== "--diagnostics-only") throw new Error("Not a selected type check")
        const ts = require(compiler) as Parameters<typeof checkSources>[0]
        const hidden = new Set((JSON.parse(fs.readFileSync(hiddenFile, "utf8")) as string[]).map(comparable))
        const system: typeof ts.sys = { ...ts.sys, getCurrentDirectory: () => cwd,
            readDirectory: (...input) => ts.sys.readDirectory(...input).filter(name => !hidden.has(comparable(name))) }
        const selection = path.join(path.dirname(hiddenFile), "selected.json")
        return { ...output, ...checkSources(ts, system, path.resolve(cwd, project), selection, true) }
    }
    if (request.kind !== "test" || !args.includes("--coverage=false") || !args.includes("--selectProjects")) throw new Error("Unsupported resident test")
    const jest = require("jest") as JestApi
    const at = args.indexOf("--runTestsByPath")
    const project = args[args.indexOf("--selectProjects") + 1]
    const original = process.cwd()
    try {
        process.chdir(cwd)
        const answer = await jest.runCLI({ _: at < 0 ? [] : args.slice(at + 1), $0: "jest", runTestsByPath: at >= 0,
            runInBand: true, ci: true, coverage: false, selectProjects: [project] }, [cwd])
        for (const spec of answer.results.testResults) {
            const file = path.relative(path.dirname(cwd), spec.testFilePath).split(path.sep).join("/")
            outcomes.set(file, !spec.skipped && !spec.testExecError && !spec.numFailingTests && spec.numPassingTests > 0)
        }
        return { ...output, status: answer.results.success ? 0 : 1 }
    } finally {
        process.chdir(original)
    }
}
