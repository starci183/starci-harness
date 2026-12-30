/**
 * The rule that keeps one name for "a module that takes no options" (catalog `be-module-shape` `BE_MODULE_SHAPE`).
 *
 * A `<x>.options.ts` whose options type is empty declares `export type XOptions = EmptyOptions`, with `EmptyOptions` from
 * `@starci/common` (`Record<never, never>`). Refused in a `*.options.ts`:
 *
 *   - an exported type alias of `Record<string, never>` (its index signature turns the `isGlobal` extra that
 *     `defineCapabilityModule` adds into `never`, so `X.register({ isGlobal: true })` stops compiling) or of
 *     `Record<never, never>` written out (one named type, never a repeat per file);
 *   - an exported interface with no members and no `extends` (`@typescript-eslint/no-empty-object-type` rejects it).
 *
 * The fix rewrites the declaration to `export type XOptions = EmptyOptions` and adds `import type { EmptyOptions } from
 * "@starci/common"` unless the file already imports it. It is offered only when the declaration is a plain one (no type
 * parameters, no `declare`, no extra heritage) and `EmptyOptions` is free or already that import.
 */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { normalizePath } from "../lib/path.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const IMPORT_LINE = 'import type { EmptyOptions } from "@starci/common"\n'

/** `Record<string, never>` or `Record<never, never>`. */
const isEmptyRecord = (node: TSESTree.TypeNode): boolean => {
    if (node.type !== "TSTypeReference" || node.typeName.type !== "Identifier" || node.typeName.name !== "Record") return false
    const args = node.typeArguments?.params
    if (!args || args.length !== 2) return false
    const [key, value] = args
    return value?.type === "TSNeverKeyword" && (key?.type === "TSNeverKeyword" || key?.type === "TSStringKeyword")
}

/** The options type of a module that takes none is the shared `EmptyOptions`, never a repeated record or an empty interface. */
export const emptyOptionsType: RuleModule = {
    meta: {
        type: "problem",
        fixable: "code",
        docs: { description: "An options type with no options in a `*.options.ts` is `EmptyOptions` from `@starci/common`, never `Record<string, never>`, a written-out `Record<never, never>` or an empty interface." },
        schema: [],
        messages: {
            record: "`{{name}}` is `{{written}}`. An options type with no options is `EmptyOptions` from `@starci/common`: `export type {{name}} = EmptyOptions`. `Record<string, never>` has an index signature that turns the `isGlobal` extra of the configurable module into `never`, so `{{name}}`'s module could not be registered with `{ isGlobal: true }`.",
            iface: "`{{name}}` is an empty interface, which `@typescript-eslint/no-empty-object-type` rejects. An options type with no options is `EmptyOptions` from `@starci/common`: `export type {{name}} = EmptyOptions`.",
        },
    },
    create(context) {
        if (!normalizePath(context.filename).endsWith(".options.ts")) return {}
        const source = context.sourceCode
        const program = source.ast
        /** The fixes that rewrite one exported declaration, or null when the file cannot take them safely. */
        const fixesFor = (fixer: TSESLint.RuleFixer, exported: TSESTree.ExportNamedDeclaration, name: string) => {
            const taken = source.scopeManager?.scopes.find((scope) => scope.type === "module")?.set.get("EmptyOptions") ?? source.scopeManager?.globalScope?.set.get("EmptyOptions")
            const imported = taken?.defs.some((def) => def.type === "ImportBinding" && String(def.parent && "source" in def.parent ? def.parent.source.value : "") === "@starci/common") ?? false
            if (taken && !imported) return null
            const rewritten = fixer.replaceText(exported, `export type ${name} = EmptyOptions`)
            if (imported) return [rewritten]
            const lastImport = [...program.body].reverse().find((statement) => statement.type === "ImportDeclaration")
            return [rewritten, lastImport ? fixer.insertTextAfter(lastImport, `\n${IMPORT_LINE.trimEnd()}`) : fixer.insertTextBeforeRange([0, 0], IMPORT_LINE + (program.body.length > 0 ? "\n" : ""))]
        }
        return {
            ExportNamedDeclaration(node) {
                const declaration = node.declaration
                if (!declaration) return
                if (declaration.type === "TSTypeAliasDeclaration" && isEmptyRecord(declaration.typeAnnotation)) {
                    const name = declaration.id.name
                    const plain = !declaration.typeParameters && !declaration.declare
                    context.report({
                        node: declaration,
                        messageId: "record",
                        data: { name, written: source.getText(declaration.typeAnnotation) },
                        fix: plain ? (fixer) => fixesFor(fixer, node, name) : null,
                    })
                } else if (declaration.type === "TSInterfaceDeclaration" && declaration.body.body.length === 0 && declaration.extends.length === 0) {
                    const name = declaration.id.name
                    const plain = !declaration.typeParameters && !declaration.declare
                    context.report({
                        node: declaration,
                        messageId: "iface",
                        data: { name },
                        fix: plain ? (fixer) => fixesFor(fixer, node, name) : null,
                    })
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "empty-options-type": emptyOptionsType,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/empty-options-type": "error",
}
