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
import ts from "typescript"
import { hfsOf } from "../lib/hfs.ts"
import { keyName, memberKeyValue, nameOrValue, walk } from "../lib/ast.ts"
import { importOf, isImportedFrom } from "../lib/import-source.ts"
import { normalizePath } from "../lib/path.ts"
import { isPackageType, resolvedSymbol, typeOrigins, typed } from "../lib/types.ts"
import { baseOf, isServiceSpecFile, isUnitSpecFile, isValueRoleSpec, unitRoleOfSpec } from "../lib/unit-spec.ts"
import { isRealSubjectValue, valueObjectsOfSibling } from "../lib/subject-values.ts"
import { ownerNameOf } from "../lib/ports.ts"
import { siblingIsValueSchema } from "../lib/schema-values.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsRuleParams, HfsView } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

const TESTING_PACKAGE = "@nestjs/testing"

/** A function a helper rule judges: a declaration, an expression, an arrow or a `declare function`. */
type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression | TSESTree.TSDeclareFunction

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

/** A logic-role spec builds its subject through the Nest testing module. */
export const specBuildsWithTestingModule: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A logic-role unit spec calls `Test.createTestingModule(...)` from `@nestjs/testing`, awaits `.compile()` and reads the subject with `.get(...)`." },
        schema: [],
        messages: {
            noModule: "[BE_SPEC_FORM_ALL_ROLES] This logic-role spec never calls `Test.createTestingModule(...)` from `@nestjs/testing`. Build the subject the way Nest does, so its constructor injectors are exercised: `const moduleRef = await Test.createTestingModule({ providers: [Subject, { provide: TOKEN, useValue: double }] }).compile()`.",
            noCompile: "[BE_SPEC_FORM_ALL_ROLES] `Test.createTestingModule(...)` is never followed by `.compile()`, so no module exists to read the subject from.",
            noGet: "[BE_SPEC_FORM_ALL_ROLES] The subject is never read with `moduleRef.get(Subject)` from the compiled `TestingModule`. Read it from the module, do not hold a second construction path.",
        },
    },
    create(context) {
        const filename = context.filename
        // a value role (a zod schema) declares a value Nest never constructs: its spec parses it and builds no module, but only when the
        // sibling really is one (a boundary schema of an owner tier holding zod values and types, nothing else); any other file keeps the rule
        const hfs = hfsOf(context)
        if (!isFormSpecFile(hfs, filename)) return {}
        if (isValueRoleSpec(hfs, filename) && siblingIsValueSchema(hfs, filename)) return {}
        // a value-object subject (undecorated, no constructor injection token) is built with `new`: Nest never constructs it
        const valueObjectSpec = valueObjectsOfSibling(context).length > 0
        let created: TSESTree.CallExpression | null = null
        let compiled = false
        let read = false
        return {
            CallExpression(node) {
                if (isCreateTestingModule(context, node)) created ??= node
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                if (callee.property.name === "compile" && (testingModuleRoot(context, callee.object) !== null || isPackageType(context, callee.object, "TestingModuleBuilder", TESTING_PACKAGE))) compiled = true
                if (callee.property.name === "get" && isPackageType(context, callee.object, "TestingModule", TESTING_PACKAGE)) read = true
            },
            "Program:exit"(node) {
                if (created === null && valueObjectSpec) return
                if (created === null) context.report({ node, messageId: "noModule" })
                else if (!compiled) context.report({ node: created, messageId: "noCompile" })
                else if (!read) context.report({ node: created, messageId: "noGet" })
            },
        }
    },
}

// -- spec-no-new-subject ---------------------------------------------------------------------------------------

/** The last path segment of a module specifier, without an extension. */
const moduleStem = (specifier: string) => (String(specifier).replace(/\\/g, "/").split("/").pop() ?? "").replace(/\.[cm]?[jt]s$/, "")

/** A Nest provider is never constructed by hand. */
export const specNoNewSubject: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A unit spec builds Nest providers through the testing module and constructs value objects directly." },
        schema: [],
        messages: {
            construct: "[BE_SPEC_FORM_ALL_ROLES] `new {{name}}(...)` builds the subject by hand, so its injectors are never exercised and a constructor change goes unnoticed. Provide it in `Test.createTestingModule({ providers: [{{name}}, ...] })` and read it with `moduleRef.get({{name}})`.",
        },
    },
    create(context) {
        const filename = context.filename
        if (!isFormSpecFile(hfsOf(context), filename)) return {}
        const stem = baseOf(filename).replace(/\.spec\.ts$/, "")
        const locals = new Set<string>()
        const namespaces = new Set<string>()
        const valueObjects = new Set(valueObjectsOfSibling(context))
        return {
            ImportDeclaration(node) {
                if (moduleStem(node.source.value) !== stem) return
                for (const specifier of node.specifiers) {
                    if (specifier.type === "ImportSpecifier" && valueObjects.has(specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value)) continue
                    (specifier.type === "ImportNamespaceSpecifier" ? namespaces : locals).add(specifier.local.name)
                }
            },
            NewExpression(node) {
                const callee = node.callee
                const subject = callee.type === "Identifier" && locals.has(callee.name)
                    || callee.type === "MemberExpression" && !callee.computed && callee.object.type === "Identifier" && namespaces.has(callee.object.name)
                        && !valueObjects.has(callee.property.name)
                if (subject) context.report({ node, messageId: "construct", data: { name: context.sourceCode.getText(callee) } })
            },
        }
    },
}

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

// -- no-return-only-generic --------------------------------------------------------------------------------------

/** Names a type reference or type query spells, anywhere below a type node. */
const typeNamesIn = (node: Node | null | undefined) => {
    const names = new Set<string>()
    walk(node, (child) => {
        if (child.type === "TSTypeReference" && child.typeName.type === "Identifier") names.add(child.typeName.name)
    })
    return names
}

/** The expressions a function returns (its expression body, or each `return` of its own body). */
const returnedExpressions = (fn: FunctionNode): TSESTree.Expression[] => {
    if (!fn.body) return []
    if (fn.body.type !== "BlockStatement") return [fn.body]
    const found: TSESTree.Expression[] = []
    walk(fn.body, (node) => {
        if (node.type === "ReturnStatement" && node.argument) found.push(node.argument)
    }, { intoFunctions: false })
    return found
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

/** Whether a call is `Object.assign(new X(), ...)`; gives X's name. */
const assignedClassOf = (node: Node | null | undefined) => {
    if (node?.type !== "CallExpression") return null
    const callee = node.callee
    if (callee.type !== "MemberExpression" || callee.computed || callee.object.type !== "Identifier" || callee.object.name !== "Object" || callee.property.name !== "assign") return null
    const target = node.arguments[0]
    return target?.type === "NewExpression" && target.callee.type === "Identifier" ? target.callee.name : null
}

/** The declared name of a function or the property that holds it. */
const functionNameOf = (fn: FunctionNode): unknown => {
    if (fn.id?.name) return fn.id.name
    const parent = fn.parent
    if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") return parent.id.name
    if (parent?.type === "Property" || parent?.type === "MethodDefinition") return nameOrValue(parent.key)
    return "this function"
}

/** `param.typeAnnotation ?? param.left?.typeAnnotation` of a parameter of any kind. */
const parameterAnnotationOf = (param: TSESTree.Parameter) => {
    const own = "typeAnnotation" in param ? param.typeAnnotation : undefined
    return own ?? ("left" in param ? param.left?.typeAnnotation : undefined)
}

/** Names that the parameter types mention. */
const parameterTypeNames = (fn: FunctionNode) => {
    const names = new Set<string>()
    for (const param of fn.params) {
        for (const spelled of typeNamesIn(parameterAnnotationOf(param))) names.add(spelled)
    }
    return names
}

/** Report type parameters chosen only by the caller's expected return type. */
const reportReturnOnlyParameters = (context: Context, fn: FunctionNode, name: unknown) => {
    const declared = fn.typeParameters?.params ?? []
    const returned = fn.returnType?.typeAnnotation
    if (declared.length === 0 || !returned) return false
    const inReturn = typeNamesIn(returned)
    const inParams = parameterTypeNames(fn)
    let generic = false
    for (const param of declared) {
        const spelled = param.name.name
        // A parameter mentioned by another parameter's bound is driven by the caller's arguments.
        const inBounds = declared.some((other) => other !== param && (typeNamesIn(other.constraint).has(spelled) || typeNamesIn(other.default).has(spelled)))
        if (inReturn.has(spelled) && !inParams.has(spelled) && !inBounds) {
            generic = true
            context.report({ node: param, messageId: "returnOnly", data: { name, param: spelled } })
        }
    }
    return generic
}

/** Untyped parameters handed back by a spec helper. */
const looseParameters = (fn: FunctionNode) => {
    const loose = new Map<string, string>()
    for (const param of fn.params) {
        const target = param.type === "AssignmentPattern" ? param.left : param
        const kind = target.type === "Identifier" ? target.typeAnnotation?.typeAnnotation?.type : undefined
        // `kind` is set only for an identifier, so the type test adds no case
        if (target.type === "Identifier" && (kind === "TSUnknownKeyword" || kind === "TSAnyKeyword")) loose.set(target.name, kind === "TSAnyKeyword" ? "any" : "unknown")
    }
    return loose
}

/** What a helper declares and takes, for judging each value it returns. */
interface HelperShape {
    readonly name: unknown
    readonly generic: boolean
    readonly loose: ReadonlyMap<string, string>
    readonly returned: TSESTree.TypeNode | undefined
}

/** Report a helper return that launders an untyped value or a different class. */
const reportHelperReturn = (context: Context, expression: TSESTree.Expression, { name, generic, loose, returned }: HelperShape) => {
    const value = peel(expression)
    const returnedType = returned?.type
    const concrete = returnedType !== undefined && returnedType !== "TSUnknownKeyword" && returnedType !== "TSAnyKeyword"
    if (!generic && value.type === "Identifier" && loose.has(value.name) && (concrete || value !== expression)) {
        context.report({ node: expression, messageId: "launder", data: { name, kind: loose.get(value.name) } })
        return true
    }
    const klass = assignedClassOf(value)
    if (klass !== null && returned?.type === "TSTypeReference" && returned.typeName.type === "Identifier" && returned.typeName.name !== klass) {
        context.report({ node: expression, messageId: "assign", data: { klass, returned: returned.typeName.name } })
    }
    return false
}

/** A helper of a spec or of the fixtures is not a cast with a name. */
export const noReturnOnlyGeneric: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A spec or a test fixture has no return-only generic, no `unknown`/`any` handed back as a concrete type, no `JSON.parse(JSON.stringify(x))` and no `Object.assign(new X(), y)` returned as another type." },
        schema: [],
        messages: {
            returnOnly: "`{{name}}` declares the type parameter `{{param}}` only in its return type, so the caller picks any type and nothing checks it: `<T>(value: unknown): T` is a cast with a name. Build the double with `mock<T>()`, `mockEntityManager()` or a `builder<T>(defaults)` from `@starci/jest-preset`, which fail to compile when the shape changes.",
            launder: "`{{name}}` takes `{{kind}}` and hands it back as another type: a cast with a name. It keeps compiling when the dependency's shape changes and the double stops matching. Use a typed double from `@starci/jest-preset`.",
            json: "`JSON.parse(JSON.stringify(...))` returns `any`, so it launders whatever type the receiver declares. Build the value with its own type, or clone with `structuredClone`.",
            assign: "`Object.assign(new {{klass}}(), ...)` is returned as `{{returned}}`: an object of one class typed as another. Return the class it builds, or build the other type with its own builder.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = context.filename
        if (!/\.(?:e2e-|integration-|contract-)?spec\.[cm]?ts$/.test(baseOf(filename)) && hfs.slotOf(filename) !== "be.tests.fixtures") return {}
        const check = (fn: FunctionNode) => {
            const name = functionNameOf(fn)
            const generic = reportReturnOnlyParameters(context, fn, name)
            const returned = fn.returnType?.typeAnnotation
            if (fn.body === null || fn.body === undefined) return
            const loose = looseParameters(fn)
            for (const expression of returnedExpressions(fn)) {
                if (reportHelperReturn(context, expression, { name, generic, loose, returned })) return
            }
        }
        return {
            FunctionDeclaration: check,
            FunctionExpression: check,
            ArrowFunctionExpression: check,
            TSDeclareFunction: check,
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.object.type !== "Identifier" || callee.object.name !== "JSON" || callee.property.name !== "parse") return
                const argument = node.arguments[0]
                if (argument?.type === "CallExpression" && argument.callee.type === "MemberExpression" && argument.callee.object.type === "Identifier" && argument.callee.object.name === "JSON" && "name" in argument.callee.property && argument.callee.property.name === "stringify") {
                    context.report({ node, messageId: "json" })
                }
            },
        }
    },
}

// -- spec-infra-double-from-kit --------------------------------------------------------------------------------

/** `EntityManager` -> `ENTITY_MANAGER`, `redis-cache` -> `REDIS_CACHE`. */
const screamingSnake = (name: unknown) => String(name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toUpperCase().replace(/[^A-Z0-9]+/g, "_")

/** The name a provider token spells: an identifier, the last member of `Tokens.CLOCK`, a string, a called token factory's name. */
const tokenName = (node: Node | null | undefined): string | null => {
    if (!node) return null
    if (node.type === "Identifier") return node.name
    if (node.type === "Literal" && typeof node.value === "string") return node.value
    if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return node.property.name
    if (node.type === "CallExpression") return tokenName(node.callee)
    return null
}

/** The compiled table of a manifest's `specDoubles`, cached per manifest object. */
/** The double a token calls for: its kit name and the forms a provided value may take. */
interface KitDouble {
    readonly double: string
    /** The package the double comes from, when it is not the kit of the table: a package that brings the port brings its double. */
    readonly kit?: string
    readonly forms: readonly string[]
}

/** A table entry, compiled: the token pattern and, when the entry names one, the pattern over the declaring file. */
interface CompiledDouble extends KitDouble {
    readonly token: string
    readonly pattern: RegExp
    readonly from: RegExp | undefined
}

/** The compiled `specDoubles` of a manifest. */
interface DoubleTable {
    readonly kit: string
    readonly entries: readonly CompiledDouble[]
    readonly fallback: KitDouble | undefined
}

/** Whether a manifest value is a double entry (`{ double, forms }`). */
const isKitDouble = (value: unknown): value is KitDouble =>
    typeof value === "object" && value !== null && "double" in value && typeof value.double === "string"
    && (!("kit" in value) || typeof value.kit === "string")
    && "forms" in value && Array.isArray(value.forms) && value.forms.every((form) => typeof form === "string")

/** A manifest key the shared `specDoubles` type does not name (`fallback`, an entry's `from`), read as data. */
const keyOf = (value: object, key: string): unknown => (key in value ? Reflect.get(value, key) : undefined)

/** The compiled table of a manifest's `specDoubles`, cached per manifest object. */
const COMPILED = new WeakMap<object, DoubleTable>()
const tableOf = (specDoubles: HfsRuleParams["specDoubles"]) => {
    let compiled = COMPILED.get(specDoubles)
    if (!compiled) {
        const fallback = keyOf(specDoubles, "fallback")
        compiled = {
            kit: specDoubles.kit,
            entries: specDoubles.doubles.map((entry) => {
                const from = keyOf(entry, "from")
                const kit = keyOf(entry, "kit")
                return { ...entry, ...(typeof kit === "string" ? { kit } : {}), pattern: new RegExp(entry.token), from: from === undefined ? undefined : new RegExp(String(from)) }
            }),
            fallback: isKitDouble(fallback) ? fallback : undefined,
        }
        COMPILED.set(specDoubles, compiled)
    }
    return compiled
}

/** The file and exported name a token identifier is declared in, after following every import and re-export, or null when it cannot be resolved. */
const declarationOf = (context: Context, token: TSESTree.Identifier) => {
    const { checker, toTs } = typed(context)
    const symbol = checker.getSymbolAtLocation(toTs(token))
    const target = resolvedSymbol(checker, symbol)
    const declaration = declarationsOf(target)[0]
    // a declaration comes from a resolved symbol, so `target === undefined` adds no case
    return declaration === undefined || target === undefined ? null : { file: normalizePath(sourceFileOf(declaration).fileName), name: target.getName() }
}

/**
 * Whether a table entry applies to a provider token. The spelling picks the entry; when the entry names where its port is declared
 * (`from`, a pattern over the declaring file), the declaration decides, never the import written in the spec: a token declared in
 * another module that merely ends alike (`CORRELATION_IDS` of logging against `IDS` of ids) is a different port, a token the
 * owner declares stays that port however it is re-exported or renamed (`IDS as SYSTEM_SOURCE`, a fixture re-export). A token
 * that cannot be resolved, or is declared in the spec itself, is judged by its spelling alone.
 */
const entryApplies = (context: Context, entry: CompiledDouble, spelled: string, token: Node | undefined) => {
    if (entry.from === undefined || token?.type !== "Identifier") return entry.pattern.test(spelled)
    const declared = declarationOf(context, token)
    if (declared === null || declared.file === normalizePath(context.filename)) return entry.pattern.test(spelled)
    if (!entry.from.test(declared.file)) return !declared.file.includes("/src/modules/") && entry.pattern.test(spelled)
    return entry.pattern.test(spelled) || entry.pattern.test(screamingSnake(declared.name))
}

/** A const identifier's initializer, or null when its value cannot be followed. */
const constantInitializer = (context: Context, value: TSESTree.Identifier) => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(value); scope; scope = scope.upper) {
        const variable = scope.set.get(value.name)
        if (!variable) continue
        const definition = variable.defs[0]
        if (definition?.type === "Variable" && definition.node.id.type === "Identifier" && definition.node.init && definition.parent.kind === "const") return definition.node.init
        return null
    }
    return null
}

/** An imported token retains its declared identity through const aliases and assertion wrappers. */
const originsOfToken = (context: Context, token: Node) => {
    let value = peel(token)
    const seen = new Set<Node>()
    while (value?.type === "Identifier" && !seen.has(value)) {
        seen.add(value)
        const initial = peel(constantInitializer(context, value))
        if (!initial || !["Identifier", "MemberExpression"].includes(initial.type)) break
        value = initial
    }
    return typeOrigins(context, value)
}

/**
 * Whether a token is a class of the repository outside its platform: a collaborator the subject calls, whatever its name spells
 * (a `...HoldService` is no lock). The table names ports by their token; a class from a package (`EntityManager`) stays with it.
 */
const isOwnCollaborator = (context: Context, hfs: HfsView, token: Node) => {
    if (token.type !== "Identifier") return false
    const { checker, toTs } = typed(context)
    const target = resolvedSymbol(checker, checker.getSymbolAtLocation(toTs(token)))
    const declaration = declarationsOf(target).find(ts.isClassDeclaration)
    if (declaration === undefined) return false
    const file = normalizePath(sourceFileOf(declaration).fileName)
    return file.includes("/src/modules/") && hfs.tierOf(file) !== "platform"
}

/** Inbox is the platform port; a service or producer whose name contains Inbox remains an ordinary collaborator. */
const providerDoubleEntry = (context: Context, hfs: HfsView, table: DoubleTable, token: Node, normalised: string) => {
    const named = (name: unknown, from?: Node): KitDouble | undefined => table.entries.find((entry) => entryApplies(context, entry, screamingSnake(name), from)) ?? table.fallback
    if (isOwnCollaborator(context, hfs, token)) return table.fallback
    const lexical = named(normalised, token)
    const inbox = named("INBOX")
    const origins = originsOfToken(context, token)
    const platform = origins.filter((origin) => origin.module === null && hfs.tierOf(origin.file) === "platform")
    if (platform.some((origin) => origin.name === "INBOX" && ownerNameOf(hfs, origin.file) === "inbox")) return inbox
    if (lexical !== inbox || origins.length === 0) return lexical
    return platform.map((origin) => named(origin.name)).find((entry) => entry !== inbox) ?? table.fallback
}

/** A value's form, with the double it names when it names one (`node` is that name as written). */
type DoubleForm =
    | { readonly form: string; readonly name: string; readonly node: TSESTree.Identifier }
    | { readonly form: string; readonly name?: undefined; readonly node?: undefined }

/** A value's form and the double it names: `{ form, name }`, or null when it is not a form the table knows. */
const formOf = (context: Context, node: Node, depth = 0): DoubleForm | null => {
    const value = peel(node)
    switch (value.type) {
        case "CallExpression":
            if (value.callee.type === "Identifier") return { form: "call", name: value.callee.name, node: value.callee }
            if (value.callee.type === "CallExpression" && value.callee.callee.type === "Identifier") return { form: "curried", name: value.callee.callee.name, node: value.callee.callee }
            return null
        case "NewExpression":
            return value.callee.type === "Identifier" ? { form: "new", name: value.callee.name, node: value.callee } : null
        case "MemberExpression": {
            // a member of a kit `mock<T>()` object is that mock's double (`mock<{ open: F }>().open`)
            if (value.computed || depth >= 3) return null
            const owner = formOf(context, value.object, depth + 1)
            return owner?.form === "call" && owner.name === "mock" ? owner : null
        }
        case "ObjectExpression":
            return { form: "object" }
        case "ArrayExpression":
            return { form: "array" }
        case "Literal":
            return { form: "primitive" }
        case "TemplateLiteral":
            return value.expressions.length === 0 ? { form: "primitive" } : null
        case "Identifier": {
            if (depth >= 3) return null
            const initializer = constantInitializer(context, value)
            return initializer === null ? null : formOf(context, initializer, depth + 1)
        }
        default:
            return null
    }
}

/** The kit type each double produces, by declared name: what a parameter or a property typed so is a double of. */
const KIT_TYPES: Readonly<Record<string, string>> = Object.freeze({ MockEntityManager: "mockEntityManager", FakeCache: "fakeCache", FakeLock: "fakeLock", RecordingEventBus: "recordingEventBus", RecordingQueueOutbox: "recordingQueueOutbox", FakeClock: "FakeClock", FakeIds: "fakeIds", FakeTransaction: "fakeTransaction" })

/** The kit double a value's TYPE says it is (a helper parameter typed `MockEntityManager`, `tx.em` of a `fakeTransaction`), or null. */
const kitDoubleOfType = (context: Context, node: Node, kit: string) => {
    const found = typeOrigins(context, node).find((origin) => Object.hasOwn(KIT_TYPES, origin.name) && origin.module === kit)
    return found ? KIT_TYPES[found.name] : null
}

/** How an actual double value is written in a diagnostic. */
const describeDoubleValue = (found: DoubleForm) => {
    if (found.name === undefined) return `a ${found.form} value`
    const prefix = found.form === "new" ? "new " : ""
    return `\`${prefix}${found.name}(...)\``
}

/** Judge a provider that is traced by its declared type instead of its initializer. */
const checkTypedDouble = (context: Context, node: TSESTree.Property, table: DoubleTable, entry: KitDouble, data: { readonly token: string; readonly want: string; readonly kit: string }) => {
    const typedAs = kitDoubleOfType(context, node.value, table.kit)
    if (typedAs === null) return context.report({ node: node.value, messageId: "unknown", data })
    if (typedAs !== entry.double) return context.report({ node: node.value, messageId: "wrong", data: { ...data, got: `a \`${typedAs}\` double` } })
    return undefined
}

/** The double a token's provider value must come from. */
export const specInfraDoubleFromKit: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "In a logic-role unit spec a provider `{ provide: TOKEN, useValue: X }` takes X from the `@starci/jest-preset` double the token calls for (`ruleParams.be.specDoubles`)." },
        schema: [],
        messages: {
            wrong: "[BE_SPEC_FORM_ALL_ROLES] `{{token}}` is provided with {{got}}, but a token of this kind takes {{want}} from `{{kit}}`. The kit double is behavioural (or, for `mock`, typed against the port), a hand-built value drifts from the thing it stands for.",
            notKit: "[BE_SPEC_FORM_ALL_ROLES] `{{name}}` is not imported from `{{kit}}`. A double for `{{token}}` is {{want}} of the kit, never a local helper or a lookalike of the same name.",
            unknown: "[BE_SPEC_FORM_ALL_ROLES] The value provided for `{{token}}` cannot be traced to a kit double. Bind it to a `const` initialised with {{want}} from `{{kit}}` (or write the call in place).",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        if (!isFormSpecFile(hfs, context.filename)) return {}
        const table = tableOf(hfs.ruleParams.specDoubles)
        const describe = (entry: KitDouble) => {
            const forms = entry.forms.map((form) => {
                const phrases: Readonly<Record<string, string>> = { call: `\`${entry.double}(...)\``, new: `\`new ${entry.double}(...)\``, curried: `\`${entry.double}(...)(...)\``, object: "a plain object literal of real values", primitive: "a real value", array: "an array" }
                return phrases[form]
            })
            return forms.join(" or ")
        }
        return {
            Property(node) {
                if (node.parent.type !== "ObjectExpression" || nameOrValue(node.key) !== "useValue") return
                if (isRealSubjectValue(context, node.value)) return
                const provide = node.parent.properties.find((property): property is TSESTree.ObjectExpressionProperty => property.type === "Property" && nameOrValue(property.key) === "provide")
                const spelled = tokenName(provide?.value)
                // a spelled token comes from a found `provide`, so `provide === undefined` adds no case
                if (spelled === null || provide === undefined) return
                const normalised = screamingSnake(spelled)
                const entry = providerDoubleEntry(context, hfs, table, provide.value, normalised)
                // a manifest without a `fallback` double has no entry for this token: reading its forms failed here before
                if (entry === undefined) throw new TypeError(`ruleParams.be.specDoubles has no double for ${spelled} and no fallback`)
                const found = formOf(context, node.value)
                const want = describe(entry)
                const kit = entry.kit ?? table.kit
                const data = { token: spelled, want, kit }
                if (found === null) {
                    // not a call, a literal or a traceable const: the declared type of the value decides (a helper parameter, `tx.em`)
                    return checkTypedDouble(context, node, table, entry, data)
                }
                if (!entry.forms.includes(found.form)) {
                    const got = describeDoubleValue(found)
                    return context.report({ node: node.value, messageId: "wrong", data: { ...data, got } })
                }
                if (found.name === undefined) return undefined
                const imported = importOf(context, found.node)
                if (found.name !== entry.double) return context.report({ node: node.value, messageId: "wrong", data: { ...data, got: describeDoubleValue(found) } })
                if (!imported || !(imported.source === kit || imported.source.startsWith(`${kit}/`)) || imported.imported !== entry.double) return context.report({ node: node.value, messageId: "notKit", data: { ...data, name: found.name } })
                return undefined
            },
        }
    },
}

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
    "spec-builds-with-testing-module": specBuildsWithTestingModule,
    "spec-no-new-subject": specNoNewSubject,
    "spec-module-definition-only-providers": specModuleDefinitionOnlyProviders,
    "spec-no-module-mock": specNoModuleMock,
    "no-return-only-generic": noReturnOnlyGeneric,
    "spec-infra-double-from-kit": specInfraDoubleFromKit,
    "spec-exact-values": specExactValues,
    "spec-behavior-assertion": specBehaviorAssertion,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/spec-builds-with-testing-module": "error",
    "starci-be/spec-no-new-subject": "error",
    "starci-be/spec-module-definition-only-providers": "error",
    "starci-be/spec-no-module-mock": "error",
    "starci-be/no-return-only-generic": "error",
    "starci-be/spec-infra-double-from-kit": "error",
    "starci-be/spec-exact-values": "error",
    "starci-be/spec-behavior-assertion": "error",
}
