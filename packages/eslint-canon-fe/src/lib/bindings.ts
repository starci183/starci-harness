/** Canon value checks share the Grammar's scope and pattern readers. */
import type { TSESTree } from "@typescript-eslint/utils"
import { unwrap, variableOf } from "@starci/eslint-grammar-common/lib/bindings.mjs"
import { walk } from "./ast.ts"
import type { AnyContext, Node } from "./rule.ts"

export * from "@starci/eslint-grammar-common/lib/bindings.mjs"

/** An immutable local alias, excluding destructuring which selects only part of the initializer. */
export const initializer = (context: AnyContext, node: TSESTree.Identifier): Node | null => {
    const definition = variableOf(context, node)?.defs.find(entry => entry.type === "Variable" && entry.parent?.kind === "const")
    return definition?.node.type === "VariableDeclarator" && definition.node.id.type === "Identifier" ? definition.node.init : null
}

/** Follow type wrappers and immutable aliases without evaluating dynamic expressions. */
export const valueOfExpression = (context: AnyContext, input: Node): Node => {
    let value = unwrap(input)
    const seen = new Set<Node>()
    while (value.type === "Identifier" && !seen.has(value)) {
        seen.add(value)
        const init = initializer(context, value)
        if (!init) break
        value = unwrap(init)
    }
    return value
}

/** Values that cannot supply a required field, including a void expression or an alias of undefined. */
export const absentValue = (context: AnyContext, input: Node): boolean => {
    const node = valueOfExpression(context, input)
    return (node.type === "Identifier" && node.name === "undefined" && !variableOf(context, node)?.defs.length)
        || (node.type === "Literal" && node.value === null)
        || (node.type === "UnaryExpression" && node.operator === "void")
}

/** Visit expression inputs and immutable aliases, excluding non-computed property names and type annotations. */
export const someValue = (context: AnyContext, root: Node, matches: (node: Node) => boolean): boolean => {
    const seen = new Set<Node>()
    let found = false
    const visit = (input: Node): void => walk(context.sourceCode, input, node => {
        if (found || seen.has(node)) return false
        seen.add(node)
        if (node.type.startsWith("TS") && unwrap(node) === node) return false
        if (node.type === "Identifier") {
            const parent = node.parent
            if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false
            if (parent.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return false
        }
        if (matches(node)) found = true
        else if (node.type === "Identifier") {
            const init = initializer(context, node)
            if (init) visit(init)
        }
        return undefined
    })
    visit(root)
    return found
}
