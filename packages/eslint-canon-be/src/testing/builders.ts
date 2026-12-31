/**
 * The rules that hold the test data builder standard (contexts/code/test.md, catalog `be-test-builder-home`, `be-test-row-by-builder`, `be-test-constraints-on`, `be-test-builder-arranges`).
 *
 * Builders live only in `src/tests/fixtures/builders/<area>.builder.ts` (slot `be.tests.fixtures.builders`). The slot manifest refuses the
 * file names (`*.repository.ts`, `*.fixture.ts`, `*.factory.ts`, a `*.builder.ts` elsewhere: BE_SOURCE_FORM); these rules judge what
 * the files DO, so a builder cannot hide under another name:
 *
 *   - `persisting-builder-in-builders-slot` (`be-test-builder-home`): a module of the test tree that exports something creating persisted rows through an
 *     EntityManager, DataSource or QueryRunner IS a builder, wherever it sits and whatever it is called, so it must be in the builders slot.
 *   - `spec-no-raw-insert` (`be-test-row-by-builder`): a spec never runs a raw INSERT/UPDATE/DELETE or writes (`save`, `insert`, ...) through a database receiver.
 *   - `spec-no-repeated-row-literal` (`be-test-row-by-builder`): a spec never builds the same persistence entity as an object literal twice; the row comes from a builder.
 *   - `builder-arranges-only` (`be-test-builder-arranges`): a builder never asserts and has deterministic defaults.
 *   - `tests-keep-constraints` (`be-test-constraints-on`): nothing in the test tree switches database constraints off.
 *
 * A receiver is recognised by its TYPE, an entity by its declaration (a class decorated with typeorm's `@Entity`), a builder file by
 * its slot; nothing is matched by a name.
 */
import { hfsOf } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

// -- persisting-builder-in-builders-slot -----------------------------------------------------------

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
