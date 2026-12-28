// The molds of named files: the same checks the whole gate runs, over a context whose trees and type program are made on demand.
import path from "node:path"
import type { CompilerOptions, Program, SourceFile } from "typescript"
import { keptProgram } from "./source-program.mjs"
import type { ArchitectureConfig, TypeScriptApi } from "../runtime/scripts/hfs/architecture/config.mjs"
import type { TypeContext } from "../runtime/scripts/hfs/architecture/type-context.mjs"
import type { ArchitectureViolation, CheckInput } from "../runtime/scripts/hfs/architecture/hfs-graph.mjs"
import { BACKEND_MOLDS, FRONTEND_MOLDS } from "../runtime/scripts/hfs/architecture/index.mjs"
import { moldProject, packageProject, renewProjects, selectMolds } from "../runtime/scripts/hfs/architecture/mold-sources.mjs"
import { withTreeCache } from "../runtime/scripts/hfs/architecture/required-files.mjs"
import { keptTypeScriptProject, readTypeScriptProject } from "../runtime/scripts/hfs/typescript-programs.mjs"

interface Selection {
    config: ArchitectureConfig
    ts: TypeScriptApi
    resolved: string
    graph: CheckInput["graph"]
    context: Pick<TypeContext, "files" | "workspaces">
    judged: readonly string[]
    optionsFor: (name: string) => CompilerOptions
    /** The graph's own parse, which a resident run keeps while the file is unchanged. */
    parse: (name: string) => SourceFile
    resident: boolean
    /** The stamps the graph took for this request. */
    seen?: Map<string, string | undefined>
}

type Check = (input: CheckInput) => { violations: readonly { ruleId: string; message: string; path?: string | null | undefined; line?: number | undefined; column?: number | undefined }[] }

/** The table the side's molds stand in. */
export function judgeMolds(selection: Selection): ArchitectureViolation[] {
    const molds = Object.values(selection.config.kinds.includes("backend") ? BACKEND_MOLDS : FRONTEND_MOLDS)
    if (!selection.judged.length || !molds.length) return []
    return moldRunner(selection)(selection.judged, molds.map(([check]) => check))
}

/**
 * Runs checks over named files. The programs are built once per runner, on the first request for one, with the files of
 * `selection.judged` their globs miss as extra roots. It names no table, so a check's digest never reaches another check.
 */
export function moldRunner({ config, ts, resolved, graph, context, judged: every, optionsFor, parse, resident, seen = new Map<string, string | undefined>() }: Selection): (judged: readonly string[], checks: readonly Check[]) => ArchitectureViolation[] {
    const absolute = (name: string) => path.resolve(config.root, name)
    // One reading of a tsconfig serves the request; a resident worker keeps it until a config file or an included folder moves.
    const readings = new Map<string, ReturnType<typeof readTypeScriptProject>>()
    const readProject: typeof readTypeScriptProject = (api, file) => {
        let found = readings.get(path.resolve(file))
        if (!found) readings.set(path.resolve(file), (found = (resident ? keptTypeScriptProject : readTypeScriptProject)(api, path.resolve(file))))
        return found
    }
    renewProjects(config, readProject)
    // A side file is typed under the tsconfig the typed lint would take for it; a root package under its own, else the side's.
    const projectOf = (name: string) => (name.startsWith("../") ? packageProject(config, name) : moldProject(config, ts, name)) ?? "tsconfig.json"
    const kept = new Map<string, { trees: ReturnType<typeof keptProgram>; program?: Program }>()
    const entry = (project: string, name: string) => {
        let found = kept.get(project)
        if (!found) {
            const own = config.projects.includes(project) ? undefined : readProject(ts, absolute(project)).parsed?.options
            found = { trees: keptProgram(ts as unknown as Parameters<typeof keptProgram>[0], absolute(project), { ...(own ?? optionsFor(name)), noEmit: true }, resident, seen) }
            kept.set(project, found)
        }
        return found
    }
    const programOf = (name: string): Program => {
        const project = projectOf(name)
        const found = entry(project, name)
        if (!found.program) {
            const { parsed } = readProject(ts, absolute(project))
            if (!parsed) throw new Error("Cannot read " + project)
            // A root package file has no program of the side: it joins this one. A file of the side the program does not hold
            // is judged on its tree (mold-sources.mts), as the whole gate judges it.
            const extra = every.filter(file => file.startsWith("../packages/") && projectOf(file) === project).map(absolute)
            found.program = found.trees.build({ ...parsed, options: { ...parsed.options, noEmit: true }, fileNames: [...new Set([...parsed.fileNames, ...extra])] })
        }
        return found.program
    }
    const checked: TypeContext = {
        ...context,
        ts,
        loaded: { ts, resolved, version: ts.version },
        errors: [],
        edges: new Map(),
        projects: [],
        // Asking for the programs builds them: a selected run reaches them only through a source that needs its checker.
        get programs() { return config.projects.map(project => programOf(path.posix.join(path.posix.dirname(project), "tsconfig.json"))) },
        get program() { return this.programs[0] ?? null },
        checkerFor: file => programOf(path.relative(config.root, file).replaceAll("\\", "/")).getTypeChecker(),
        workspaceOf: () => null,
    }
    return (judged, checks) => {
        const run: TypeContext = Object.create(checked, {}) as TypeContext
        selectMolds(run, {
            judged,
            source: name => entry(projectOf(name), name).trees.supply(absolute(name), parse(name) as Parameters<ReturnType<typeof keptProgram>["supply"]>[1]),
            program: programOf,
        })
        const named = new Set(judged)
        return withTreeCache(() => checks.flatMap(check => check({ config, graph, context: run }).violations))
            .filter(item => typeof item.path === "string" && named.has(item.path)) as ArchitectureViolation[]
    }
}
