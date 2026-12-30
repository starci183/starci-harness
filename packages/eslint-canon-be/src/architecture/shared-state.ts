/**
 * The rule that keeps process-wide mutable state out of classes (catalog `be-module-shape` `BE_MODULE_SHAPE`).
 *
 * `no-module-let` already refuses a `let` or `var` at module scope; this law closes the other door to the same state, a class's static
 * members, which every app and every parallel test of one process shares. Refused in back-end source (specs and declaration files aside):
 *
 *   - a `static` class property that is not `readonly`;
 *   - an assignment (or `++`/`--`) to a static member: `ClassName.field = ...` of a class declared in the file, `this.field = ...` inside a
 *     static method, static block or static initializer, and `this.constructor.field = ...`.
 *
 * Allowed: `static readonly` constants and static methods that write no state.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { isDeclarationFile, isSpecFile } from "../lib/path.ts"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const FIX = "Keep the state on an instance created once per app in the composition root and hand it to both sides as a DI value (a provider with `useValue`); a static slot is shared by every app and test of the process."

/** The class members, instances and the static side of a class never carry process-wide state. */
export const noSharedMutableState: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No non-readonly `static` property and no assignment to a static member: process-wide mutable state lives on an instance made once per app and handed over by DI value." },
        schema: [],
        messages: {
            field: `\`static {{name}}\` is mutable state shared by every app and test of the process. Make it \`static readonly\` if it is a constant. ${FIX}`,
            write: `This assigns the static member \`{{name}}\`, process-wide mutable state shared by every app and test of the process. ${FIX}`,
        },
    },
    create(context) {
        if (isDeclarationFile(context.filename) || isSpecFile(context.filename)) return {}
        /** Whether `this` is the class itself here: the innermost `this` binder is a static method, a static block or a static initializer. */
        const staticThis: boolean[] = []
        const enter = (node: TSESTree.Node): void => {
            const parent = node.parent
            if (node.type === "StaticBlock") staticThis.push(true)
            else if (node.type === "PropertyDefinition") staticThis.push(node.static)
            else if (node.type === "FunctionExpression" && parent?.type === "MethodDefinition") staticThis.push(parent.static)
            else staticThis.push(false)
        }
        const leave = (): void => void staticThis.pop()
        const isClassName = (node: TSESTree.Identifier): boolean => {
            for (let scope: ReturnType<typeof context.sourceCode.getScope> | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
                const variable = scope.set.get(node.name)
                if (variable) return variable.defs.some((def) => def.type === "ClassName")
            }
            return false
        }
        const nameOf = (member: TSESTree.MemberExpression): string => (!member.computed && member.property.type === "Identifier" ? member.property.name : context.sourceCode.getText(member.property))
        const checkTarget = (target: TSESTree.Node): void => {
            if (target.type !== "MemberExpression") return
            const owner = target.object
            const onClass = owner.type === "ThisExpression" ? staticThis[staticThis.length - 1] === true
                : owner.type === "Identifier" ? isClassName(owner)
                : owner.type === "MemberExpression" && owner.object.type === "ThisExpression" && !owner.computed && owner.property.type === "Identifier" && owner.property.name === "constructor"
            if (onClass) context.report({ node: target, messageId: "write", data: { name: nameOf(target) } })
        }
        return {
            "StaticBlock": enter,
            "StaticBlock:exit": leave,
            "PropertyDefinition": (node) => {
                enter(node)
                if (node.static && !node.readonly && !node.declare) context.report({ node, messageId: "field", data: { name: node.key.type === "Identifier" ? node.key.name : context.sourceCode.getText(node.key) } })
            },
            "PropertyDefinition:exit": leave,
            "FunctionExpression": enter,
            "FunctionExpression:exit": leave,
            "FunctionDeclaration": enter,
            "FunctionDeclaration:exit": leave,
            AssignmentExpression: (node) => checkTarget(node.left),
            UpdateExpression: (node) => checkTarget(node.argument),
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-shared-mutable-state": noSharedMutableState,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/no-shared-mutable-state": "error",
}
