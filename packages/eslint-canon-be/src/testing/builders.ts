/** A test data builder only arranges: it never asserts, and its defaults are the same on every run. A file is a builder by its slot, `be.tests.fixtures.builders`. */
import { hfsOf } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

const BUILDERS = "be.tests.fixtures.builders"

// -- builder-arranges-only -------------------------------------------------------------------------

const JEST_GLOBALS = new Set(["expect", "jest", "describe", "it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach", "fail"])
const RANDOM_FUNCTIONS = new Set(["randomUUID", "randomBytes", "randomInt", "randomFillSync", "randomFill", "getRandomValues"])

/** A builder arranges data only: no assertion, deterministic defaults. */
export const builderArrangesOnly: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A test data builder arranges data only: no assertion, deterministic defaults." },
        schema: [],
        messages: {
            assertion: "A builder arranges data and never asserts: `{{name}}` is a test-framework global. Return the object or row and let the spec assert.",
            random: "`{{name}}` makes a builder default non-deterministic. Take ids from constants or `fakeIds()` and use a fixed date, so a failing spec reproduces.",
        },
    },
    create(context) {
        if (hfsOf(context).slotOf(context.filename) !== BUILDERS) return {}
        const sourceCode = context.sourceCode
        /** True when the identifier is not declared in the file (a framework global, not a local named `test`). */
        const isGlobal = (node: TSESTree.Identifier) => {
            for (let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(node); scope; scope = scope.upper) {
                const variable = scope.set.get(node.name)
                if (variable) return variable.defs.length === 0
            }
            return true
        }
        return {
            ImportDeclaration(node) {
                if (["expect", "@jest/globals"].includes(node.source.value)) context.report({ node, messageId: "assertion", data: { name: node.source.value } })
            },
            Identifier(node) {
                const parent = node.parent
                const used = (parent.type === "CallExpression" && parent.callee === node) || (parent.type === "MemberExpression" && parent.object === node)
                if (used && JEST_GLOBALS.has(node.name) && isGlobal(node)) context.report({ node, messageId: "assertion", data: { name: node.name } })
            },
            CallExpression(node) {
                const callee = node.callee
                if (callee.type === "Identifier" && RANDOM_FUNCTIONS.has(callee.name)) {
                    context.report({ node, messageId: "random", data: { name: `${callee.name}()` } })
                    return
                }
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" || callee.object.type !== "Identifier") return
                const owner = callee.object.name
                const method = callee.property.name
                const clock = owner === "Date" && method === "now"
                const dice = owner === "Math" && method === "random"
                const crypto = RANDOM_FUNCTIONS.has(method) || (/^(?:crypto|webcrypto)$/.test(owner) && method.startsWith("random"))
                if (clock || dice || crypto) context.report({ node, messageId: "random", data: { name: `${owner}.${method}()` } })
            },
            NewExpression(node) {
                if (node.callee.type === "Identifier" && node.callee.name === "Date" && node.arguments.length === 0) context.report({ node, messageId: "random", data: { name: "new Date()" } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "builder-arranges-only": builderArrangesOnly,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/builder-arranges-only": "error",
}
