/**
 * What the nivoos SDK declares, by the member: the `objects` door of its `reach` and the `error` of an answer. A rule asks where the member
 * is declared, so the SDK's own source, which imports it by a relative path, and a package, which imports it by name, are read the same.
 */
import { typeOf } from "./declared.ts"
import { declarationsOf, sourceFileOf } from "./foreign.ts"
import type { Context, Node } from "./rule.ts"

/** The SDK as an installed package or as the root workspace package `packages/nivoos-sdk`. */
const SDK_FILE = /\/(?:node_modules\/@starci|packages)\/nivoos-sdk\//

/**
 * Whether every member of `names` of the node's type is declared by the SDK.
 *
 * @param context - The ESLint rule context.
 * @param node - The expression that holds the members (`reach`, `written`).
 * @param names - The member names.
 * @returns False for a type without one of them, and for a member any other file declares.
 */
export const hasSdkMembers = (context: Context, node: Node, ...names: readonly string[]): boolean => {
    const type = typeOf(context, node)
    return names.every((name) => {
        const declarations = declarationsOf(type?.getProperty(name))
        return declarations.length > 0 && declarations.every((declaration) => SDK_FILE.test(sourceFileOf(declaration).fileName.replaceAll("\\", "/")))
    })
}
