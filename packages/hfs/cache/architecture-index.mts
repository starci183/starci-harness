// A local index of source edges, never a verdict. Every request rechecks its own paths.
import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import type { SourceFile, CompilerOptions, ModuleResolutionCache } from "typescript"
import { toolCacheDir } from "./run-log.mjs"
import { writeAtomic } from "./journal.mjs"
import type { CheckFinding } from "../runtime/scripts/hfs/check.mjs"
import { loadArchitectureConfig, withCanonicalPaths, canonical } from "../runtime/scripts/hfs/architecture/config.mjs"
import { loadTargetTypeScript, moduleReferences, workspaceMetadata, workspaceSourceEntry, relativePath, isProductionSource, ASSET_EXTENSION } from "../runtime/scripts/hfs/architecture/typescript.mjs"
import { readTypeScriptProject, resolveTypeScriptModule } from "../runtime/scripts/hfs/typescript-programs.mjs"
import { sourceLocation } from "../runtime/scripts/lib/ts-ast.mjs"
import { buildHfsGraph, ownerUnit, type ContextEdge } from "../runtime/scripts/hfs/architecture/hfs-graph.mjs"
import { checkTiers, indexOwnerCycles } from "../runtime/scripts/hfs/architecture/tiers.mjs"
import { ownerDeclarations, ownerImportViolations } from "../runtime/scripts/hfs/architecture/owners.mjs"

import { packageFacts, validUse, type Use } from "../runtime/scripts/hfs/rules/package-facts.mjs"
import { judgePackages } from "../runtime/scripts/hfs/rules/package-use.mjs"
import { comparable, fileStamp } from "./source-program.mjs"
import { judgeMolds } from "./mold-selection.mjs"
import { checkFeatureShape } from "../runtime/scripts/hfs/architecture/feature-shape.mjs"

interface Request {
    watcher?: ReturnType<typeof createArchitectureWatcher> | undefined
    repoRoot: string
    env: NodeJS.ProcessEnv
    files: string[]
    tracked: string[]
    explain: (reason: string) => void
}
interface Edge extends Omit<ContextEdge, "declaration"> { from: string; reexport: boolean; ref: number }
interface Row { hash: string; edges: Edge[]; uses: Use[] }
interface Index { key: string; rows: Record<string, Row>; checksum: string }
const digest = (text: string | Buffer) => createHash("sha256").update(text).digest("hex")
const source = /\.[cm]?[jt]sx?$/iu

// Invalidate saved facts when the parser, resolver or graph builder changes.
const compilers = new WeakMap<object, string>()
function compilerDigest(ts: object, resolved: string) {
    let hash = compilers.get(ts)
    if (!hash) {
        hash = digest(fs.readFileSync(resolved))
        compilers.set(ts, hash)
    }
    return hash
}
let identity: string | undefined
function graphIdentity() {
    if (identity) return identity
    const hash = createHash("sha256")
    for (const file of ["./architecture-index.mjs", "../runtime/scripts/hfs/architecture/config.mjs",
        "../runtime/scripts/hfs/rules/package-facts.mjs", "../runtime/scripts/lib/ts-ast.mjs",
        "../runtime/scripts/hfs/architecture/typescript.mjs", "../runtime/scripts/hfs/typescript-programs.mjs"]) {
        hash.update(fs.readFileSync(new URL(file, import.meta.url)))
    }
    identity = hash.digest("hex")
    return identity
}

interface WatchedSide {
    diskStamp?: string | undefined
    disk?: Map<string, Row>
    workspaces?: ReturnType<typeof workspaceMetadata>
    links?: ReturnType<typeof indexLinks>
    projects?: Map<string, CompilerOptions>
    classified?: Map<string, string | null>
    owners?: Map<string, ReturnType<typeof ownerDeclarations>[number]>
    config?: ReturnType<typeof loadArchitectureConfig>
    cycles?: ReturnType<typeof indexOwnerCycles>
    key: string
    handle: fs.FSWatcher
    dirty: Set<string>
    stamps: Map<string, string>
    parsed: Map<string, SourceFile>
    rows?: Map<string, Row>
}

// Directory watches survive atomic file replacement. A stat guard covers edits made before
// the OS has delivered the event. A missing name, missed directory move or lost watch is cold.
export function createArchitectureWatcher() {
    const sides = new Map<string, WatchedSide>()
    function forget(root: string, handle: fs.FSWatcher) {
        if (sides.get(root)?.handle !== handle) return
        sides.delete(root)
        handle.close()
    }
    function open(root: string, key: string, names: Set<string>) {
        const old = sides.get(root)
        if (old?.key === key) return old
        if (old) forget(root, old.handle)
        try {
            const handle = fs.watch(root, { recursive: true, persistent: false })
            const state: WatchedSide = { key, handle, dirty: new Set(), stamps: new Map(), parsed: new Map() }
            sides.set(root, state)
            handle.on("change", (event, file) => {
                // Windows names a deleted root by its own absolute path, without end; a root that is gone has nothing left to watch.
                if (!file || path.isAbsolute(file.toString()) || !fs.existsSync(root)) return forget(root, handle)
                const name = file.toString().replaceAll("\\", "/")
                if (names.has(name)) state.dirty.add(name)
                else if (event === "rename" && [...names].some(path => path.startsWith(name + "/"))) forget(root, handle)
            })
            handle.on("error", () => { forget(root, handle) })
            handle.on("close", () => { if (sides.get(root) === state) sides.delete(root) })
            return state
        } catch { return undefined }
    }
    return { open, close() { for (const [root, state] of sides) forget(root, state.handle) } }
}

// Keep the last parsed graph in a worker. The disk image still wins if replaced, lost or corrupted.
const recent = new Map<string, { file: string; key: string; encoded: string; rows: Map<string, Row> }>()
function readIndex(file: string, key: string, names: Set<string>): Map<string, Row> {
    try {
        const encoded = fs.readFileSync(file, "utf8")
        const stored = recent.get(path.basename(file))
        if (stored?.file === file && stored.key === key && stored.encoded === encoded) return stored.rows
        const saved = JSON.parse(encoded) as Index
        if (saved.key === key && saved.checksum === digest(JSON.stringify([key, saved.rows]))) {
            const entries = Object.entries(saved.rows)
            if (entries.length === names.size && entries.every(([name, row]) => names.has(name) &&
                typeof row.hash === "string" && Array.isArray(row.uses) && row.uses.every(validUse) && row.edges.every(edge => edge.from === name && names.has(edge.to) &&
                    Number.isInteger(edge.ref) && Number.isInteger(edge.line) && Number.isInteger(edge.column) &&
                    typeof edge.runtime === "boolean" && typeof edge.specifier === "string" && typeof edge.reexport === "boolean"))) return new Map(entries)
        }
    } catch { /* absent, corrupt or foreign schema: rebuild below */ }
    return new Map()
}

function indexLinks(rows: Map<string, Row>, absolute: (name: string) => string) {
    const edges = [...rows.values()].flatMap(row => row.edges)
    const incoming = new Map<string, Set<string>>()
    const ownerEdges = new Map<string, Edge[]>()
    for (const [name, row] of rows) {
        const from = absolute(name)
        ownerEdges.set(from, row.edges.map(edge => ({ ...edge, from, to: absolute(edge.to) })))
        for (const edge of row.edges) {
            const readers = incoming.get(edge.to) ?? new Set<string>()
            readers.add(edge.from)
            incoming.set(edge.to, readers)
        }
    }
    return { edges, incoming, ownerEdges }
}

// `packaged` are the named files of the root packages, side-relative: each side's molds judge theirs, the graph does not hold them.
function sideGraph(input: Request, side: string, selected: string[], findings: CheckFinding[], expanded: Set<string>, packaged: string[]): void {
    const { repoRoot, tracked, env, explain } = input
    const root = fs.realpathSync(path.join(repoRoot, side))
    const { ts, resolved } = loadTargetTypeScript(root)
    const absolute = (name: string) => path.resolve(root, name)
    const names = new Set(tracked.filter(file => file.startsWith(side + "/") && source.test(file)).map(file => file.slice(side.length + 1)).sort())
    const settings = tracked.filter(file => /(?:^|\/)(?:hfs|package(?:-lock)?|tsconfig(?:\.[^/]+)?)\.json$/u.test(file)).sort()
    const key = digest(JSON.stringify(["hfs-edges-4", graphIdentity(), compilerDigest(ts, resolved), [...names], settings.map(file => [file, digest(fs.readFileSync(path.join(repoRoot, file)))])]))
    const file = path.join(toolCacheDir(repoRoot, env), "architecture", side + ".json")
    const state = input.watcher?.open(root, key, names)
    const fingerprint = state && fileStamp(file)
    const disk = (fingerprint && state?.diskStamp === fingerprint && state.disk) || readIndex(file, key, names)
    const warm = state?.disk === disk
    const previous = warm && state.rows ? state.rows : disk
    const config = (warm && state.config) || loadArchitectureConfig(root)
    const { hfs } = config
    const workspaces = (warm && state.workspaces) || workspaceMetadata(config)
    let cachedCycles = warm ? state.cycles : undefined
    const stamps = new Map<string, string>()
    // One stat of a file serves the graph and the kept programs of this request.
    const seen = new Map<string, string | undefined>()
    const changed = new Set<string>()
    for (const name of names) {
        if (state) {
            const current = fileStamp(absolute(name))
            if (current === undefined) throw new Error("Source changed while reading " + name)
            stamps.set(name, current)
            seen.set(comparable(absolute(name)), current)
            if (warm && !state.dirty.has(name) && state.stamps.get(name) === current) continue
        }
        changed.add(name)
    }
    const rows = new Map(previous)
    const parsed = new Map(warm ? state?.parsed : undefined)
    for (const name of changed) parsed.delete(name)
    const texts = new Map<string, string>()
    const read = (name: string) => {
        let text = texts.get(name)
        if (text === undefined) {
            const key = comparable(absolute(name))
            if (state && !seen.has(key)) seen.set(key, fileStamp(absolute(name)))
            text = fs.readFileSync(absolute(name), "utf8")
            texts.set(name, text)
        }
        return text
    }
    const parse = (name: string, text?: string) => {
        let node = parsed.get(name)
        if (!node) {
            node = ts.createSourceFile(absolute(name), text ?? read(name), ts.ScriptTarget.Latest, true)
            parsed.set(name, node)
        }
        return node
    }
    const projects = (warm && state.projects) || new Map<string, CompilerOptions>()
    const resolutions = new Map<CompilerOptions, ModuleResolutionCache>()
    function resolveImport(specifier: string, from: string, options: CompilerOptions) {
        let cache = resolutions.get(options)
        if (!cache) {
            cache = ts.createModuleResolutionCache(root, file => ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase(), options)
            resolutions.set(options, cache)
        }
        return resolveTypeScriptModule(ts, specifier, from, options, undefined, cache)
    }
    function optionsFor(name: string) {
        const project = config.projects.filter(file => file === "tsconfig.json" || name.startsWith(path.posix.dirname(file) + "/"))
            .sort((a, b) => b.length - a.length)[0]
        if (!project) throw new Error("No owning project for " + name)
        let options = projects.get(project)
        if (!options) {
            const result = readTypeScriptProject(ts, absolute(project))
            if (!result.parsed) throw new Error("Cannot read " + project)
            options = result.parsed.options
            projects.set(project, options)
        }
        return options
    }
    let scanned = 0
    for (const name of changed) {
        const text = read(name)
        const hash = digest(text)
        const old = previous.get(name)
        if (old?.hash === hash) {
            rows.set(name, old)
            continue
        }
        scanned++
        const node = parse(name, text)
        const edges: Edge[] = []
        const row: Row = { hash, edges, uses: [] }
        rows.set(name, row)
        if (!isProductionSource(root, node)) continue
        const refs = moduleReferences(ts, node, null).found
        row.uses = packageFacts(ts, node, refs)
        // Under the same project settings and source inventory, resolution depends on
        // the specifier. Recompute runtime flags and source locations even on a hit.
        const prior = warm ? state?.parsed.get(name) : undefined
        const imports = prior && moduleReferences(ts, prior, null).found
        const targets = new Map<string, string | undefined>()
        if (old && imports) {
            for (const item of imports) targets.set(item.specifier, undefined)
            for (const edge of old.edges) targets.set(edge.specifier, edge.to)
        }
        for (const [ref, item] of refs.entries()) {
            const { specifier, runtime, declaration } = item
            let to = targets.get(specifier)
            if (!targets.has(specifier)) {
                const target = workspaces.filter(space => space.root !== root).map(space => workspaceSourceEntry(ts, space, specifier)).find(Boolean)
                    ?? resolveImport(specifier, node.fileName, optionsFor(name))
                if (!target) continue
                to = relativePath(root, canonical(target))
                if (to === name || !names.has(to) || !isProductionSource(root, parse(to))) continue
            }
            if (!to) continue
            edges.push({ from: name, to, ref, specifier, runtime, reexport: ts.isExportDeclaration(declaration), ...sourceLocation(node, item.node) })
        }
    }
    // Preserve cycle witnesses only if endpoints, import kind and diagnostic locations still match.
    if (cachedCycles) for (const name of changed) {
        const before = previous.get(name), after = rows.get(name)
        if (before !== after && JSON.stringify(before?.edges) !== JSON.stringify(after?.edges)) {
            cachedCycles = undefined
            break
        }
    }
    const retained = scanned ? rows : previous
    // A body-only edit changes the worker's hash, but no edges on disk. Reconcile
    // those hashes on the next cold start or publish them with the next edge change.
    const persist = !cachedCycles && scanned > 0
    if (persist || recent.get(side + ".json")?.rows !== disk) {
        const data = Object.fromEntries(rows)
        const encoded = JSON.stringify({ key, rows: data, checksum: digest(JSON.stringify([key, data])) })
        recent.set(side + ".json", { file, key, rows: retained, encoded })
        try { if (persist) writeAtomic(file, encoded) }
        catch { explain("The local HFS edge index could not be saved.") }
    }
    const links = (cachedCycles && state?.links) || indexLinks(rows, absolute)
    const { edges, incoming, ownerEdges } = links
    const requested = new Set(selected)
    const scope = new Set(selected)
    // A reader is checked only on the edges that led to it. Re-exports propagate
    // to the next reader, ordinary imports stop here. Set iteration terminates on cycles.
    const entries = new Set(selected)
    for (const name of entries) for (const reader of incoming.get(name) ?? []) {
        scope.add(reader)
        if (rows.get(reader)?.edges.some(edge => edge.to === name && edge.reexport)) entries.add(reader)
    }
    const metadata = input.files.filter(file => /(?:^|\/)package\.json$/u.test(file) || file === "hfs.json")
    // A selected importer may get a driver from a barrel. Follow the exported chain in memory.
    const packageScope = new Set(requested)
    for (const name of packageScope) for (const edge of rows.get(name)?.edges ?? []) {
        if (requested.has(name) || edge.reexport) packageScope.add(edge.to)
    }
    for (const finding of judgePackages({ root: repoRoot, side, params: hfs.manifest.ruleParams.be, rows, previous, scope: packageScope, metadata })) {
        findings.push(finding)
        if (!input.files.includes(finding.path)) expanded.add(finding.path)
    }
    const files = new Set<SourceFile>()
    const direct = new Map<string, ContextEdge[]>()
    const starts = new Map<string, Edge[]>()
    const targets = new Set<string>()
    for (const name of [...scope].sort()) {
        const row = rows.get(name)
        if (!row) continue
        const from = absolute(name)
        const reader = !requested.has(name)
        if (reader) expanded.add(side + "/" + name)
        const node = parse(name)
        files.add(node)
        const refs = moduleReferences(ts, node, null).found
        const affected = reader ? row.edges.filter(edge => entries.has(edge.to)) : row.edges
        starts.set(from, affected.map(edge => ({ ...edge, from, to: absolute(edge.to) })))
        direct.set(from, affected.map(edge => {
            targets.add(edge.to)
            const item = refs[edge.ref]
            if (!item || item.specifier !== edge.specifier) throw new Error("Source changed while reading " + name)
            files.add(parse(edge.to))
            return { ...edge, to: absolute(edge.to), declaration: item.declaration }
        }))
    }
    const graph = buildHfsGraph(config, { files, edges: direct })
    const unitsByFile = new Map<string, string | null>()
    const unit = (name: string) => {
        if (!unitsByFile.has(name)) unitsByFile.set(name, ownerUnit(hfs, name))
        return unitsByFile.get(name) ?? null
    }
    const units = new Set(selected.map(unit).filter(value => value !== null))
    const classified = (warm && state.classified) || new Map<string, string | null>()
    const cycleGraph = { edges, unit, selectedUnits: units, classified }
    const cycles = cachedCycles ?? indexOwnerCycles(cycleGraph, graph.resolver)
    const tiers = checkTiers(graph, ts, cycleGraph, cycles)
    const context = { ts, workspaces, files: [...scope].filter(name => names.has(name)).map(name => parse(name)), edges: ownerEdges }
    // Workspace exports may resolve to generated files outside the tracked inventory.
    const fixed = (warm && state.owners) || new Map<string, ReturnType<typeof ownerDeclarations>[number]>()
    const declarations = ownerDeclarations(config, context, fixed)
    const owners = ownerImportViolations(config, context, declarations, starts)
    const judged = [...selected, ...packaged].filter(name => fs.existsSync(absolute(name)))
    const molds = judgeMolds({ config, ts, resolved, graph, context, judged, optionsFor, parse, resident: input.watcher !== undefined, seen })
    // Two rules of the whole check that speak of a named file alone: it sits in a slot of its feature, and its internal imports resolve.
    const named = new Set(judged.filter(name => selected.includes(name)))
    const misplaced = named.size ? checkFeatureShape({ config, graph }).violations.filter(item => named.has(item.path ?? "")) : []
    const unresolved = [...named].flatMap(name => {
        const node = parse(name)
        if (!isProductionSource(root, node)) return []
        const options = optionsFor(name)
        return moduleReferences(ts, node, null).found.filter(({ specifier }) => {
            // Generated code is the compiler's to prove, and an asset is no source.
            if (ASSET_EXTENSION.test(specifier) || /(?:^|\/)__generated__(?:\/|$)/u.test(specifier)) return false
            const aliased = Object.keys(options.paths ?? {}).some(pattern => {
                const [before = "", after] = pattern.split("*")
                return after === undefined ? pattern === specifier : specifier.startsWith(before) && specifier.endsWith(after)
            })
            const internal = specifier.startsWith(".") || aliased || workspaces.some(space => specifier === space.name || specifier.startsWith(space.name + "/"))
            return internal && !workspaces.some(space => space.root !== root && workspaceSourceEntry(ts, space, specifier)) && !resolveImport(specifier, node.fileName, options)
        }).map(item => ({ ruleId: "ARCH_INTERNAL_IMPORT_UNRESOLVED", path: name, ...sourceLocation(node, item.node),
            message: `Internal import ${item.specifier} is not resolvable.` }))
    })
    for (const item of [...tiers.violations, ...owners, ...molds, ...misplaced, ...unresolved]) {
        if (!item.path) continue
        const name = path.posix.normalize(side + "/" + item.path)
        if (!scope.has(item.path) && !input.files.includes(name)) expanded.add(name)
        findings.push({ code: item.ruleId, level: "error", path: name, line: item.line, column: item.column, message: item.message })
    }
    if (state) {
        // Keep recently used direct targets when narrowing a selection. Bound the
        // retained tree count by the largest working set under this project key.
        const keep = new Map([...parsed].filter(([, node]) => files.has(node)))
        if (warm) for (const [name, node] of state.parsed) {
            if (keep.size >= state.parsed.size) break
            if (parsed.get(name) === node) keep.set(name, node)
        }
        state.parsed = keep
        state.owners = fixed
        state.projects = projects
        state.classified = classified
        state.links = links
        state.workspaces = workspaces
        state.disk = persist ? retained : disk
        state.diskStamp = persist ? fileStamp(file) : fingerprint
        state.config = config
        state.cycles = cycles
        state.rows = retained
        state.stamps = stamps
        state.dirty.clear()
    }
    explain(`HFS ${side} import graph: ${scanned} scanned, ${rows.size - scanned} reused, ${scope.size} in scope, ${graph.edges.length} imports checked, ${targets.size} targets, ${texts.size} source reads, ${changed.size} hashed, ${warm ? "watch" : "reconcile"}, cycles ${cachedCycles ? "reused" : "rebuilt"}. Checks tier direction, owner entries and cycles for selected files and readers, and the molds on the selected files.`)
}

export function selectedArchitecture(input: Request) {
    const findings: CheckFinding[] = []
    const expanded = new Set<string>()
    for (const side of ["be", "fe"]) {
        const selected = input.files.filter(file => file.startsWith(side + "/") && source.test(file)).map(file => file.slice(side.length + 1))
        const metadata = input.files.some(file => file === "hfs.json" || file === "package.json" || (file.startsWith(side + "/") && file.endsWith("/package.json")))
        const packaged = fs.existsSync(path.join(input.repoRoot, side)) ? input.files.filter(file => file.startsWith("packages/") && source.test(file)).map(file => "../" + file) : []
        if (selected.length || packaged.length || (metadata && input.tracked.some(file => file.startsWith(side + "/") && source.test(file)))) withCanonicalPaths(() => sideGraph(input, side, selected, findings, expanded, packaged))
    }
    return { findings, expanded }
}
