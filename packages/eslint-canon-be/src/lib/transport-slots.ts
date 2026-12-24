/**
 * The transport slots of the HFS manifest, in one place.
 *
 * A slot id is manifest vocabulary, not a path: every rule that judges "a transport file" asks this instead of spelling
 * the ids itself. A cli command is no transport: it is an action runner of the cli feature root (slot `be.cli`). The
 * webhook and realtime kinds hold their doors in slots of their own (`be.feature.webhooks.http`, `be.feature.realtime.graphql`, `be.feature.realtime.websocket`, `be.feature.realtime.sse`): a provider webhook and a
 * push channel are doors like any other and answer to the door laws (default deny, bounded input, no envelope).
 */

import ts from "typescript"
import { hfsOf } from "./hfs.ts"
import { typed } from "./types.ts"
import type { Context } from "./rule.ts"

/** The slots of the feature kinds that are doors but are not an api's `transport/<protocol>/` folders. */
export const KIND_DOOR_SLOTS: readonly string[] = Object.freeze(["be.feature.webhooks.http", "be.feature.realtime.graphql", "be.feature.realtime.websocket", "be.feature.realtime.sse"])

/**
 * True for a slot that holds transport code (`be.transport.<protocol>` and the door slots of the webhook and realtime kinds).
 *
 * @param {string | null} slot - A slot id from `hfs.slotOf`.
 * @returns {boolean} Whether files of that slot are transport files.
 */
export const isTransportSlot = (slot: unknown): boolean => typeof slot === "string" && (slot.startsWith("be.transport.") || KIND_DOOR_SLOTS.includes(slot))

/** HTTP-serving transports a `server` app may declare in `hfs.json`. */
const HTTP_TRANSPORTS: readonly string[] = Object.freeze(["http", "graphql"])

/**
 * True for an app that serves HTTP doors: any `api` app, or a `server` app whose declared `transports` include `"http"` or `"graphql"`.
 */
export const isHttpServingApp = (app: { readonly kind: string; readonly transports?: readonly string[] }): boolean =>
    app.kind === "api" || (app.kind === "server" && Array.isArray(app.transports) && app.transports.some((transport) => HTTP_TRANSPORTS.includes(transport)))

/**
 * True for a back end whose HTTP-serving apps (`api`, or `server` declaring `http`/`graphql`) all declare `contract: "rest"` (hfs.json, contexts/code/be/transport/contract-kind.yaml):
 * its controllers are its default doors, so the rules that ask a REST route for GraphQL's evidence (a door reason, a declared operation table) do not judge it.
 */
export const servesRest = (apps: ReadonlyArray<{ readonly kind: string; readonly contract?: string; readonly transports?: readonly string[] }>): boolean => {
    const apis = apps.filter(isHttpServingApp)
    return apis.length > 0 && apis.every((app) => app.contract === "rest")
}

/** Normalize a file path into forward-slash repo-relative form via the HFS view. */
const normalizedRelative = (hfs: ReturnType<typeof hfsOf>, file: string): string => hfs.relative(file).replaceAll("\\", "/")

/** Resolve the runtime target source files of an import/export statement, narrowing named bindings via the checker when possible. */
const importedSourceFiles = (
    checker: ts.TypeChecker,
    sourceFile: ts.SourceFile,
): ts.SourceFile[] => {
    const targets: ts.SourceFile[] = []

    const addModuleTarget = (moduleSpecifier: ts.Expression): void => {
        const symbol = checker.getSymbolAtLocation(moduleSpecifier)
        for (const declaration of symbol?.getDeclarations() ?? []) {
            const target = declaration.getSourceFile()
            if (!target.isDeclarationFile) targets.push(target)
        }
    }

    const addSymbolTargets = (node: ts.Node, moduleSpecifier: ts.Expression): void => {
        let symbol = checker.getSymbolAtLocation(node)
        if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol)
        const declarations = symbol?.getDeclarations() ?? []
        if (declarations.length === 0) {
            addModuleTarget(moduleSpecifier)
            return
        }
        let added = false
        for (const declaration of declarations) {
            const target = declaration.getSourceFile()
            if (!target.isDeclarationFile) {
                targets.push(target)
                added = true
            }
        }
        if (!added) addModuleTarget(moduleSpecifier)
    }

    for (const statement of sourceFile.statements) {
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
            const specifier = statement.moduleSpecifier
            const clause = statement.importClause
            if (!clause) {
                addModuleTarget(specifier)
                continue
            }
            if (clause.isTypeOnly) continue
            if (clause.name) addSymbolTargets(clause.name, specifier)
            if (clause.namedBindings) {
                if (ts.isNamespaceImport(clause.namedBindings)) {
                    addModuleTarget(specifier)
                } else {
                    for (const element of clause.namedBindings.elements) {
                        if (element.isTypeOnly) continue
                        addSymbolTargets(element.name, specifier)
                    }
                }
            }
        } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
            if (statement.isTypeOnly) continue
            const specifier = statement.moduleSpecifier
            if (!statement.exportClause || ts.isNamespaceExport(statement.exportClause)) {
                addModuleTarget(specifier)
            } else {
                for (const element of statement.exportClause.elements) {
                    if (element.isTypeOnly) continue
                    addSymbolTargets(element.name, specifier)
                }
            }
        }
    }
    return targets
}

/** True when `appName`'s `apps/<appName>/src/**` reaches `targetRel` through `apps/<appName>/src/**` and `featurePrefix/**`. */
const appReachesFeatureFile = (
    program: ts.Program,
    checker: ts.TypeChecker,
    hfs: ReturnType<typeof hfsOf>,
    appName: string,
    featurePrefix: string,
    targetRel: string,
): boolean => {
    const appPrefix = `apps/${appName}/src/`
    const featureSrcPrefix = `src/${featurePrefix}/`
    const featureBarePrefix = `${featurePrefix}/`
    const inScope = (rel: string): boolean =>
        rel.startsWith(appPrefix) || rel.startsWith(featureSrcPrefix) || rel.startsWith(featureBarePrefix)

    const queue: ts.SourceFile[] = []
    const visited = new Set<string>()
    for (const sf of program.getSourceFiles()) {
        if (sf.isDeclarationFile) continue
        const rel = normalizedRelative(hfs, sf.fileName)
        if (rel.startsWith(appPrefix)) {
            visited.add(rel)
            queue.push(sf)
        }
    }

    while (queue.length > 0) {
        const current = queue.shift()
        if (!current) continue
        for (const next of importedSourceFiles(checker, current)) {
            const nextRel = normalizedRelative(hfs, next.fileName)
            if (nextRel === targetRel) return true
            if (!inScope(nextRel) || visited.has(nextRel)) continue
            visited.add(nextRel)
            queue.push(next)
        }
    }
    return false
}

const restReachCache = new WeakMap<ts.Program, Map<string, boolean>>()

/**
 * True when the linted file is served exclusively by `contract: "rest"` HTTP-serving apps:
 * - all HTTP-serving apps declare `contract: "rest"` (`servesRest`), OR
 * - the file lives under `apps/<restApp>/src/` of a `contract: "rest"` app, OR
 * - the file lives under `features/api/<feature>/transport/http/` and is imported (directly or transitively
 *   through `features/api/<feature>/**` and `apps/<app>/src/**`) by at least one `contract: "rest"` app
 *   and by ZERO non-REST HTTP-serving apps.
 */
export const fileServedOnlyByRestApps = (context: Context): boolean => {
    const hfs = hfsOf(context)
    if (servesRest(hfs.apps)) return true
    const httpApps = hfs.apps.filter(isHttpServingApp)
    const restApps = httpApps.filter((app) => app.contract === "rest")
    if (restApps.length === 0) return false
    const rel = normalizedRelative(hfs, context.filename)
    if (restApps.some((app) => rel.startsWith(`apps/${app.name}/src/`))) return true
    const featureMatch = /^(?:src\/)?(features\/api\/[^/]+)\/transport\/http\//.exec(rel)
    if (!featureMatch) return false
    const featurePrefix = featureMatch[1]
    if (!featurePrefix) return false

    const { program, checker } = typed(context)
    let byFile = restReachCache.get(program)
    if (!byFile) {
        byFile = new Map()
        restReachCache.set(program, byFile)
    }
    const cached = byFile.get(rel)
    if (cached !== undefined) return cached

    const nonRestHttpApps = httpApps.filter((app) => app.contract !== "rest")
    const reachedByRest = restApps.some((app) => appReachesFeatureFile(program, checker, hfs, app.name, featurePrefix, rel))
    const result = reachedByRest && !nonRestHttpApps.some((app) => appReachesFeatureFile(program, checker, hfs, app.name, featurePrefix, rel))
    byFile.set(rel, result)
    return result
}
