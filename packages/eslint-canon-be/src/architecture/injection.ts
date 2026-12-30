/**
 * The rules that hold dependency injection (catalog `be-raw-inject` `BE_RAW_INJECT`, BE-CONVENTION 1.3).
 *
 * Every injected infrastructure dependency arrives through a zero-argument `Inject<Thing>()` decorator exported from
 * its owner's `<name>.decorators.ts`, built with `injector<T>(token)` over a `unique symbol` token:
 *
 *   - `injector-shape`: every `Inject<Thing>` of a `*.decorators.ts` is documented with JSDoc naming its `T`. HFS
 *     (`injector-form`) judges the rest of the shape, its token and the `provide:` tokens.
 *   - `injector-type-match`: the `T` of the injector on a constructor parameter is the parameter's annotated type.
 *   - `no-string-token`: a token is a class or a `unique symbol`, never a string.
 *
 * Callees are identified by where the called function is DECLARED (the checker's resolved signature), so a renamed
 * import, a namespace import and an alias all resolve to the same function. A lookalike (`InjectFoo` declared in the
 * repository) is a custom injector and is judged by its shape, not by its name. Nothing here reads a variable name:
 * `Inject*` names are the convention's fixed vocabulary, not a receiver guess.
 */
import { posix } from "node:path"
import ts from "typescript"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { nameOrValue, paramParts, staticText } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { normalizePath } from "../lib/path.ts"
import { isPackageExport, isTsNode, packageOfExport, typed, typeOrigins, type TypeOrigin } from "../lib/types.ts"
import { type Context, type Node, type Recommended, type RuleModule, type Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, signatureDeclarationOf, sourceFileOf } from "../lib/foreign.ts"

/** The raw decorators of Nest and TypeORM whose call is the injector's job. */
const RAW_NAMES = new Set(["Inject", "InjectEntityManager", "InjectDataSource", "InjectQueue", "InjectRepository"])

/** Where a called function is declared: its name, file and package; `ambient` is true for a name nothing declares. */
interface Callee {
    readonly name: string | null
    readonly module: string | null
    readonly file: string | null
    readonly ambient: boolean
}

/** A function-like value an export binds. */
type FunctionLike = TSESTree.FunctionDeclaration | TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression

/** One exported function-like binding: its name, the function and the identifier that names it. */
interface ExportedFunction {
    readonly name: string
    readonly fn: FunctionLike
    readonly id: TSESTree.Identifier
}

/** A `ruleParams.be.paramNames` entry, by an exact type name or by a type-name suffix. */
type ParamEntry =
    | { readonly type: string; readonly names: readonly string[]; readonly nameSuffix?: string }
    | { readonly type?: undefined; readonly typeSuffix: string; readonly names: readonly string[]; readonly nameSuffix?: string }

/** The package a declaration file belongs to (the innermost `node_modules/<pkg>`), else null; the compiler's own lib files are not packages. */
const packageOfFile = (file: string): string | null => {
    if (/\/node_modules\/typescript\/lib\//.test(file)) return null
    const match = /^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)
    return match ? (match[1] ?? null) : null
}

/** The name a declaration is known by: its own name, or the variable an arrow/function expression is assigned to. */
const declarationName = (declaration: ts.Node): string | null => {
    const name: unknown = "name" in declaration ? declaration.name : undefined
    if (name && isTsNode(name) && ts.isIdentifier(name)) return name.text
    const parent = declaration.parent
    if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text
    return null
}

/** The variable a name resolves to from a node's scope. */
const variableOf = (context: Context, node: Node, name: string): TSESLint.Scope.Variable | null => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(name)
        if (variable) return variable
    }
    return null
}

/** The first import-binding definition of a variable. */
const importDefinitionOf = (variable: TSESLint.Scope.Variable | null): TSESLint.Scope.Definitions.ImportBindingDefinition | undefined => {
    for (const entry of variable?.defs ?? []) if (entry.type === "ImportBinding") return entry
    return undefined
}

/** The import a callee identifier or namespace member comes from, read from syntax when the checker cannot resolve it. */
const importedCallee = (context: Context, callee: Node): Callee => {
    const identifier = callee.type === "MemberExpression" && callee.object.type === "Identifier" ? callee.object : callee
    if (identifier.type !== "Identifier") return { name: null, module: null, file: null, ambient: false }
    const variable = variableOf(context, identifier, identifier.name)
    const def = importDefinitionOf(variable)
    if (!def) {
        const local = (variable?.defs.length ?? 0) > 0
        const name = callee.type === "MemberExpression" ? staticPropertyName(callee) : identifier.name
        return { name, module: null, file: null, ambient: !local }
    }
    // an `import x = require()` binding has no `source`: the read fails as it always has
    if (def.parent?.type !== "ImportDeclaration") throw new TypeError("Cannot read properties of undefined (reading 'value')")
    const source = String(def.parent.source.value)
    const specifier = def.node
    const name = specifier.type === "ImportSpecifier"
        ? (specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value)
        : callee.type === "MemberExpression" ? staticPropertyName(callee) : "default"
    return { name, module: source.startsWith(".") ? null : source, file: null, ambient: false }
}

/** The property a member expression names (`common.Inject` -> `Inject`), else null. */
const staticPropertyName = (member: TSESTree.MemberExpression): string | null => {
    if (member.computed) return staticText(member.property)
    return member.property.type === "Identifier" ? member.property.name : null
}

/**
 * Where the function a call invokes (or a decorator names) is declared.
 *
 * @param context - The ESLint rule context.
 * @param node - A CallExpression, or an Identifier used as a bare decorator.
 * @returns The declaration's name, file and package; `ambient` is true for a name nothing declares.
 */
const calleeOf = (context: Context, node: TSESTree.CallExpression | TSESTree.Identifier): Callee => {
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    let declaration: ts.Node | undefined
    if (tsNode && ts.isCallExpression(tsNode)) declaration = signatureDeclarationOf(checker.getResolvedSignature(tsNode))
    else if (tsNode) {
        let symbol = checker.getSymbolAtLocation(tsNode)
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
        declaration = declarationsOf(symbol)[0]
    }
    if (declaration) {
        const file = normalizePath(sourceFileOf(declaration).fileName)
        return { name: declarationName(declaration), file, module: packageOfFile(file), ambient: false }
    }
    return importedCallee(context, node.type === "CallExpression" ? node.callee : node)
}

/** The convention's injector vocabulary: `Inject` or `Inject<Thing>`; `Injectable` and other lower-case continuations are not injectors. */
const INJECT_NAME = /^Inject(?:[A-Z][A-Za-z0-9]*)?$/

/** True for a raw injection call: one of the five reserved names, or any `Inject*` function a package declares. */
const isRawInject = (callee: Callee): boolean => {
    if (callee.name === null) return false
    if (callee.module !== null) return INJECT_NAME.test(callee.name)
    return callee.ambient && RAW_NAMES.has(callee.name)
}

/** True for a file whose NAME role is an injector home. */
const isDecoratorsFile = (filename: string): boolean => posix.basename(normalizePath(filename)).endsWith(".decorators.ts")

/** True for a file of the `platform/composition` owner, the home of `injector` and `TypedParameterDecorator`. */
const inComposition = (hfs: HfsView, file: string | null): boolean => {
    if (!file || file.includes("/node_modules/") || hfs.tierOf(file) !== "platform") return false
    const owner = hfs.ownerOf(file)
    return owner !== null && posix.basename(owner) === "composition"
}

/** The injected type `T` of a call typed `TypedParameterDecorator<T>`, else null. */
const injectedTypeOf = (context: Context, call: TSESTree.CallExpression): ts.Type | null => {
    const { checker, toTs } = typed(context)
    const tsCall = toTs(call)
    if (!tsCall) return null
    const type = checker.getTypeAtLocation(tsCall)
    const [injected] = type.aliasTypeArguments ?? []
    if (type.aliasSymbol?.name === "TypedParameterDecorator" && type.aliasTypeArguments?.length === 1 && injected) return injected
    return null
}

/** The parameters of every constructor a class declares. */
const constructorParams = (node: TSESTree.MethodDefinition): TSESTree.Parameter[] => (node.kind === "constructor" && node.value?.params) || []

// -- injector-shape --------------------------------------------------------------------------------

/** The nearest JSDoc block before a statement, else null. */
const jsdocBefore = (context: Context, statement: Node): string | null => {
    const comments = context.sourceCode.getCommentsBefore(statement)
    const last = comments[comments.length - 1]
    return last && last.type === "Block" && last.value.startsWith("*") && last.value.replace(/[*\s]/g, "") !== "" ? last.value : null
}

/** The single expression a function returns (arrow expression body, or a block that is one `return`), else null. */
const returnedExpression = (fn: FunctionLike): TSESTree.Expression | null => {
    if (fn.body.type !== "BlockStatement") return fn.body
    const [only] = fn.body.body
    return fn.body.body.length === 1 && only?.type === "ReturnStatement" ? only.argument : null
}

/** The type arguments of a node. */
const typeArgsOf = (node: TSESTree.TSTypeReference | TSESTree.CallExpression): TSESTree.TypeNode[] => node.typeArguments?.params ?? []

/** The exported function-like bindings of a statement: `[{ name, fn, id }]`. */
const exportedFunctions = (statement: TSESTree.ExportNamedDeclaration): ExportedFunction[] => {
    const declaration = statement.declaration
    if (!declaration) return []
    if (declaration.type === "FunctionDeclaration" && declaration.id) return [{ name: declaration.id.name, fn: declaration, id: declaration.id }]
    if (declaration.type !== "VariableDeclaration") return []
    return declaration.declarations.flatMap((entry) => entry.id.type === "Identifier" && (entry.init?.type === "ArrowFunctionExpression" || entry.init?.type === "FunctionExpression")
        ? [{ name: entry.id.name, fn: entry.init, id: entry.id }]
        : [])
}

/** True when an initializer is a call whose callee is named `injector` (whatever it resolves to is checked later). */
const callsInjector = (fn: FunctionLike): boolean => {
    const expression = returnedExpression(fn)
    return expression?.type === "CallExpression" && expression.callee.type === "Identifier" && expression.callee.name === "injector"
}

/** True for an `Inject<Thing>`-looking export (the convention's fixed vocabulary), excluding the builder itself. */
const looksLikeInjector = (entry: ExportedFunction): boolean => {
    const annotation = entry.fn.returnType?.typeAnnotation
    return entry.name !== "injector" && (/^[Ii]nject/.test(entry.name) || (annotation?.type === "TSTypeReference" && annotation.typeName.type === "Identifier" && annotation.typeName.name === "TypedParameterDecorator") || callsInjector(entry.fn))
}

/** True for a string type (a string literal, `string`, or a union of them). */
const isStringType = (type: ts.Type): boolean => (type.isUnion() ? type.types.every(isStringType) : (type.flags & ts.TypeFlags.StringLike) !== 0)

/** The value of a `provide:` property. */
const provideValue = (node: Node): TSESTree.Property["value"] | null => {
    if (node.type !== "Property" || node.parent?.type !== "ObjectExpression" || (node.computed && node.key.type !== "Literal")) return null
    const name = nameOrValue(node.key)
    return name === "provide" ? node.value : null
}

/** An injector's JSDoc names the type it injects; HFS (`injector-form`) judges its shape. */
export const injectorShape: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An injector carries a JSDoc comment that names the injected type." },
        schema: [],
        messages: {
            jsdoc: "`{{name}}` needs a JSDoc comment that names the injected type (`Injects the Clock port. Parameter type: Clock.`).",
        },
    },
    create(context) {
        if (!isDecoratorsFile(context.filename)) return {}
        const hfs = hfsOf(context)
        return {
            ExportNamedDeclaration(statement) {
                for (const entry of exportedFunctions(statement)) {
                    if (looksLikeInjector(entry)) checkInjectorDoc(context, hfs, statement, entry)
                }
            },
        }
    },
}

/** Reports an injector typed by `platform/composition` whose JSDoc does not name its `T`. */
const checkInjectorDoc = (context: Context, hfs: HfsView, statement: TSESTree.ExportNamedDeclaration, { name, fn, id }: ExportedFunction): void => {
    const annotation = fn.returnType?.typeAnnotation
    const wellTyped = annotation?.type === "TSTypeReference" && annotation.typeName.type === "Identifier" && annotation.typeName.name === "TypedParameterDecorator" && typeArgsOf(annotation).length === 1
    if (!wellTyped || !typeOrigins(context, annotation).some((origin) => origin.name === "TypedParameterDecorator" && inComposition(hfs, origin.file))) return
    const injectedText = context.sourceCode.getText(typeArgsOf(annotation)[0])
    const doc = jsdocBefore(context, statement)
    const mention = injectedText.match(/[A-Za-z_$][\w$]*/)?.[0] ?? injectedText
    if (doc === null || !new RegExp(`\\b${mention.replace(/\$/g, "\\$")}\\b`).test(doc)) context.report({ node: id, messageId: "jsdoc", data: { name } })
}

// -- injector-type-match ---------------------------------------------------------------------------

/** `T` of the injector equals the parameter annotation. */
export const injectorTypeMatch: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The `T` of an injector's `TypedParameterDecorator<T>` is the type the parameter is annotated with." },
        schema: [],
        messages: {
            mismatch: "`@{{injector}}()` injects `{{injected}}` but the parameter is declared `{{declared}}`. Annotate the parameter with `{{injected}}`, or use the injector of `{{declared}}`.",
            unresolved: "`@{{injector}}()` injects a type the checker cannot resolve, so it cannot be compared with `{{declared}}`. Fix the injector's `TypedParameterDecorator<T>` so `T` is a concrete type.",
            unannotated: "A parameter decorated `@{{injector}}()` has no type annotation. Annotate it with `{{injected}}`.",
        },
    },
    create(context) {
        return {
            MethodDefinition(node) {
                for (const param of constructorParams(node)) {
                    const { target, decorators } = paramParts(param)
                    for (const decorator of decorators) {
                        if (decorator.expression.type !== "CallExpression") continue
                        const injected = injectedTypeOf(context, decorator.expression)
                        if (!injected) continue
                        check(context, decorator, decorator.expression, target, injected)
                    }
                }
            },
        }
    },
}

/** Compares one injector's `T` with the annotation of the parameter it decorates. */
const check = (context: Context, decorator: TSESTree.Decorator, call: TSESTree.CallExpression, target: TSESTree.BindingName | TSESTree.RestElement, injected: ts.Type): void => {
    const { checker, toTs } = typed(context)
    const callee = call.callee
    const injector = callee.type === "Identifier" ? callee.name : ((callee.type === "MemberExpression" ? staticPropertyName(callee) : null) ?? "Inject")
    const annotation = target.typeAnnotation?.typeAnnotation
    const injectedName = checker.typeToString(injected)
    if (!annotation) {
        context.report({ node: target, messageId: "unannotated", data: { injector, injected: injectedName } })
        return
    }
    const tsAnnotation = toTs(annotation)
    // every type annotation maps to a TypeScript type node; the guard only tells the compiler so
    if (!tsAnnotation || !ts.isTypeNode(tsAnnotation)) return
    // The parameter is the injected type exactly, or that type made optional (`@Optional() x?: T` adds undefined): an injector of `T | null`
    // matches a parameter of `T | null`, and a parameter of `T` alone still refuses a `T | null` injector, whose null it would not handle.
    const annotated = checker.getTypeFromTypeNode(tsAnnotation)
    const declared = checker.getNonNullableType(annotated)
    const declaredName = checker.typeToString(annotated)
    if (injected.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
        context.report({ node: decorator, messageId: "unresolved", data: { injector, declared: declaredName } })
        return
    }
    const same = (type: ts.Type): boolean => injected === type || (checker.isTypeAssignableTo(injected, type) && checker.isTypeAssignableTo(type, injected))
    if (same(annotated) || same(declared)) return
    context.report({ node: annotation, messageId: "mismatch", data: { injector, injected: injectedName, declared: declaredName } })
}

// -- infra-needs-injector --------------------------------------------------------------------------

/** True when the class of a constructor can be built by the Nest container: a Nest class decorator, or any decorated constructor parameter. */
const isContainerBuilt = (context: Context, constructor: TSESTree.MethodDefinition): boolean => {
    const declaration = constructor.parent?.parent
    if (declaration?.type !== "ClassDeclaration" && declaration?.type !== "ClassExpression") return false
    if ((declaration.decorators ?? []).some((decorator) => packageOfExport(context, decorator.expression)?.startsWith("@nestjs/"))) return true
    return constructorParams(constructor).some((param) => paramParts(param).decorators.length > 0)
}

/**
 * The origin that makes an annotated type infrastructure: declared by a package, or by a `platform/*` or `integrations/*` owner other
 * than `own`; null for a domain type, a type of the same owner or a language global.
 */
const infraOriginOf = (context: Context, hfs: HfsView, own: string | null, annotation: Node): TypeOrigin | null => {
    const origins = typeOrigins(context, annotation)
    // A language global (`ReadonlyArray`, `Array`) is declared in the TypeScript lib and may be augmented by a package
    // (`@types/node`): the augmentation does not make it infrastructure.
    const isLanguageGlobal = (origin: TypeOrigin): boolean => origins.some((other) => other.name === origin.name && /\/node_modules\/typescript\/lib\//.test(other.file))
    return origins.find((origin) => {
        if (isLanguageGlobal(origin)) return false
        if (origin.module !== null) return true
        if (own !== null && hfs.ownerOf(origin.file) === own) return false
        const tier = hfs.tierOf(origin.file)
        return tier === "platform" || tier === "integrations"
    }) ?? null
}

// -- injected-param-name --------------------------------------------------------------------------

/** The `ruleParams.be.paramNames` entry for an origin's declared name, or null. */
const paramEntryOf = (entries: readonly ParamEntry[], name: string): ParamEntry | null => entries.find((entry) => (entry.type !== undefined ? entry.type === name : name.length > entry.typeSuffix.length && name.endsWith(entry.typeSuffix))) ?? null

/** An injected port of the table of `paramNames` is named the way every class names it. */
export const injectedParamName: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A constructor parameter that injects a port named in `ruleParams.be.paramNames` (`Clock`, `Logger`, `Cache`, `CommandBus`, `QueryBus`, `EntityManager`, `<Owner>Options`) carries the name that table gives it." },
        schema: [],
        messages: {
            name: "`{{param}}` injects `{{type}}`, and every class names that port {{expected}}. Rename the parameter so a reader finds the same dependency under the same name in every class.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const entries: readonly ParamEntry[] = hfs.ruleParams.paramNames
        const own = hfs.ownerOf(context.filename)
        return {
            MethodDefinition(node) {
                if (!isContainerBuilt(context, node)) return
                for (const param of constructorParams(node)) {
                    const { target, decorators } = paramParts(param)
                    if (target.type !== "Identifier") continue
                    const annotation = target.typeAnnotation?.typeAnnotation
                    if (!annotation) continue
                    const injected = decorators.some((decorator) => decorator.expression.type === "CallExpression" && (INJECT_NAME.test(calleeOf(context, decorator.expression).name ?? "") || injectedTypeOf(context, decorator.expression) !== null))
                    if (!injected) continue
                    const infra = infraOriginOf(context, hfs, own, annotation)
                    if (!infra) continue
                    const entry = paramEntryOf(entries, infra.name)
                    if (!entry || entry.names.includes(target.name)) continue
                    if (entry.nameSuffix !== undefined && target.name.length > entry.nameSuffix.length && target.name.endsWith(entry.nameSuffix)) continue
                    const expected = [...entry.names.map((name) => `\`${name}\``), ...(entry.nameSuffix !== undefined ? [`\`<name>${entry.nameSuffix}\``] : [])].join(" or ")
                    context.report({ node: target, messageId: "name", data: { param: target.name, type: infra.name, expected } })
                }
            },
        }
    },
}

// -- no-string-token -------------------------------------------------------------------------------

const TOKEN_GETTERS = new Set(["getEntityManagerToken", "getDataSourceToken", "entityManagerToken"])

/** A token is a class or a `unique symbol`, never a string. */
export const noStringToken: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An injection token is never a string or template literal." },
        schema: [],
        messages: {
            string: "A string is used as an injection token. Tokens are a class or `export const THING: unique symbol = Symbol(\"<owner>.<thing>\")` in the owner's `<owner>.decorators.ts`; strings collide silently.",
        },
    },
    create(context) {
        const isString = (node: Node): boolean => {
            if (isPackageExport(context, node, "@nestjs/core")) return false
            if (node.type === "CallExpression" && TOKEN_GETTERS.has(calleeOf(context, node).name ?? "")) return false
            if (staticText(node) !== null) return true
            if (node.type === "TemplateLiteral") return true
            const { checker, toTs } = typed(context)
            const tsNode = toTs(node)
            return tsNode ? isStringType(checker.getTypeAtLocation(tsNode)) : false
        }
        return {
            Property(node) {
                const value = provideValue(node)
                if (value && isString(value)) context.report({ node: value, messageId: "string" })
            },
            CallExpression(node) {
                const [first] = node.arguments
                if (!first) return
                const callee = calleeOf(context, node)
                if (isRawInject(callee) || callee.name === "injector") {
                    if (isString(first)) context.report({ node: first, messageId: "string" })
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "injector-shape": injectorShape,
    "injector-type-match": injectorTypeMatch,
    "injected-param-name": injectedParamName,
    "no-string-token": noStringToken,
} satisfies Rules

/** All start at error: there is one way to inject and no baseline. */
export const recommended: Recommended = {
    "starci-be/injector-shape": "error",
    "starci-be/injector-type-match": "error",
    "starci-be/injected-param-name": "error",
    "starci-be/no-string-token": "error",
}
