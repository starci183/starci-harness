// Package evidence stored alongside the local import edges. Never store verdicts.
import path from "node:path"
import type { SourceFile } from "typescript"
import { fileURLToPath } from "node:url"
import { isProductionSource, moduleReferences, type ModuleReference } from "../../architecture/typescript.mjs"
import { loadTypescript } from "../../../lib/package-at.mjs"
import { readText } from "../read.mjs"
import type { Ts } from "../rule-types.mjs"

export interface Use {
    specifier: string
    runtime: boolean
    line: number
    registrations: string[]
    /** Whether it takes `getRequestConfig` of `next-intl/server`, the one export of that entry an app does not build with itself. */
    buildsRequestConfig?: boolean
}

function packageFacts(ts: Ts, node: SourceFile, refs: ModuleReference[]): Use[] {
    const uses: Use[] = []
    const bindings = new Map<string, { use: Use, imported: string }>()
    for (const { specifier, runtime, declaration, node: location } of refs) {
        if (/^[./#]/u.test(specifier)) continue
        const use: Use = { specifier, runtime, line: node.getLineAndCharacterOfPosition(location.getStart(node)).line + 1, registrations: [] }
        uses.push(use)
        if (!runtime || !ts.isImportDeclaration(declaration)) continue
        const names = declaration.importClause?.namedBindings
        if (!names) continue
        if (specifier === "next-intl/server" && ts.isNamedImports(names) && names.elements.some(item => !item.isTypeOnly && (item.propertyName ?? item.name).text === "getRequestConfig")) use.buildsRequestConfig = true
        if (ts.isNamespaceImport(names)) bindings.set(names.name.text, { use, imported: "*" })
        else for (const item of names.elements) {
            const imported = (item.propertyName ?? item.name).text
            if (!item.isTypeOnly && (imported.endsWith("Module") || imported.startsWith("create"))) bindings.set(item.name.text, { use, imported })
        }
    }
    if (bindings.size) {
        const visit = (item: import("typescript").Node): void => {
            if (ts.isCallExpression(item) && ts.isIdentifier(item.expression)) {
                const binding = bindings.get(item.expression.text)
                if (binding?.imported.startsWith("create")) binding.use.registrations.push(binding.imported)
            }
            if (ts.isCallExpression(item) && ts.isPropertyAccessExpression(item.expression) && /^register(?:Async)?$/u.test(item.expression.name.text)) {
                const target = item.expression.expression
                if (ts.isIdentifier(target)) {
                    const binding = bindings.get(target.text)
                    if (binding?.imported.endsWith("Module")) binding.use.registrations.push(binding.imported)
                } else if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression)) {
                    const binding = bindings.get(target.expression.text)
                    if (binding?.imported === "*") binding.use.registrations.push(target.name.text)
                }
            }
            ts.forEachChild(item, visit)
        }
        visit(node)
    }
    return uses
}

export const applicationSource = (name: string) => /\.[cm]?[jt]sx?$/iu.test(name) &&
    !/(?:^|\/)(?:__tests__|__mocks__|tests?|node_modules|__generated__|dist|coverage|\.next)\//u.test(name)

export function collectPackageFacts(root: string, files: string[]) {
    const rows = new Map<string, { uses: Use[] }>()
    const ts = loadTypescript(root, path.dirname(fileURLToPath(import.meta.url)))
    if (!ts) throw new Error("HFS needs TypeScript to inspect package imports")
    for (const name of files) {
        if (!applicationSource(name)) continue
        const text = readText(root, name)
        if (text === null) continue
        const node = ts.createSourceFile(path.resolve(root, name), text, ts.ScriptTarget.Latest, true)
        if (isProductionSource(root, node)) rows.set(name, { uses: packageFacts(ts, node, moduleReferences(ts, node, null).found) })
    }
    return rows
}
