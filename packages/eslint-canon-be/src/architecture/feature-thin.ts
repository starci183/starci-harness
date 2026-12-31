/**
 * The rules that hold the thin-feature law (`be-feature-thin` `BE_FEATURE_THIN`) and close the support-role escape
 * (`feature-logic-role` `HFS_FEATURE_LOGIC_ROLE`).
 *
 * A file of the feature tier whose role is one of `ruleParams.be.thinRoles` of the slot manifest
 * (`<name>.handler.ts`, `<name>.resolver.ts`, `<name>.consumer.ts`, `<name>.processor.ts`, `<name>.step.ts`,
 * `<name>.webhook.ts`, `<name>.mapper.ts`, ...) is a door: it maps its parameters and makes ONE delegating
 * call into the modules (a service, the command or query bus, the event bus, a queue producer). No branch,
 * loop, `try` or `throw` on business data and no computation lives in it - the logic belongs to the modules,
 * where every file is unit-covered at 100, and orchestration (step order, compensation, claim, fencing,
 * retry) belongs to the platform. A `mapper` file holds only property mapping: `*.mapper.ts` calls, `new`, and the shape conversions `map` and `toISOString`
 * expressions, no delegating call at all.
 *
 * Kind comes from the SLOT and the TIER (`hfs.tierOf(filename)`, `hfs.ruleParams.thinRoles`), the role from
 * the file-name suffix the closed role vocabulary defines - never a path regex. What a receiver is comes
 * from its TYPE (`Logger` of `platform/logging`, `WebhookSignatureService` of `platform/http-security`) and
 * from whether the member is injected (`injectedMembers`); what a free function is comes from the file its
 * import resolves to. A job `step` records its fence through `JobClaims` (`advance`), and a webhook proves its signature through the shared `verify`
 * or a declared domain verifier as its first call: a separate gate call is free beside the one intake delegation.
 * A combined domain proof and intake counts as the delegation. `.spec.ts` and `.d.ts` are never judged, and neither is a file whose tier is not
 * `feature` or whose role is not a thin role. A clean thin file is never flagged: that is the bar.
 */
import { DECISION_NODES } from "../lib/doors.ts"
import { hfsOf } from "../lib/hfs.ts"
import { isImportedFrom } from "../lib/import-source.ts"
import { baseName } from "../lib/ports.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleListener, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"

/** A node of one of the `DECISION_NODES` types: the visitors built over that set receive only these. */
type BranchNode = TSESTree.IfStatement | TSESTree.SwitchStatement | TSESTree.ConditionalExpression | TSESTree.ForStatement | TSESTree.ForInStatement
    | TSESTree.ForOfStatement | TSESTree.WhileStatement | TSESTree.DoWhileStatement | TSESTree.TryStatement | TSESTree.ThrowStatement | TSESTree.LogicalExpression

/** A node of one of the `COMPUTE_NODES` types: the visitors built over that set receive only these. */
type ComputeNode = TSESTree.BinaryExpression | TSESTree.UnaryExpression | TSESTree.UpdateExpression | TSESTree.AssignmentExpression

/** The expressions that compute a value (a `TemplateLiteral` with an expression joins them). */
const COMPUTE_NODES = new Set(["BinaryExpression", "UnaryExpression", "UpdateExpression", "AssignmentExpression"])

/** What one decision or loop node is called in a message. */
const BRANCH_WHAT: Readonly<Record<string, string>> = {
    IfStatement: "an `if`",
    SwitchStatement: "a `switch`",
    ConditionalExpression: "a ternary",
    ForStatement: "a `for`",
    ForInStatement: "a `for-in`",
    ForOfStatement: "a `for-of`",
    WhileStatement: "a `while`",
    DoWhileStatement: "a `do-while`",
    TryStatement: "a `try`",
    ThrowStatement: "a `throw`",
}

/** The closed-vocabulary role a file name carries (`<name>.<role>.ts` gives `<role>`), or null. */
const roleOf = (filename: string): string | null => /\.([a-z][a-z0-9-]*)\.ts$/.exec(baseName(filename))?.[1] ?? null

/** A declaration's signed numeric literal is still data, including an enum member or a constant. */
const isSignedNumericLiteral = (node: Node): boolean => node.type === "UnaryExpression" && ["+", "-"].includes(node.operator)
    && node.argument.type === "Literal" && typeof node.argument.value === "number"

/** A DTO's decorator application declares metadata; calls inside its arguments remain ordinary executable calls. */
const isDecoratorApplication = (node: TSESTree.CallExpression): boolean => node.parent?.type === "Decorator" && node.parent.expression === node

/** A Nest command/query constructor initializes its data base through the required, argument-free super call. */
const isCqrsDataConstructor = (context: Context, node: TSESTree.CallExpression): boolean => {
    if (node.callee.type !== "Super" || node.arguments.length !== 0) return false
    for (let parent: Node | undefined = node.parent; parent; parent = parent.parent) {
        if (parent.type === "MethodDefinition") {
            const declaration = parent.parent?.parent
            const superClass = declaration?.type === "ClassDeclaration" || declaration?.type === "ClassExpression" ? declaration.superClass : undefined
            return parent.kind === "constructor" && isImportedFrom(context, superClass, "@nestjs/cqrs", ["Command", "Query"])
        }
        if (["FunctionDeclaration", "ArrowFunctionExpression"].includes(parent.type)) return false
    }
    return false
}

/**
 * `registerEnumType(...)` of `@nestjs/graphql` at module top level of a `<name>.type.ts` file of the GraphQL transport slot
 * (`be.transport.graphql`). It declares a schema enum: `starci app emit` loads only the resolver, scalar and `include` module files, so the
 * registration must sit in a file the resolver imports, and the `.type.ts` is that file.
 * The same call in any other role or slot, or nested in a function, stays executable logic.
 */
const isEnumRegistration = (context: Context, hfs: HfsView, node: TSESTree.CallExpression, role: string): boolean => role === "type"
    && hfs.slotOf(context.filename) === "be.transport.graphql"
    && node.parent?.type === "ExpressionStatement" && node.parent.parent?.type === "Program"
    && isImportedFrom(context, node.callee, "@nestjs/graphql", ["registerEnumType"])

/** Non-door feature roles declare data; renaming a policy or a guard must never hide business logic from `be-feature-thin`. */
export const featureLogicRole: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Non-door roles in the feature tier may declare data, types and DTO metadata, but cannot hold decisions, computation or executable calls." },
        schema: [],
        messages: {
            logic: "[HFS_FEATURE_LOGIC_ROLE] {{what}} puts executable logic in a feature `<name>.{{role}}.ts` support or data file. Keep its declarations and data here; put business logic in the tested modules and delegate through a declared thin feature role.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const name = baseName(context.filename)
        if (name.endsWith(".spec.ts") || name.endsWith(".d.ts")) return {}
        const role = roleOf(name)
        if (role === null || (hfs.ruleParams.thinRoles ?? []).includes(role)) return {}
        if (hfs.tierOf(context.filename) !== "feature") return {}
        // The feature's Nest composition is governed by the module laws. A module suffix in support/ is still support.
        if (["module", "module-definition"].includes(role) && hfs.slotOf(context.filename) !== "be.feature.application.support") return {}

        const report = (node: Node, what: string | undefined): void => context.report({ node, messageId: "logic", data: { what, role } })
        const visitors: RuleListener = {}
        for (const type of DECISION_NODES) {
            visitors[type] = (node: BranchNode) => report(node, node.type === "LogicalExpression" ? `a \`${node.operator}\`` : BRANCH_WHAT[type])
        }
        for (const type of COMPUTE_NODES) {
            visitors[type] = (node: ComputeNode) => {
                if (!isSignedNumericLiteral(node)) report(node, `an \`${node.operator}\``)
            }
        }
        visitors.TemplateLiteral = (node) => {
            if (node.expressions.length > 0) report(node, "a template literal with an expression")
        }
        visitors.CallExpression = (node) => {
            if (!isDecoratorApplication(node) && !isCqrsDataConstructor(context, node) && !isEnumRegistration(context, hfs, node, role)) report(node, `the call \`${context.sourceCode.getText(node.callee)}\``)
        }
        visitors.TaggedTemplateExpression = (node) => report(node, `the tagged call \`${context.sourceCode.getText(node.tag)}\``)
        visitors.NewExpression = (node) => report(node, `the construction \`${context.sourceCode.getText(node.callee)}\``)
        return visitors
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "feature-logic-role": featureLogicRole,
} satisfies Rules

/** Every rule of this law at `error`. */
export const recommended: Recommended = {
    "starci-be/feature-logic-role": "error",
}
