/**
 * The rules that hold the composition files of a back-end app (catalog `be-app-composition-budget`
 * `BE_APP_COMPOSITION_BUDGET` and `be-app-env-required` `BE_APP_ENV_REQUIRED`). An app's `src/` holds five roles, named by the entries of its `be.app.*` slot (`lib/app-roles.mjs`):
 * `main.ts`, `app.module.ts`, `<app>.env.ts`, `<app>.options.ts` and the composition groups `compose/<area>.ts`.
 *
 *   - `app-file-budget` (`BE_APP_COMPOSITION_BUDGET`) holds each composition file to the line budget its app slot names
 *     (`budget` of the slot, keyed by the same entry: `app.module.ts` 250, `<app>.env.ts` 150, `<app>.options.ts` 200, `compose/<area>.ts` 120,
 *     `main.ts` 80), counted in lines EXCLUDING import declarations (a multi-line import counts none of its lines): an import
 *     is the cost of naming a capability, not composition. The budget is absolute, not a ratchet: an app root that outgrows it moves
 *     an area into a new group.
 */
import { lineCount } from "../../runtime/scripts/lib/line-count.mjs"
import ts from "typescript"
import { APP_ENV_ROLE, APP_OPTIONS_ROLE, appRoleOf } from "../lib/app-roles.ts"
import { hfsOf } from "../lib/hfs.ts"
import { isOwnedBy } from "../lib/declared.ts"
import { keyName, staticText } from "../lib/ast.ts"
import { isDeclarationFile, normalizePath } from "../lib/path.ts"
import { originsOfType, resolvedSymbol as resolveAlias, typed } from "../lib/types.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import { declarationsOf, signatureDeclarationOf, sourceFileOf } from "../lib/foreign.ts"

/** Type-only wrappers do not change whether an expression composes modules. */
const WRAPPERS: ReadonlySet<string> = new Set(["TSAsExpression", "TSTypeAssertion", "TSSatisfiesExpression", "TSNonNullExpression", "TSInstantiationExpression", "ChainExpression"])
/** A type-only wrapper node. */
type Wrapper = TSESTree.TSAsExpression | TSESTree.TSTypeAssertion | TSESTree.TSSatisfiesExpression | TSESTree.TSNonNullExpression | TSESTree.TSInstantiationExpression | TSESTree.ChainExpression
const isWrapper = (node: Node | null | undefined): node is Wrapper => node !== null && node !== undefined && WRAPPERS.has(node.type)
function unwrap(node: Node): Node
function unwrap(node: Node | null | undefined): Node | null | undefined
function unwrap(node: Node | null | undefined): Node | null | undefined {
    while (isWrapper(node)) node = node.expression
    return node
}

/** The known name of a member, including a static computed string. */
const memberName = (node: TSESTree.MemberExpression): string | null => node.computed ? staticText(node.property) : keyName(node.property)

/** The last name of an identifier or a statically named member expression, else null. */
const lastName = (node: Node | null | undefined): string | null => {
    node = unwrap(node)
    if (node?.type === "Identifier") return node.name
    if (node?.type === "MemberExpression") return memberName(node)
    return null
}

/** Resolve an imported or local binding without relying on its local spelling. */
const resolvedSymbol = (checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined => {
    const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node)
    return resolveAlias(checker, symbol)
}

/** The app's declared name comes from its matching env filename, not its kind's slot name. */
const appEnvNames = (filename: string, role: string): { file: string; reader: string } => {
    const root = filename.slice(0, filename.lastIndexOf("/"))
    const app = role === APP_ENV_ROLE ? (filename.split("/").at(-1) ?? "").slice(0, -".env.ts".length) : root.split("/").at(-2)
    if (app === undefined) throw new TypeError("Cannot read properties of undefined (reading 'replace')")
    const pascal = app.replace(/(?:^|[-_])([a-z\d])/g, (_: string, letter: string) => letter.toUpperCase())
    return { file: `${root}/${app}.env.ts`, reader: `read${pascal}Env` }
}

/** `be-app-env-required`: the typed app env reader owns parsing; main acquires one source and delegates once. */
export const appEnvRequired: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every app exports its typed EnvSource reader; main builds one source and delegates parsing to that reader." },
        schema: [],
        messages: {
            inline: "[BE_APP_ENV_REQUIRED] Bootstrap builds EnvSource once and delegates environment parsing only to the matching app env reader. Move this environment read or parser into `<app>.env.ts`.",
            delegate: "[BE_APP_ENV_REQUIRED] Main must build EnvSource once and call `{{reader}}` from `{{file}}` with that source once.",
        },
    },
    create(context) {
        const filename = normalizePath(context.filename)
        if (isDeclarationFile(filename)) return {}
        const hfs = hfsOf(context)
        const role = appRoleOf(hfs, filename)?.entry
        if (role !== "main.ts") return {}
        const { checker, toTs } = typed(context)
        const names = appEnvNames(filename, role)
        const ownedEnv = (type: ts.Type): boolean => originsOfType(checker, type).some((origin) => origin.name === "EnvSource" && isOwnedBy(hfs, origin.file, "platform", "config"))
        const envValue = (node: Node | null | undefined): boolean | null | undefined => node && ownedEnv(checker.getTypeAtLocation(toTs(node)))
        const matchingReader = (node: Node): boolean | undefined => {
            const symbol = resolvedSymbol(checker, toTs(node))
            return symbol?.name === names.reader && declarationsOf(symbol).some((declaration) => normalizePath(sourceFileOf(declaration).fileName) === names.file)
        }
        let sources = 0
        let delegates = 0
        let inline = false
        const reported = new WeakSet<Node>()
        const reportInline = (node: Node): void => {
            for (let parent: Node | undefined = node; parent; parent = parent.parent) if (reported.has(parent)) return
            reported.add(node)
            inline = true
            context.report({ node, messageId: "inline" })
        }
        return {
            CallExpression(node) {
                if (role !== "main.ts") return
                const declaration = signatureDeclarationOf(checker.getResolvedSignature(toTs(node)))
                if (declaration && ts.isMethodDeclaration(declaration) && declaration.name.getText() === "fromProcess"
                    && envValue(node) && isOwnedBy(hfs, normalizePath(sourceFileOf(declaration).fileName), "platform", "config")) {
                    sources += 1
                    if (sources > 1 || node.arguments.length) reportInline(node)
                    return
                }
                if (matchingReader(node.callee) && node.arguments.length === 1 && envValue(node.arguments[0])) {
                    delegates += 1
                    if (delegates > 1) reportInline(node)
                    return
                }
                const callee = unwrap(node.callee)
                if (callee.type === "MemberExpression" && envValue(callee.object) || node.arguments.some(envValue)) reportInline(node)
            },
            MemberExpression(node) {
                if (role !== "main.ts") return
                if (memberName(node) === "env" && lastName(node.object) === "process") reportInline(node)
                if (envValue(node.object) && !node.parent?.type.startsWith("CallExpression") && memberName(node) !== "fromProcess") reportInline(node)
            },
            "Program:exit"(node) {
                if (!inline && (sources !== 1 || delegates !== 1)) context.report({ node, messageId: "delegate", data: names })
            },
        }
    },
}

/** The lines of a source text that no import declaration (`import ...` or `import x = require(...)`) covers, one or many lines each. */
const linesExcludingImports = (text: string, body: ReadonlyArray<{ readonly type: string, readonly loc?: { readonly start: { readonly line: number }, readonly end: { readonly line: number } } | null }>): number => {
    const covered = new Set<number>()
    for (const statement of body) {
        if ((statement.type !== "ImportDeclaration" && statement.type !== "TSImportEqualsDeclaration") || !statement.loc) continue
        for (let line = statement.loc.start.line; line <= statement.loc.end.line; line += 1) covered.add(line)
    }
    return lineCount(text) - covered.size
}

/** Each composition file of an app stays within the line budget its app slot names, counted without its import lines. */
export const appFileBudget: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "`main.ts`, `app.module.ts`, `<app>.env.ts`, `<app>.options.ts` and `compose/<area>.ts` stay within the line budget of their app slot, counted without import lines." },
        schema: [],
        messages: {
            over: "This {{role}} has {{lines}} lines excluding imports, over its budget of {{max}} (the `budget` of slot {{slot}}). {{fix}}",
        },
    },
    create(context) {
        const filename = normalizePath(context.filename)
        if (isDeclarationFile(filename)) return {}
        const hfs = hfsOf(context)
        const role = appRoleOf(hfs, filename)
        const max = role ? hfs.slot(role.slot)?.budget?.[role.entry] : undefined
        if (!role || max === undefined || !Number.isInteger(max)) return {}
        const fix = role.entry === APP_ENV_ROLE
            ? "Keep typed, fail-fast environment parsing only here; move module composition into `compose/<area>.ts` and business code into its owning module."
            : role.entry === APP_OPTIONS_ROLE
            ? "Keep options types and port bindings here; move environment parsing into `<app>.env.ts` and module, queue or scheduler lists into `compose/<area>.ts`."
            : role.entry === "main.ts"
            ? "Move environment parsing into `<app>.env.ts` and module composition into `compose/<area>.ts`; keep the bootstrap here."
            : "Move one area of the composition into its own group `apps/<app>/src/compose/<area>.ts` and spread it in `app.module.ts`."
        return {
            "Program:exit"(node) {
                const lines = linesExcludingImports(context.sourceCode.text, node.body)
                if (lines > max) context.report({ node, loc: { line: 1, column: 0 }, messageId: "over", data: { role: role.entry, lines, max, slot: role.slot, fix } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "app-env-required": appEnvRequired,
    "app-file-budget": appFileBudget,
} satisfies Rules

/** Every rule starts at error; an app already over a budget migrates its lists into compose/. */
export const recommended: Recommended = {
    "starci-be/app-env-required": "error",
    "starci-be/app-file-budget": "error",
}
