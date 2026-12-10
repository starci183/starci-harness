/**
 * The rules that hold one database = one named injector (R84), and the slots that may hold an `EntityManager` (R88).
 *
 * - `one-connection-per-database` (R84 `BE_CONNECTION_DUPLICATE`) closes the ways a second door to a database appears:
 *   `InjectEntityManager(`, `InjectDataSource(` and `getEntityManagerToken(` are called only in the platform database
 *   capability's `database.decorators.ts`, in the cli app and in the test database fixture; any exported injector of an
 *   `EntityManager` (its declared type is `TypedParameterDecorator<EntityManager>`, whatever it is called) is
 *   `InjectEntityManagerOf` (it takes the database name) and lives in `database.decorators.ts`; `TypeOrmModule.forRoot*` and
 *   `new DataSource(` live in the platform database capability and the cli app; and `database.config.ts` reads only
 *   keys of a declared database's `envPrefix` (`<NAME>_DB_URL` and its three siblings).
 * - `em-injection-slots` (R88 `BE_TRANSPORT_SHAPE`) lets a class receive the `EntityManager` only in an application
 *   handler, a domain service and the platform capabilities that own a `persistence/` - never in transport,
 *   integrations or an app.
 *
 * Every question about a receiver is a question about its TypeScript type, every question about a path is a question
 * to the HFS slot view.
 */
import ts from "typescript"
import { hfsOf, inTestWorld } from "./lib/hfs.ts"
import {
    baseNameOf,
    connectionsOf,
    ENTITY_MANAGER_INJECTOR,
    inDatabaseCapability,
    inCli,
    infraTypeOf,
    injectionSites,
    isDatabaseFile,
    mayHoldEntityManager,
} from "./lib/persistence.ts"
import { isPackageType, originsOfType, typed, typeOrigins } from "./lib/types.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "./lib/rule.ts"
import type { HfsView } from "./lib/hfs.ts"

/** The `@nestjs/typeorm` calls that build a second door to a connection. */
const RAW_CONNECTION_CALLS = new Set(["InjectEntityManager", "InjectDataSource", "getEntityManagerToken"])

/** The initializers that can be an injector factory; a plain value is never typed here. */
const FUNCTION_LIKE = new Set(["ArrowFunctionExpression", "FunctionExpression", "CallExpression"])

/** Whether a file may build connections: the platform database capability and the cli app. */
const mayBuildConnections = (hfs: HfsView, file: string) => inDatabaseCapability(hfs, file) || inCli(hfs, file)

/** `new DataSource(` also in the test world (`src/tests/world`), which owns the shared test infrastructure. */
const mayConstructDataSource = (hfs: HfsView, file: string) => mayBuildConnections(hfs, file) || inTestWorld(hfs, file)

/** Whether a symbol is the platform composition's `TypedParameterDecorator` alias. */
const isTypedParameterDecorator = (hfs: HfsView, checker: ts.TypeChecker, symbol: ts.Symbol): boolean => {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
    const declaration = target.declarations?.find(ts.isTypeAliasDeclaration)
    if (target.name !== "TypedParameterDecorator" || !declaration) return false
    const found = hfs.classify(declaration.getSourceFile().fileName)
    return found.slot === "be.platform" && found.bindings?.capability === "composition"
}

/** Whether a type argument is typeorm's `EntityManager`. */
const isEntityManagerArgument = (checker: ts.TypeChecker, type: ts.Type): boolean => originsOfType(checker, type).some((origin) => origin.module === "typeorm" && origin.name === "EntityManager")

/** Whether a written type is `TypedParameterDecorator<EntityManager>`, following the aliases written over it. */
const isEntityManagerDecoratorNode = (hfs: HfsView, checker: ts.TypeChecker, node: ts.Node, depth: number): boolean => {
    if (!ts.isTypeReferenceNode(node) || depth > 4) return false
    const symbol = checker.getSymbolAtLocation(node.typeName)
    if (!symbol) return false
    if (isTypedParameterDecorator(hfs, checker, symbol)) {
        const argument = node.typeArguments?.[0]
        return argument ? isEntityManagerArgument(checker, checker.getTypeFromTypeNode(argument)) : false
    }
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
    const declaration = target.declarations?.find(ts.isTypeAliasDeclaration)
    return declaration ? isEntityManagerDecoratorNode(hfs, checker, declaration.type, depth + 1) : false
}

/** Whether a type is `TypedParameterDecorator<EntityManager>`, however an alias renamed it. */
const isEntityManagerDecorator = (hfs: HfsView, checker: ts.TypeChecker, type: ts.Type): boolean => {
    const alias = type?.aliasSymbol
    if (!alias) return false
    if (isTypedParameterDecorator(hfs, checker, alias)) {
        const argument = type.aliasTypeArguments?.[0]
        return argument ? isEntityManagerArgument(checker, argument) : false
    }
    const declaration = alias.declarations?.find(ts.isTypeAliasDeclaration)
    return declaration ? isEntityManagerDecoratorNode(hfs, checker, declaration.type, 1) : false
}

/** Whether the value written at `node` is an EntityManager injector: it, or what it returns, is `TypedParameterDecorator<EntityManager>`. */
const isEntityManagerInjector = (context: Context, hfs: HfsView, node: Node): boolean => {
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    if (!tsNode) return false
    const type = checker.getTypeAtLocation(tsNode)
    return [type, ...type.getCallSignatures().map((signature) => signature.getReturnType())].some((candidate) => isEntityManagerDecorator(hfs, checker, candidate))
}

/** Whether a call reaches a value declared by `pkg` under one of `names`, however it was imported. */
const callsPackage = (context: Context, node: Node, names: ReadonlySet<string>, pkg: string): boolean => typeOrigins(context, node).some((origin) => origin.module === pkg && names.has(origin.name))

/** Whether an env key argument is a key of a declared prefix: the literal `<PREFIX>_<NAME>`, or the template `${prefix}_<NAME>` whose prefix is computed from the database name. */
const keyOfPrefix = (node: Node | undefined, prefixes: readonly string[]): boolean => {
    if (node?.type === "Literal" && typeof node.value === "string") return prefixes.some((prefix) => (node.value as string).startsWith(`${prefix}_`))
    if (node?.type !== "TemplateLiteral") return false
    const [first, second] = node.quasis
    if (!first) return false
    if (node.expressions.length === 0) return prefixes.some((prefix) => (first.value.cooked ?? "").startsWith(`${prefix}_`))
    return second !== undefined && first.value.cooked === "" && node.expressions[0]?.type === "Identifier" && (second.value.cooked ?? "").startsWith("_")
}

/** The text an env key argument spells, for the message. */
const keyText = (node: Node | undefined): string => (node?.type === "Literal" && typeof node.value === "string" ? node.value : "<not a declared prefix literal>")

/** Whether a call's receiver is an `EnvSource` instance (the reader), not the class itself. */
const isEnvSourceReader = (context: Context, hfs: HfsView, object: Node): boolean => {
    const isEnvSource = typeOrigins(context, object).some((origin) => {
        const found = hfs.classify(origin.file)
        return origin.name === "EnvSource" && found.slot === "be.platform" && found.bindings?.capability === "config"
    })
    if (!isEnvSource) return false
    const { checker, toTs } = typed(context)
    return checker.getTypeAtLocation(toTs(object)).getConstructSignatures().length === 0
}

/** One physical database is one connection, one injector, one config and one registration. */
export const oneConnectionPerDatabase: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "One database = one named `InjectEntityManagerOf(\"<name>\")` declared once in `platform/database/database.decorators.ts`." },
        schema: [],
        messages: {
            rawInjector:
                "`{{name}}` is called here. A database is reached only through `InjectEntityManagerOf(\"<name>\")`: `{{name}}` is written in `platform/database/database.decorators.ts`, the cli app and the test database fixture, and nowhere else. Inject the shared EntityManager with `InjectEntityManagerOf(\"<database>\")`.",
            injectorHome:
                "`{{name}}` is an EntityManager injector that is not `InjectEntityManagerOf` of `platform/database/database.decorators.ts`. A capability- or feature-specific injector, a second injector for one database and an alias are all a second door to the same database: use `InjectEntityManagerOf(\"<database>\")` with a database declared in `hfs.json`.",
            registration:
                "`{{what}}` builds a connection outside the platform database capability and the cli app. A connection is registered once, in `platform/database`; the cli app builds its `DataSource` from the same `parseDatabaseConfig(env, name)`.",
            envKey:
                "`{{key}}` is read in `database.config.ts`, whose environment keys all start with the prefix of a declared database (`{{prefixes}}`, each followed by `_`). A key of another prefix would point a database at another one. Read `<PREFIX>_<NAME>` only, as a string literal or as `${prefix}_<NAME>` over the database's own prefix.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = context.filename || context.getFilename()
        const decoratorsFile = isDatabaseFile(hfs, filename, "decorators")
        const configFile = isDatabaseFile(hfs, filename, "config")
        const fixtureDatabase = hfs.slotOf(filename) === "be.tests.fixtures" && baseNameOf(filename) === "database.ts"
        const mayRawInject = decoratorsFile || inCli(hfs, filename) || fixtureDatabase
        const prefixes = connectionsOf(hfs).map((connection) => connection.envPrefix)

        /** Reports each injector-typed value written at `node`, unless it is `InjectEntityManagerOf` of `database.decorators.ts`. */
        const checkInjector = (name: string, node: Node, reportNode: Node): void => {
            if (!isEntityManagerInjector(context, hfs, node)) return
            if (decoratorsFile && name === ENTITY_MANAGER_INJECTOR) return
            context.report({ node: reportNode, messageId: "injectorHome", data: { name } })
        }
        return {
            CallExpression(node) {
                const { callee } = node
                if (callsPackage(context, callee, RAW_CONNECTION_CALLS, "@nestjs/typeorm")) {
                    const origin = typeOrigins(context, callee).find((candidate) => RAW_CONNECTION_CALLS.has(candidate.name))
                    if (!origin) return
                    const { name } = origin
                    if (!mayRawInject) context.report({ node, messageId: "rawInjector", data: { name } })
                    return
                }
                if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" && ["forRoot", "forRootAsync"].includes(callee.property.name)
                    && isPackageType(context, callee.object, "TypeOrmModule", "@nestjs/typeorm")) {
                    if (!mayBuildConnections(hfs, filename)) context.report({ node, messageId: "registration", data: { what: `TypeOrmModule.${callee.property.name}` } })
                    return
                }
                if (configFile && callee.type === "MemberExpression" && isEnvSourceReader(context, hfs, callee.object)) {
                    if (!keyOfPrefix(node.arguments[0], prefixes)) {
                        context.report({ node: node.arguments[0] ?? node, messageId: "envKey", data: { key: keyText(node.arguments[0]), prefixes: prefixes.join("`, `") } })
                    }
                }
            },
            NewExpression(node) {
                if (!isPackageType(context, node.callee, "DataSource", "typeorm")) return
                if (!mayConstructDataSource(hfs, filename)) context.report({ node, messageId: "registration", data: { what: "new DataSource(...)" } })
            },
            VariableDeclarator(node) {
                if (node.id.type !== "Identifier") return
                if (node.init && FUNCTION_LIKE.has(node.init.type)) checkInjector(node.id.name, node.id, node.id)
            },
            FunctionDeclaration(node) {
                if (node.id) checkInjector(node.id.name, node.id, node.id)
            },
            ExportSpecifier(node) {
                const exported = node.exported.type === "Identifier" ? node.exported.name : node.exported.value
                // Re-exporting the injector under its own name is the owner's public surface; an alias is a second injector.
                if (exported === ENTITY_MANAGER_INJECTOR || (!node.parent.source && node.local.type === "Identifier" && node.local.name === exported)) return
                checkInjector(exported, node.local, node.exported)
            },
        }
    },
}

/** An EntityManager is injected in an application handler, a domain service or a platform persistence capability only. */
export const emInjectionSlots: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "An `EntityManager` is injected only in application handlers, domain services, projections and the platform capabilities that own a `persistence/`." },
        schema: [],
        messages: {
            slot:
                "`EntityManager` is injected in a file of slot `{{slot}}`. Only an application `*.handler.ts`, a domain `*.service.ts`, a projection's `*.projection.ts` and the platform capabilities that own a `persistence/` (database, inbox, event-bus, queue, jobs, saga, outbox, realtime, http-security) reach the database. Transport dispatches a command or query, an integration calls its provider, an app composes: move the data access into a handler or a domain service.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = context.filename || context.getFilename()
        if (mayHoldEntityManager(hfs, filename)) return {}
        return injectionSites(({ node, annotation }) => {
            if (annotation && infraTypeOf(context, annotation) === "EntityManager") {
                context.report({ node, messageId: "slot", data: { slot: hfs.slotOf(filename) ?? "no slot" } })
            }
        })
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "one-connection-per-database": oneConnectionPerDatabase,
    "em-injection-slots": emInjectionSlots,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
    "starci-be/one-connection-per-database": "error",
    "starci-be/em-injection-slots": "error",
}
