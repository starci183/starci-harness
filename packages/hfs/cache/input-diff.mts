// A local comparison point. It supplies paths to diagnostics, never evidence of a gate passing.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type TypeScript from "typescript"
import { containedPath } from "../runtime/scripts/lib/path-key.mjs"
import { diffIndex, type IndexDiff } from "./content-index.mjs"
import { familiesReading } from "./fingerprint.mjs"
import { lockEntries, lockPackageName } from "./lockfile.mjs"
import { combineHashes, hashText } from "./hash.mjs"
import { writeAtomic } from "./journal.mjs"
import { packageInputs } from "./package-content.mjs"
import { codeDigest, packageOf } from "./rule-digest.mjs"
import { typescriptOf } from "./app-typescript.mjs"
import { toolCacheDir } from "./run-log.mjs"
import type { ContentIndex, FamilyId } from "./types.mjs"

type Hashes = Record<string, string>
interface Inputs {
    source: Hashes
    settings: Record<Scope, Hashes>
    packages: Record<string, Hashes>
    /** What lint reaches of each @starci/hfs install, by statement; an install without one is compared whole. */
    judge: Record<string, string>
}
interface Baseline extends Inputs {
    checksum: string
}
const FIELDS = ["checksum", "judge", "packages", "settings", "source"]
const baselinePath = (root: string, env: NodeJS.ProcessEnv) => path.join(toolCacheDir(root, env), "input-baseline.json")
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const hashes = (value: unknown): value is Hashes => record(value) && Object.entries(value).every(([key, hash]) =>
    key.length > 0 && !key.includes("\\") && !key.includes(":") && !key.startsWith("/") && !key.split("/").includes("..") &&
    typeof hash === "string" && /^[a-f0-9]{64}$/u.test(hash))
const checksum = ({ source, packages, settings, judge }: Inputs) => hashText(JSON.stringify({ source, packages, settings, judge }))

/** Only a complete, self-consistent baseline can select files. Never replace one on a read. */
export function readBaseline(root: string, env: NodeJS.ProcessEnv) {
    const file = baselinePath(root, env)
    let inputs: Baseline | undefined
    try {
        const data: unknown = JSON.parse(fs.readFileSync(file, "utf8"))
        if (record(data)) {
            const settings = data["settings"]
            if (Object.keys(data).sort().join(",") === FIELDS.join(",") && record(settings) && scopes.every(scope => hashes(settings[scope])) && hashes(data["source"]) && hashes(data["judge"]) &&
                record(data["packages"]) && Object.values(data["packages"]).every(hashes)) {
                const value = data as unknown as Baseline
                if (checksum(value) === value.checksum) inputs = value
            }
        }
    } catch { /* An absent or unreadable snapshot has no usable entries. */ }
    const reason = inputs ? "compatible" : !fs.existsSync(file) ? "missing" : "unreadable, incomplete or of another shape"
    return { inputs, status: { usable: !!inputs, reason } }
}

type Scope = "hfs" | "lint"
const scopes: Scope[] = ["hfs", "lint"]
const manifest = /(^|\/)package(-lock)?\.json$/u
const HFS = "@starci/hfs"

// HFS owns the architecture rules. Lint also consumes the HFS slots and its own canons.
function reads(scope: Scope, name: string): boolean {
    return name === HFS || (scope === "lint" && familiesReading("pkg:" + name).includes("lint"))
}

/** A registry raise of this package in a manifest is no edit of the gate's settings. For lint, HFS is judged by what lint reaches of it (`judge`). */
const pinMoves = (scope: Scope, name: string) => scope === "lint" && name === HFS ? false : reads(scope, name)

function relevant(gates: ReadonlySet<FamilyId>, name: string): boolean {
    return !gates.size || [...gates].some(gate => gate !== "hfs" && gate !== "lint" || reads(gate, name))
}

// Keep dependency membership, aliases, links, scripts and toolchain inputs. A registry
// upgrade of an unrelated app library alone is not an edit to either gate's settings.
function settingsHash(text: string, scope: Scope): string {
    const ignored = (name: string) => name.startsWith("@starci/") && !pinMoves(scope, name)
    const mask = (entry: Record<string, unknown>) => {
        for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides"]) {
            const deps = entry[field]
            if (!record(deps)) continue
            for (const [name, pin] of Object.entries(deps)) {
                if (ignored(name) && typeof pin === "string" && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(pin)) deps[name] = "*registry*"
            }
        }
    }
    let doc: unknown
    try { doc = JSON.parse(text) } catch { return hashText(text) }
    if (!record(doc)) return hashText(text)
    mask(doc)
    if (record(doc["packages"])) {
        for (const [key, entry] of Object.entries(doc["packages"])) {
            if (!record(entry)) continue
            const name = lockPackageName(key)
            if (!name) mask(entry)
            else if (ignored(name) && (!entry["name"] || entry["name"] === name) && !entry["link"] && (!entry["resolved"] || /^https?:\/\//u.test(String(entry["resolved"])))) {
                // npm may hoist a duplicate or rewrite dev and peer flags. App dependency
                // membership is kept above in the root and workspace declarations.
                delete doc["packages"][key]
            }
        }
    }
    return hashText(JSON.stringify(doc))
}

const LINT_CODE = /(^|\/)(eslint\.config\.[cm]?[jt]s|ext\/(rules\/eslint|lint)\/.*\.[cm]?[jt]sx?)$/u
const CODE = /\.[cm]?[jt]sx?$/u
const DATA_NAME = /(?:^|\/)([\w.-]+\.(?:ya?ml|json))$/u
/** The one entry of `app check` into the lint and the files it runs by path (cache/fingerprint.mts `judge:lint`). */
const LINT_STARTS = { "lint/run.mjs": ["cachedLinters"] }
const LINT_RUNS = ["lint/eslint-list.cjs", "lint/bound-sys.cjs"]

/** What one source takes from @starci/hfs (`null`: all of a module), and the data files it names. Throws where the source cannot be followed. */
function hfsUses(ts: typeof TypeScript, file: string, text: string, uses: Map<string, Set<string> | null>, data: Set<string>): void {
    const reachesHfs = /@starci\/hfs|RUNTIME_ROOT/u.test(text)
    // A source that names neither takes nothing: skip the parse.
    if (!reachesHfs && !/\.(?:ya?ml|json)["'`]/u.test(text)) return
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false)
    const take = (spec: string, names: readonly string[] | null) => {
        if (packageOf(spec) !== HFS) return
        const known = uses.get(spec)
        if (names === null || known === null) uses.set(spec, null)
        else uses.set(spec, new Set([...known ?? [], ...names]))
    }
    const visit = (node: TypeScript.Node): void => {
        if (ts.isStringLiteralLike(node)) {
            const named = DATA_NAME.exec(node.text)?.[1]
            if (named) data.add(named)
        }
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause, bindings = clause?.namedBindings
            const names = !bindings ? [] : ts.isNamespaceImport(bindings) ? null : bindings.elements.map(item => (item.propertyName ?? item.name).text)
            take(node.moduleSpecifier.text, names && [...names, ...clause?.name ? ["default"] : []])
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.exportClause
            take(node.moduleSpecifier.text, clause && ts.isNamedExports(clause) ? clause.elements.map(item => (item.propertyName ?? item.name).text) : null)
        } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
            const spec = node.arguments[0]
            if (spec && ts.isStringLiteralLike(spec)) take(spec.text, null)
            else if (reachesHfs) throw new Error("A module of HFS is named at run time.")
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
}

/** The declarations of HFS that the taken names stand for, by file below the package, following its re-exports. */
function startsOf(ts: typeof TypeScript, hfsDir: string, uses: ReadonlyMap<string, ReadonlySet<string> | null>): Record<string, string[]> {
    const from = createRequire(path.join(hfsDir, "package.json"))
    const modules = new Map<string, ReturnType<typeof read>>()
    const starts = new Map<string, Set<string>>()
    function read(file: string) {
        const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
        const declared = new Set<string>(), imports = new Map<string, { spec: string, name: string }>()
        const exports = new Map<string, { local: string } | { spec: string, name: string }>(), stars: string[] = []
        const bind = (name: TypeScript.BindingName) => {
            if (ts.isIdentifier(name)) declared.add(name.text)
            else for (const item of name.elements) if (!ts.isOmittedExpression(item)) bind(item.name)
        }
        for (const node of source.statements) {
            if (ts.isImportDeclaration(node)) {
                const spec = (node.moduleSpecifier as TypeScript.StringLiteral).text, clause = node.importClause, bindings = clause?.namedBindings
                if (clause?.name) imports.set(clause.name.text, { spec, name: "default" })
                if (bindings && ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { spec, name: "*" })
                else if (bindings) for (const item of bindings.elements) imports.set(item.name.text, { spec, name: (item.propertyName ?? item.name).text })
                continue
            }
            if (ts.isExportDeclaration(node)) {
                const spec = node.moduleSpecifier && (node.moduleSpecifier as TypeScript.StringLiteral).text, clause = node.exportClause
                if (!clause) stars.push(spec as string)
                else if (ts.isNamespaceExport(clause)) exports.set(clause.name.text, { spec: spec as string, name: "*" })
                else for (const item of clause.elements) {
                    const name = (item.propertyName ?? item.name).text
                    exports.set(item.name.text, spec ? { spec, name } : { local: name })
                }
                continue
            }
            const exported = ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)
            const before = new Set(declared)
            if (ts.isExportAssignment(node)) { declared.add("default"); exports.set("default", { local: "default" }) }
            else if (ts.isVariableStatement(node)) for (const item of node.declarationList.declarations) bind(item.name)
            else if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) declared.add(node.name?.text ?? "default")
            if (exported) for (const name of declared) if (!before.has(name)) exports.set(name, { local: name })
        }
        return { declared, imports, exports, stars }
    }
    const moduleOf = (file: string) => modules.get(file) ?? modules.set(file, read(file)).get(file)!
    const resolve = (file: string, spec: string): string | null =>
        spec.startsWith(".") ? path.resolve(path.dirname(file), spec) : packageOf(spec) === HFS ? from.resolve(spec) : spec.startsWith("@starci/") || spec.startsWith("#") ? createRequire(file).resolve(spec) : null
    const note = (file: string) => {
        const key = path.relative(hfsDir, file).replaceAll("\\", "/")
        if (key.startsWith("..")) return undefined
        const ids = starts.get(key) ?? new Set<string>()
        starts.set(key, ids)
        return ids
    }
    const seen = new Set<string>()
    /** `name` of `file`, or every export of it (`*`). A name that leads out of HFS is held by the packages that are compared whole. */
    function follow(file: string, name: string): boolean {
        const key = file + "\0" + name
        if (seen.has(key)) return true
        seen.add(key)
        const module = moduleOf(file), ids = note(file)
        if (!ids) return true
        const to = (spec: string, wanted: string) => { const target = resolve(file, spec); return target === null || follow(target, wanted) }
        const local = (id: string) => {
            const imported = module.imports.get(id)
            if (module.declared.has(id)) { ids.add(id); return true }
            return imported ? to(imported.spec, imported.name) : false
        }
        if (name === "*") {
            for (const entry of module.exports.values()) if (!("local" in entry ? local(entry.local) : to(entry.spec, entry.name))) return false
            return module.stars.every(spec => to(spec, "*"))
        }
        const entry = module.exports.get(name)
        if (entry) return "local" in entry ? local(entry.local) : to(entry.spec, entry.name)
        return module.stars.some(spec => to(spec, name))
    }
    for (const [spec, names] of uses) {
        const file = from.resolve(spec)
        note(file)
        for (const name of names ?? ["*"]) if (!follow(file, name)) throw new Error("@starci/hfs has no " + name + " of " + spec + ".")
    }
    return Object.fromEntries([...starts].map(([file, ids]) => [file, [...ids]]))
}

const runtimeData = (dir: string): string[] => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? entry.name === "node_modules" ? [] : runtimeData(path.join(dir, entry.name)) : [path.join(dir, entry.name)]) : []

const codeFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? entry.name === "node_modules" ? [] : codeFiles(path.join(dir, entry.name)) : CODE.test(entry.name) && !entry.name.endsWith(".d.ts") && !entry.name.endsWith(".d.mts") ? [path.join(dir, entry.name)] : [])

/**
 * The digest of what lint reaches of each @starci/hfs install: the code the installed lint packages and the app's own lint code import from it, by statement,
 * the code that runs the lint, and the data files both name. An install it cannot be made for gets none, and every change of it then counts.
 */
function lintReach(root: string, index: ContentIndex, installs: readonly string[]): Record<string, string> {
    const judge: Record<string, string> = Object.create(null) as Record<string, string>
    const ts = typescriptOf(root, "be") ?? typescriptOf(root, "fe")
    const hfsInstalls = installs.filter(install => lockPackageName(install) === HFS)
    if (!ts || !hfsInstalls.length) return judge
    const uses = new Map<string, Set<string> | null>(), data = new Set<string>()
    try {
        const sources = installs.filter(install => { const name = lockPackageName(install) ?? ""; return name.startsWith("@starci/") && name !== HFS && reads("lint", name) })
            .flatMap(install => codeFiles(containedPath(root, install)))
        sources.push(...index.paths.filter(file => LINT_CODE.test(file)).map(file => path.join(root, file)))
        for (const file of sources) hfsUses(ts, file, fs.readFileSync(file, "utf8"), uses, data)
    } catch { return judge }
    for (const install of hfsInstalls) {
        try {
            const hfs = fs.realpathSync(containedPath(root, install))
            const starts = startsOf(ts, hfs, uses)
            for (const [file, names] of Object.entries(LINT_STARTS)) starts[file] = [...starts[file] ?? [], ...names]
            const named = runtimeData(path.join(hfs, "runtime")).filter(file => data.has(path.basename(file)) && path.basename(file) !== "package.json")
                .sort().map(file => [path.relative(hfs, file).replaceAll("\\", "/"), hashText(fs.readFileSync(file, "utf8"))] as const)
            judge[install] = combineHashes({ ...Object.fromEntries(named), code: codeDigest({ ts, hfs, starts, runs: LINT_RUNS }) })
        } catch { /* no digest: the install is compared whole */ }
    }
    return judge
}

function capture(root: string, index: ContentIndex, gates: ReadonlySet<FamilyId> = new Set(), before?: Inputs): Inputs {
    const settings: Inputs["settings"] = { hfs: {}, lint: {} }
    const source: Hashes = Object.create(null) as Hashes
    for (const file of index.paths) {
        const digest = index.hashOf(file)
        if (digest !== undefined) {
            source[file] = digest
            if (manifest.test(file) && (!before || (gates.size && before.source[file] !== digest))) {
                const text = fs.readFileSync(path.join(root, file), "utf8")
                for (const scope of scopes) if (!before || gates.has(scope)) settings[scope][file] = settingsHash(text, scope)
            }
        }
        else if (fs.existsSync(path.join(root, file))) throw new Error("An input could not be read. Check tracked paths and permissions.")
    }
    const packages: Record<string, Hashes> = Object.create(null) as Record<string, Hashes>
    const lock = lockEntries(root)
    if (fs.existsSync(path.join(root, "package-lock.json")) && !Object.keys(lock).length) throw new Error("No readable package-lock.json packages.")
    for (const install of Object.keys(lock).sort()) {
        const name = lockPackageName(install)
        if (!name?.startsWith("@starci/")) continue
        if (!/^@starci\/[a-z0-9._-]+$/iu.test(name) || install.includes("\\") || install.includes(":") || install.split("/").includes("..")) throw new Error("Invalid install path.")
        if (!relevant(gates, name)) continue
        const dir = containedPath(root, install)
        packages[install] = packageInputs(dir, name)
    }
    // Made where it is stored; a comparison makes it only when an HFS install moved and no other gate asks for the whole of it.
    const judge = before ? {} : lintReach(root, index, Object.keys(lock))
    return { source, packages, settings, judge }
}

/** Saving is separate from checking. A failed capture leaves the previous snapshot in place. */
export function saveBaseline(root: string, env: NodeJS.ProcessEnv, index: ContentIndex) {
    const inputs = capture(root, index)
    const baseline: Baseline = { ...inputs, checksum: checksum(inputs) }
    writeAtomic(baselinePath(root, env), JSON.stringify(baseline) + "\n")
    return { status: "SAVED", sources: Object.keys(inputs.source).length, installs: Object.keys(inputs.packages).length }
}

function compare(now: Hashes, before: Hashes): IndexDiff {
    return diffIndex({ paths: Object.keys(now).sort(), hashOf: file => now[file] }, new Map(Object.entries(before)))
}

/** Direct changes only. The normal gate owns dependency reach, deletion handling and the complete verdict. */
export function inputDiff(root: string, index: ContentIndex, before: Inputs, gates: ReadonlySet<FamilyId>) {
    const now = capture(root, index, gates, before)
    const source = { ...compare(now.source, before.source) }
    if (gates.size) source.modified = source.modified.filter(file => !manifest.test(file) || [...gates].some(gate =>
        gate !== "hfs" && gate !== "lint" || !before.settings[gate][file] || before.settings[gate][file] !== now.settings[gate][file]))
    const files = [...source.added, ...source.modified].sort()
    const installs = new Set([...Object.keys(before.packages), ...Object.keys(now.packages)])
    const moved = [...installs].sort().flatMap(install => {
        if (!relevant(gates, lockPackageName(install) ?? "")) return []
        const diff = compare(now.packages[install] ?? {}, before.packages[install] ?? {})
        return diff.modified.length || diff.added.length || diff.deleted.length ? [{ install, ...diff }] : []
    })
    let judge: Record<string, string> | undefined
    const packages = moved.filter(({ install }) => {
        if (lockPackageName(install) !== HFS || !gates.has("lint") || [...gates].some(gate => gate !== "lint")) return true
        judge ??= lintReach(root, index, Object.keys(lockEntries(root)))
        return !judge[install] || judge[install] !== before.judge[install]
    })
    const fullGateRequired = !!(packages.length || source.deleted.length || files.some(file => manifest.test(file)))
    return { source, packages, files, fullGateRequired }
}
