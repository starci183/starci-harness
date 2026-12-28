/**
 * Questions a rule asks about WHERE a value's type or a file comes from, answered by the TypeScript checker and the HFS
 * slot view - never by a receiver name, a class name or a path pattern.
 *
 * A platform port (`Logger`, `Clock`, `Inbox`) is an interface a `platform/<capability>` owner declares; a rule that
 * needs to know "is this receiver the Logger" asks whether the receiver's type is declared by that owner
 * (`isOwnedType`), so a renamed receiver, a property injection and a lookalike class in another owner all get the
 * right answer. Everything here refuses to run without typed linting (see `types.mjs`).
 */
import ts from "typescript"
import { hfsOf } from "./hfs.ts"
import { typeOrigins, typed } from "./types.ts"
import type { Context } from "./rule.ts"
import type { HfsView } from "./hfs.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Node } from "./rule.ts"
import { declarationsOf, sourceFileOf, valueDeclarationOf } from "./foreign.ts"

/** The last segment of a forward-slash path. */
export const baseName = (file: string): string => String(file).replace(/\\/g, "/").split("/").pop() ?? ""

/**
 * The capability or feature an HFS slot binds a file to (`logging` for `src/modules/platform/logging/x.ts`), or null.
 *
 * @param {object} hfs - The HFS view.
 * @param {string} file - A file path.
 * @returns {string | null} The owner name the slot binds.
 */
export const ownerNameOf = (hfs: HfsView, file: string): string | null | undefined => {
    const bindings: Readonly<Record<string, string | undefined>> = hfs.classify(file).bindings ?? {}
    if (bindings.capability ?? bindings.feature) return bindings.capability ?? bindings.feature
    // A pattern slot names its capability literally (`src/modules/platform/event-bus/`), so no variable binds it: the owner folder is its name.
    const root = hfs.ownerOf(file)
    return root === null || root === undefined ? null : root.split("/").pop()
}

/** True when the file belongs to the named capability of the named tier (`platform`, `clock`). */
export const isOwnedBy = (hfs: HfsView, file: string, tier: string | null, capability: string | null | undefined): boolean => hfs.tierOf(file) === tier && ownerNameOf(hfs, file) === capability

/** The packages that carry platform capabilities whole: what one declares counts as declared by the app's own `platform/<capability>`. */
const CAPABILITY_PACKAGES: ReadonlyMap<string, ReadonlyArray<string>> = new Map([["@starci/jobs", ["jobs", "queue", "effects"]]])

/** True when a declaration file belongs to `platform/<capability>`: the app's own owner folder, or the package that carries that capability. */
export const isCapabilityFile = (hfs: HfsView, file: string, capability: string): boolean => {
    const from = packageOfFile(file)
    return from === null ? isOwnedBy(hfs, file, "platform", capability) : (CAPABILITY_PACKAGES.get(from) ?? []).includes(capability)
}

/**
 * True when the node's type is `name` declared by the given owner (a platform port, a brand): inside the repository, or by the
 * package that carries the platform capability.
 *
 * @param {object} context - The ESLint rule context.
 * @param {object} node - The expression or type node to type.
 * @param {{ name: string, capability: string, tier?: string }} owner - The declared name and its owner; without `tier` any tier matches.
 * @returns {boolean} Whether one of the node's type origins matches.
 */
export const isOwnedType = (context: Context, node: Node, { name, capability, tier }: { name: string; capability: string; tier?: string }): boolean => {
    const hfs = hfsOf(context)
    return typeOrigins(context, node).some((origin) =>
        origin.name === name
        && (origin.module === null
            ? ownerNameOf(hfs, origin.file) === capability && (tier === undefined || hfs.tierOf(origin.file) === tier)
            : (tier === undefined || tier === "platform") && isCapabilityFile(hfs, origin.file, capability)))
}

/** True when the node is typed as the follow service of `@starci/jobs` (`JobFollow`), however the app passes the type on. */
export const isJobFollowType = (context: Context, node: Node): boolean => typeOrigins(context, node).some((origin) => origin.name === "JobFollow" && origin.module === "@starci/jobs")

/** The members of the follow service that act for a caller. */
export const JOB_FOLLOW_CALLS: ReadonlySet<string> = new Set(["assertMayFollow", "follow"])

/** The `Logger` port of `platform/logging`. */
export const isLoggerType = (context: Context, node: Node): boolean => isOwnedType(context, node, { name: "Logger", capability: "logging", tier: "platform" })

/**
 * True when the call is `<receiver>.<method>(...)` on a receiver typed as the `Logger` port.
 *
 * @param {object} context - The ESLint rule context.
 * @param {object} node - A CallExpression.
 * @returns {boolean} Whether it is a logger call.
 */
export const isLoggerCall = (context: Context, node: TSESTree.CallExpression): boolean =>
    node.callee.type === "MemberExpression" && !node.callee.computed && isLoggerType(context, node.callee.object)

/** What one enum-typed value is: the enum's name and file, or null when the type is not (only) enum members. */
const enumOf = (declaration: ts.Declaration | undefined): ts.EnumDeclaration | null => {
    if (declaration && ts.isEnumMember(declaration)) return declaration.parent
    if (declaration && ts.isEnumDeclaration(declaration)) return declaration
    return null
}

/**
 * The enums a node's value belongs to, when its type is an enum member, an enum, or a union of members.
 *
 * @param {object} context - The ESLint rule context.
 * @param {object} node - The expression to type.
 * @returns {Array<{ name: string, file: string }> | null} One entry per enum, or null when any part of the type is not an enum member.
 */
export const enumsOf = (context: Context, node: Node): { name: string; file: string }[] | null => {
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    if (!tsNode) return null
    const type = checker.getTypeAtLocation(tsNode)
    const parts = type.isUnion() ? type.types : [type]
    const found: { name: string; file: string }[] = []
    for (const part of parts) {
        const symbol = part.getSymbol?.()
        const owner = enumOf(valueDeclarationOf(symbol) ?? declarationsOf(symbol)[0])
        if (!owner) return null
        found.push({ name: owner.name.text, file: String(sourceFileOf(owner).fileName).replace(/\\/g, "/") })
    }
    return found.length > 0 ? found : null
}

/**
 * The name of the enum member an expression is, when its type is one enum-literal type (`PublicReason.SignedWebhook`).
 *
 * @param {object} context - The ESLint rule context.
 * @param {object} node - The expression to type.
 * @returns {{ enumName: string, member: string } | null} The enum and the member, or null.
 */
export const enumMemberOf = (context: Context, node: Node): { enumName: string; member: string } | null => {
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    if (!tsNode) return null
    const symbol = checker.getTypeAtLocation(tsNode).getSymbol?.()
    const declaration = valueDeclarationOf(symbol) ?? declarationsOf(symbol)[0]
    if (!declaration || !ts.isEnumMember(declaration)) return null
    return { enumName: declaration.parent.name.text, member: declaration.name.getText() }
}

/**
 * The package a declaration file belongs to (`typeorm`, `@nestjs/typeorm`), read from its innermost `node_modules/` folder, or null for the repository's own source.
 *
 * @param {string} file - A declaration file path.
 * @returns {string | null} The package name.
 */
export const packageOfFile = (file: string): string | null => {
    const normal = String(file).replace(/\\/g, "/")
    const at = normal.lastIndexOf("/node_modules/")
    if (at < 0) return null
    const parts = normal.slice(at + "/node_modules/".length).split("/")
    const head = parts[0] ?? ""
    return head.startsWith("@") ? `${head}/${parts[1]}` : head
}

/** The ports `platform/inbox` declares a delivery claim on: `Inbox`, and `EntityInbox`, which extends it with `claimRow`. */
const INBOX_PORTS: ReadonlyArray<string> = ["Inbox", "EntityInbox"]

/** The receiver is typed as the `Inbox` port of `platform/inbox` or its `EntityInbox` extension, never a lookalike of another owner. */
export const isInboxPortType = (context: Context, node: Node): boolean =>
    INBOX_PORTS.some((name) => isOwnedType(context, node, { name, capability: "inbox", tier: "platform" }))

/**
 * The claim a call makes on an inbox port: `claim` (source, eventId[, tx]) answers whether the delivery is new; `claimRow`
 * (source, eventId, tx, receipt) claims, then inserts the receipt row only for the winning claim and answers its id, undefined
 * on a repeat. Null for any other call: a computed or optional member, another method, too few arguments or another receiver.
 */
export const inboxClaimOf = (context: Context, call: Node | null | undefined): "claim" | "claimRow" | null => {
    if (call?.type !== "CallExpression" || call.optional) return null
    const callee = call.callee
    if (callee.type !== "MemberExpression" || callee.computed || callee.optional || callee.property.type !== "Identifier") return null
    const method = callee.property.name
    const arity = method === "claim" ? 2 : method === "claimRow" ? 4 : Number.POSITIVE_INFINITY
    if (call.arguments.length < arity || call.arguments.some((argument) => argument.type === "SpreadElement")) return null
    return isInboxPortType(context, callee.object) ? (method === "claim" ? "claim" : "claimRow") : null
}

/**
 * Whether `test` refuses the repeat `target` answered (the awaited claim, or the binding holding it): `!target` for both claims,
 * `target === false` for `claim`, `target === undefined` for `claimRow`; `loose` also admits `==`. `same` compares a stored
 * answer by its binding.
 */
export const refusesRepeat = (
    test: Node | null | undefined,
    target: Node,
    method: "claim" | "claimRow",
    { same, loose = false }: { same: (left: Node, right: Node) => boolean; loose?: boolean },
): boolean => {
    if (!test) return false
    if (test.type === "UnaryExpression" && test.operator === "!") return test.argument === target || same(test.argument, target)
    if (test.type !== "BinaryExpression" || !(test.operator === "===" || (loose && test.operator === "=="))) return false
    const repeat = (node: Node): boolean => method === "claim"
        ? node.type === "Literal" && node.value === false
        : node.type === "Identifier" && node.name === "undefined"
    const answer = (node: Node): boolean => node === target || same(node, target)
    return (answer(test.left) && repeat(test.right)) || (answer(test.right) && repeat(test.left))
}
