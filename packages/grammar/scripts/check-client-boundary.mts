import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

/**
 * Contract check (U2-G7): a Grammar module that calls a React hook, `createContext`, or one of the region wrappers
 * (`withRegionLoading`, `withRegionInert`, `withRegionGeometry`) at module level or in its render needs `"use client"`, or a server
 * component that imports it fails with "Attempted to call withRegionLoading() from the server". The directive must be the first
 * statement of the file. Fails on a module that needs it and does not carry it. Frames that only call `createElement` are server safe.
 *
 * And the other direction: on the server everything a `"use client"` module exports is a client REFERENCE, a component to render and nothing else.
 * Calling it ("Attempted to call isTabTuple() from the server") or reading a property of it throws at request time while the build stays green, so a
 * module without the directive that a public entry reaches may render such an import (a JSX tag, the first argument of React's `createElement`), hold it
 * in a list or compare it by identity, never call or read it. A helper or a constant both sides need lives in a module without the directive.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src")
const CLIENT_CALLS = /(?<![\w.])(use[A-Z]\w*|withRegionLoading|withRegionInert|withRegionGeometry|createContext)\s*(<[^>(]*>)?\(/g
const DIRECTIVE = /^\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*(["'])use client\1/
const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = resolve(dir, name)
        if (statSync(path).isDirectory()) return name === "stories" ? [] : walk(path)
        return /\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts") && !/\.(test|spec)\./.test(name) ? [path] : []
    })
const problems: string[] = []
let checked = 0
for (const dir of ["core", "common", "offset-pop"]) {
    for (const file of walk(resolve(root, dir))) {
        checked += 1
        const source = readFileSync(file, "utf8")
        if (DIRECTIVE.test(source)) continue
        const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
        const calls = new Set<string>()
        for (const match of code.matchAll(CLIENT_CALLS)) {
            const before = code.slice(Math.max(0, (match.index ?? 0) - 9), match.index)
            if (/function\s*$/.test(before) || /\bconst\s*$/.test(before)) continue
            calls.add(match[1] ?? "")
        }
        if (calls.size > 0) problems.push(`${relative(root, file).replaceAll("\\", "/")}: calls ${[...calls].join(", ")} without "use client" as its first statement`)
    }
}

/** The modules a server component loads: from every public entry of the manifest through the modules without the directive, stopping at each client module. */
const parsed = ts.getParsedCommandLineOfConfigFile(resolve(root, "..", "tsconfig.build.json"), { noEmit: true }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")) },
})
if (parsed === undefined) throw new Error("tsconfig.build.json: not readable")
const program = ts.createProgram(parsed.fileNames, parsed.options)
const checker = program.getTypeChecker()
const shown = (file: ts.SourceFile): string => relative(root, file.fileName).replaceAll("\\", "/")
const isOwn = (file: ts.SourceFile): boolean => !shown(file).startsWith("..")
const isClient = (file: ts.SourceFile): boolean => DIRECTIVE.test(file.text)
const manifest = JSON.parse(readFileSync(resolve(root, "..", "package.json"), "utf8")) as { readonly exports: Readonly<Record<string, string | { readonly import?: string }>> }
const entries = Object.values(manifest.exports).flatMap((target) => {
    const built = typeof target === "string" ? undefined : target.import
    if (built === undefined) return []
    const source = [".ts", ".tsx"].map((end) => program.getSourceFile(resolve(root, "..", built.replace(/^\.\/dist\//, "src/").replace(/\.js$/, end)))).find((file) => file !== undefined)
    if (source === undefined) throw new Error(`package.json exports ${built}, which no source module builds`)
    return [source]
})
const loadedBy = (file: ts.SourceFile): ts.SourceFile[] => file.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return []
    if (statement.moduleSpecifier === undefined || (ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly === true : statement.isTypeOnly)) return []
    const module = checker.getSymbolAtLocation(statement.moduleSpecifier)?.declarations?.[0]
    return module !== undefined && ts.isSourceFile(module) && isOwn(module) ? [module] : []
})
const onServer = new Set<ts.SourceFile>()
for (const queue = [...entries]; queue.length > 0;) {
    const file = queue.pop()
    if (file === undefined || onServer.has(file) || isClient(file)) continue
    onServer.add(file)
    queue.push(...loadedBy(file))
}

/** The first client module an imported name passes through on its way to its declaration (a re-export of a client module is a reference too). */
const clientSourceOf = (name: ts.Symbol): string | undefined => {
    for (let at: ts.Symbol | undefined = name; at !== undefined && (at.flags & ts.SymbolFlags.Alias) !== 0;) {
        at = checker.getImmediateAliasedSymbol(at)
        const file = at?.declarations?.[0]?.getSourceFile()
        if (file !== undefined && isOwn(file) && isClient(file)) return shown(file)
    }
    return undefined
}
const isReactCreateElement = (callee: ts.Expression): boolean => {
    const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee) ? callee.name : callee)
    return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).name === "createElement"
}
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken])
/** Rendered, held or compared by identity: all a server module may do with a client reference. */
const isReferenceUse = (node: ts.Expression): boolean => {
    const user = node.parent
    if (ts.isJsxOpeningElement(user) || ts.isJsxSelfClosingElement(user) || ts.isJsxClosingElement(user)) return user.tagName === node
    if (ts.isCallExpression(user)) return user.arguments[0] === node && isReactCreateElement(user.expression)
    if (ts.isBinaryExpression(user)) return EQUALITY.has(user.operatorToken.kind)
    return ts.isShorthandPropertyAssignment(user) || ts.isArrayLiteralExpression(user) || (ts.isPropertyAssignment(user) && user.initializer === node)
}
for (const file of onServer) {
    const found = new Set<string>()
    const visit = (node: ts.Node): void => {
        if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return
        if (ts.isIdentifier(node)) {
            const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
            const from = symbol === undefined ? undefined : clientSourceOf(symbol)
            // `namespace.name`: the use is that of the whole expression.
            const used = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node
            if (from !== undefined && !isReferenceUse(used)) found.add(`${shown(file)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${node.text} of ${from} ("use client") is a reference on the server: rendered, never called or read; move it to a module without the directive`)
        }
        ts.forEachChild(node, visit)
    }
    visit(file)
    problems.push(...found)
}

if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
}
console.log(`client boundary: ${checked} modules, every one that calls a hook, createContext or a region wrapper is "use client"; ${onServer.size} load on the server and none calls or reads a client reference`)
