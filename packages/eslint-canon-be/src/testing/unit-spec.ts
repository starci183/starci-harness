/**
 * The rules that hold the FORM of a unit spec (`be-spec-quality` `BE_SPEC_QUALITY`, extended by `be-spec-form-all-roles` `BE_SPEC_FORM_ALL_ROLES`).
 *
 * A unit spec is `<name>.<role>.spec.ts` beside its logic-role subject (`be-test-topology`). It builds the subject the way Nest builds it
 * and takes every double from the one shared kit, `@starci/jest-preset`:
 *
 *   - `spec-builds-with-testing-module`: the spec calls `Test.createTestingModule(...)` from `@nestjs/testing`, awaits
 *     `.compile()` and reads the subject with `.get(...)` on the resulting `TestingModule`. A spec of a value role
 *     (`ruleParams.be.valueRoles`) is exempt only while its sibling is a real boundary schema (an owner tier, zod values and types
 *     only, `schema-file-values-only`): its subject is a declared value, parsed directly.
 *   - `spec-no-new-subject`: a Nest subject comes from the module. Value objects from the sibling file are constructed directly.
 *   - `spec-module-definition-only-providers`: the module definition has a `providers` list and nothing else: no `imports` key
 *     and no `override*` call (`overrideProvider`, `overrideGuard`, `overrideModule`, `overrideFilter`, `overridePipe`,
 *     `overrideInterceptor`).
 *   - `spec-no-module-mock`: no `jest.mock`, `jest.doMock`, `jest.unstable_mockModule`, `jest.requireMock`, `jest.setMock`, of
 *     an own module or of a third-party library: a collaborator is provided through its injection token.
 *   - `no-return-only-generic`: no helper in a spec or in the test fixtures launders a cast into a name: a type parameter that
 *     appears only in the return type (`<T>(value: unknown): T`), an `unknown`/`any` parameter handed back as a concrete type,
 *     `JSON.parse(JSON.stringify(x))`, or `Object.assign(new X(), y)` returned as another type.
 *   - `spec-infra-double-from-kit`: a provider `{ provide: TOKEN, useValue: X }` takes X from the kit double the token calls
 *     for. The table (token pattern -> double) is `ruleParams.be.specDoubles` of the slot manifest, not this file.
 *   - `spec-exact-values`: no `expect.any(String)`, `expect.any(Number)` or `expect.any(Date)` (`expect` being the jest global
 *     or the `@jest/globals` import): ids and clocks come from the kit's deterministic doubles (`fakeIds()`, `FakeClock`), so a
 *     unit spec asserts the exact value.
 *   - `spec-behavior-assertion`: every `it`/`test` asserts a result or effect; a spec with only presence/truthiness
 *     assertions must assert an exact result or effect.
 *
 * Paths are asked of the slot manifest (`lib/unit-spec.mjs`), a name is judged by the import that binds it, never by its spelling.
 */
import { hfsOf } from "../lib/hfs.ts"
import { keyName, memberKeyValue, nameOrValue, walk } from "../lib/ast.ts"
import { importOf, isImportedFrom } from "../lib/import-source.ts"
import { isServiceSpecFile, isUnitSpecFile, unitRoleOfSpec } from "../lib/unit-spec.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"

const TESTING_PACKAGE = "@nestjs/testing"

/** A function a test callback or an assertion helper can be. */
type CallbackNode = TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | TSESTree.FunctionDeclaration

/** Existing service specs and every other unit-tested logic role declared by the manifest. */
const isFormSpecFile = (hfs: HfsView, filename: string) => isServiceSpecFile(hfs, filename) || unitRoleOfSpec(hfs, filename) !== null

/** Whether this callee creates a Nest testing module through its actual import. */
const isTestingFactory = (context: Context, callee: TSESTree.Expression) => {
    if (callee.type !== "MemberExpression" || callee.computed || keyName(callee.property) !== "createTestingModule") return false
    const found = importOf(context, callee.object)
    return found?.source === TESTING_PACKAGE && found.imported === "Test"
}

/** The last call in a chain `Test.createTestingModule(...).<a>().<b>()`: the `createTestingModule` call at its root, or null. */
const testingModuleRoot = (context: Context, node: Node | null): TSESTree.CallExpression | null => {
    let cursor: Node | null = node
    while (cursor) {
        if (cursor.type === "CallExpression") {
            const callee = cursor.callee
            if (isTestingFactory(context, callee)) return cursor
            cursor = callee.type === "MemberExpression" ? callee.object : null
        } else if (cursor.type === "MemberExpression") cursor = cursor.object
        else if (cursor.type === "AwaitExpression") cursor = cursor.argument
        else return null
    }
    return null
}

/** True for `Test.createTestingModule(...)` where `Test` is the import of `@nestjs/testing`. */
const isCreateTestingModule = (context: Context, node: Node) => node.type === "CallExpression" && testingModuleRoot(context, node) === node

// -- spec-builds-with-testing-module ---------------------------------------------------------------------------

// -- spec-no-new-subject ---------------------------------------------------------------------------------------

// -- spec-module-definition-only-providers -----------------------------------------------------------------------

/** The `override*` members of `TestingModuleBuilder`. */
const OVERRIDES = new Set(["overrideProvider", "overrideGuard", "overrideModule", "overrideFilter", "overridePipe", "overrideInterceptor"])

/** The testing module lists providers and nothing else. */
export const specModuleDefinitionOnlyProviders: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A logic-role unit spec's testing module has no `imports` key and no `override*` call." },
        schema: [],
        messages: {
            imports: "[BE_SPEC_FORM_ALL_ROLES] `imports` pulls a real module into a unit spec, so the test runs the module's providers instead of the doubles you list. Provide exactly the subject's constructor dependencies in `providers`.",
            override: "[BE_SPEC_FORM_ALL_ROLES] `{{method}}` swaps a provider after the module was declared. A unit spec provides its double up front: `providers: [Subject, { provide: TOKEN, useValue: double }]`.",
        },
    },
    create(context) {
        if (!isFormSpecFile(hfsOf(context), context.filename)) return {}
        return {
            CallExpression(node) {
                if (isCreateTestingModule(context, node)) {
                    const definition = node.arguments[0]
                    if (definition?.type !== "ObjectExpression") return
                    for (const property of definition.properties) {
                        const key = property.type === "Property" ? nameOrValue(property.key) : null
                        if (key === "imports") context.report({ node: property, messageId: "imports" })
                    }
                    return
                }
                const callee = node.callee
                if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" && OVERRIDES.has(callee.property.name)) {
                    context.report({ node: callee.property, messageId: "override", data: { method: callee.property.name } })
                }
            },
        }
    },
}

// -- spec-no-module-mock ---------------------------------------------------------------------------------------

/** The `jest` members that replace or fetch a module for the whole file. */
const MODULE_MOCKS = new Set(["mock", "doMock", "unstable_mockModule", "requireMock", "setMock"])

/** Whether the identifier `name` is the ambient global (or, when `source` is given, that import), not a local binding: `jest` and `expect` are the jest globals or `@jest/globals` imports. */
const isAmbientOrImported = (context: Context, node: Node, name: string, source: string | null) => {
    if (node.type !== "Identifier" || node.name !== name) return false
    const imported = importOf(context, node)
    if (imported) return source !== null && imported.source === source && imported.imported === name
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(name)
        if (variable) return variable.defs.length === 0 || scope.type === "global" || variable.defs.every((definition) => isDeclared(definition.node?.parent))
    }
    return true
}

/** `node?.declare === true` of any node: an ambient (`declare`) declaration. */
const isDeclared = (node: Node | null | undefined) => node !== null && node !== undefined && "declare" in node && node.declare === true

/** A unit spec replaces no module, its own or a library's. */
export const specNoModuleMock: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A unit spec never calls `jest.mock`, `jest.doMock`, `jest.unstable_mockModule` or `jest.requireMock`." },
        schema: [],
        messages: {
            moduleMock: "[BE_SPEC_FORM_ALL_ROLES] `jest.{{method}}(...)` replaces a whole module, so the subject runs against a stand-in the production wiring never has. Provide a collaborator through its injection token (`{ provide: TOKEN, useValue: mock<Port>() }`); a third-party library is reached through the wrapper that owns it, and the wrapper is the double.",
        },
    },
    create(context) {
        if (!isUnitSpecFile(hfsOf(context), context.filename)) return {}
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" || !MODULE_MOCKS.has(callee.property.name)) return
                if (isAmbientOrImported(context, callee.object, "jest", "@jest/globals")) context.report({ node, messageId: "moduleMock", data: { method: callee.property.name } })
            },
        }
    },
}

/** The expression under any chain of assertions, parentheses and awaits. */
function peel(expression: Node): Node
function peel(expression: Node | null | undefined): Node | null | undefined
function peel(expression: Node | null | undefined): Node | null | undefined {
    let node = expression
    // the assertions hold `expression`, an await holds `argument` (`node.expression ?? node.argument`)
    while (node && (node.type === "TSAsExpression" || node.type === "TSTypeAssertion" || node.type === "TSNonNullExpression" || node.type === "TSSatisfiesExpression" || node.type === "AwaitExpression")) node = node.type === "AwaitExpression" ? node.argument : node.expression
    return node
}

// -- spec-infra-double-from-kit --------------------------------------------------------------------------------

/** The compiled table of a manifest's `specDoubles`, cached per manifest object. */
// -- spec-exact-values -----------------------------------------------------------------------------------------

/** The global constructors whose `expect.any(...)` accepts every value of a kind, so asserts nothing exact. */
const LOOSE_KINDS = new Set(["String", "Number", "Date"])

/** A unit spec asserts the exact id and the exact date, never "some string" or "some date". */
export const specExactValues: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A logic-role unit spec never asserts `expect.any(String)`, `expect.any(Number)` or `expect.any(Date)`: ids and clocks come from `fakeIds()` and `FakeClock`, so the exact value is asserted." },
        schema: [],
        messages: {
            loose: "[BE_SPEC_FORM_ALL_ROLES] `expect.any({{kind}})` accepts every {{what}}, so the assertion proves nothing about the value the subject generated. The subject takes its ids and its clock from tokens and the spec provides the kit's deterministic doubles: `{ provide: ID_GENERATOR, useValue: fakeIds() }` and `{ provide: CLOCK, useValue: new FakeClock(...) }` from `@starci/jest-preset`. Assert the exact value ({{exact}}).",
        },
    },
    create(context) {
        if (!isFormSpecFile(hfsOf(context), context.filename)) return {}
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" || callee.property.name !== "any") return
                if (!isAmbientOrImported(context, callee.object, "expect", "@jest/globals")) return
                const kind = node.arguments[0]
                if (kind?.type !== "Identifier" || !LOOSE_KINDS.has(kind.name) || !isAmbientOrImported(context, kind, kind.name, null)) return
                const whatOf: Readonly<Record<string, string>> = { String: "string", Number: "number", Date: "date" }
                const what = whatOf[kind.name]
                const exact = kind.name === "Date" ? "the clock's date, for example `clock.now()` of the `FakeClock` the spec provides" : "the id the `fakeIds()` double hands out"
                context.report({ node, messageId: "loose", data: { kind: kind.name, what, exact } })
            },
        }
    },
}

// -- spec-behavior-assertion -----------------------------------------------------------------------------------

const PRESENCE_MATCHERS = new Set(["toBeDefined", "toBeTruthy"])

/** The matcher in `expect(value).not.resolves.toEqual(...)`, or null for another receiver. */
const matcherOf = (context: Context, node: TSESTree.CallExpression) => {
    const callee = node.callee
    if (callee.type !== "MemberExpression") return null
    const matcher = memberKeyValue(callee)
    if (typeof matcher !== "string" || !matcher.startsWith("to")) return null
    let receiver = callee.object
    while (receiver.type === "MemberExpression") receiver = receiver.object
    if (receiver.type !== "CallExpression") return null
    if (!isImportedFrom(context, receiver.callee, "@jest/globals", "expect") && !isAmbientOrImported(context, receiver.callee, "expect", "@jest/globals")) return null
    return matcher
}

const TEST_MODIFIERS = new Set<string | null>(["only", "skip", "concurrent", "failing", "each"])

/** A Jest test registration, including modifiers and both forms of `each`. */
const isTestFunction = (context: Context, node: Node | null | undefined): boolean => {
    if (!node) return false
    if (isImportedFrom(context, node, "@jest/globals", ["it", "test"])) return true
    if (isAmbientOrImported(context, node, "it", "@jest/globals") || isAmbientOrImported(context, node, "test", "@jest/globals")) return true
    if (node.type === "MemberExpression" && TEST_MODIFIERS.has(keyName(node.property))) return isTestFunction(context, node.object)
    if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && keyName(node.callee.property) === "each") return isTestFunction(context, node.callee.object)
    if (node.type === "TaggedTemplateExpression" && node.tag.type === "MemberExpression" && keyName(node.tag.property) === "each") return isTestFunction(context, node.tag.object)
    return false
}

/** The local value an identifier binds, when it can name a callback or assertion helper. */
const functionBinding = (context: Context, node: TSESTree.Identifier) => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name)
        if (!variable) continue
        const definition = variable.defs[0]
        if (definition?.type === "FunctionName") return definition.node
        if (definition?.type === "Variable") return definition.node.init
        return null
    }
    return null
}

/** An inline function or a locally bound function, following aliases without cycles. */
const functionOf = (context: Context, expression: Node | null | undefined): CallbackNode | null => {
    let node = peel(expression)
    const seen = new Set<Node>()
    while (node?.type === "Identifier") {
        if (seen.has(node)) return null
        seen.add(node)
        node = peel(functionBinding(context, node))
    }
    if (!node) return null
    return node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression" || node.type === "FunctionDeclaration" ? node : null
}

/** Assertions in the callback's executed syntax, including local helpers and passed callbacks. */
const hasAssertion = (context: Context, fn: CallbackNode, seen = new Set<CallbackNode>()): boolean => {
    if (seen.has(fn)) return false
    seen.add(fn)
    let found = false
    walk(fn.body, (node) => {
        if (found || node.type !== "CallExpression") return
        if (matcherOf(context, node) !== null) {
            found = true
            return
        }
        if (isTestFunction(context, node.callee)) return
        const functions = [node.callee, ...node.arguments].map((expression) => functionOf(context, expression)).filter((helper): helper is CallbackNode => Boolean(helper))
        found = functions.some((helper) => hasAssertion(context, helper, seen))
    }, { intoFunctions: false })
    return found
}

/** Presence alone does not prove the behavior of a logic-role subject. */
export const specBehaviorAssertion: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every logic-role unit test has an assertion, and its spec asserts behavior beyond presence or truthiness (`be-spec-form-all-roles` BE_SPEC_FORM_ALL_ROLES)." },
        schema: [],
        messages: {
            presenceOnly: "[BE_SPEC_FORM_ALL_ROLES] Every assertion in this spec checks only presence or truthiness. Assert an exact result, error or observable effect of the subject's behavior.",
            zeroAssertions: "[BE_SPEC_FORM_ALL_ROLES] This unit test has no assertion. Assert an exact result, error or observable effect of the subject's behavior in every `it`/`test` callback.",
        },
    },
    create(context) {
        if (!isFormSpecFile(hfsOf(context), context.filename)) return {}
        let firstPresence: TSESTree.CallExpression | null = null
        let behavior = false
        return {
            CallExpression(node) {
                if (isTestFunction(context, node.callee)) {
                    const callback = functionOf(context, node.arguments[1])
                    if (callback !== null && !hasAssertion(context, callback)) context.report({ node, messageId: "zeroAssertions" })
                }
                const matcher = matcherOf(context, node)
                if (matcher === null) return
                if (PRESENCE_MATCHERS.has(matcher)) firstPresence ??= node
                else behavior = true
            },
            "Program:exit"() {
                if (firstPresence !== null && !behavior) context.report({ node: firstPresence, messageId: "presenceOnly" })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "spec-module-definition-only-providers": specModuleDefinitionOnlyProviders,
    "spec-no-module-mock": specNoModuleMock,
    "spec-exact-values": specExactValues,
    "spec-behavior-assertion": specBehaviorAssertion,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/spec-module-definition-only-providers": "error",
    "starci-be/spec-no-module-mock": "error",
    "starci-be/spec-exact-values": "error",
    "starci-be/spec-behavior-assertion": "error",
}
