/**
 * The form of a unit spec.
 *
 *   - `spec-module-definition-only-providers`: the testing module is told by its `providers` alone: no `imports`, no `override*` call.
 *   - `spec-no-module-mock`: a collaborator is provided through its injection token, never by mocking its module (`jest.mock` and its kin).
 *   - `spec-exact-values`: ids and clocks come from the doubles of the kit (`fakeIds()`, `FakeClock`), so no `expect.any(String)`,
 *     `expect.any(Number)` or `expect.any(Date)`.
 *
 * The role of a spec is told by its slot, a name by the import that binds it.
 */
import { hfsOf } from "../lib/hfs.ts"
import { keyName, nameOrValue } from "../lib/ast.ts"
import { importOf } from "../lib/import-source.ts"
import { isServiceSpecFile, isUnitSpecFile, unitRoleOfSpec } from "../lib/unit-spec.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"

const TESTING_PACKAGE = "@nestjs/testing"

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

/** The rules this law contributes to the plugin. */
export const rules = {
    "spec-module-definition-only-providers": specModuleDefinitionOnlyProviders,
    "spec-no-module-mock": specNoModuleMock,
    "spec-exact-values": specExactValues,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/spec-module-definition-only-providers": "error",
    "starci-be/spec-no-module-mock": "error",
    "starci-be/spec-exact-values": "error",
}
