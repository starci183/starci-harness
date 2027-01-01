// package-uses.mts - the packages a source file takes, as its parse says it: each specifier, whether it is there when the code runs, and what the file registers of it. No verdict.
import type { SourceFile } from "typescript"
import type { TypeScriptApi } from "../architecture/config.mjs"
import { moduleReferences } from "../architecture/typescript.mjs"

export interface Use {
    specifier: string
    runtime: boolean
    line: number
    registrations: string[]
    /** Whether it takes `getRequestConfig` of `next-intl/server`, the one export of that entry an app does not build with itself. */
    buildsRequestConfig?: boolean
}

export function packageUses(ts: TypeScriptApi, node: SourceFile): Use[] {
    const uses: Use[] = []
    const bindings = new Map<string, { use: Use, imported: string }>()
    for (const { specifier, runtime, declaration, node: location } of moduleReferences(ts, node, null).found) {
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
