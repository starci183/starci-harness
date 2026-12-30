/**
 * The rules that keep input bounded (catalog `be-input-bounded` `BE_INPUT_BOUNDED`, BE-CONVENTION 1.7).
 *
 *   - `input-bounded` holds every property of an input class. An input class is one declared in a transport `dto/` folder
 *     in a file named `*.input.ts`, `*.args.ts` or `*.request.ts` (the slot decides which folder is a transport), or one
 *     decorated `@InputType`/`@ArgsType`. Every property carries a `class-validator` decorator; a `string` is bounded by
 *     `@MaxLength`, an enum-typed property by `@IsEnum`, an array by `@ArrayMaxSize`, a nested object by
 *     `@ValidateNested()` plus `@Type(() => X)`. The property's TYPE decides which bound it owes, never its name.
 *     The pair counts only when `X` is a class with validated properties of its own: the validation pipe (whitelist,
 *     forbidNonWhitelisted) knows no property of `Object`, an interface or a record type and refuses every filled object.
 *     Such a free-form object (`Record<…>`, `object`, an interface, a JSON object) owes `@IsObject()` and `@MaxJsonBytes(n)`
 *     of `platform/graphql`, a list of them `@ArrayMaxSize`, `@IsObject({ each: true })` and `@MaxJsonBytes`; a JSON value
 *     that may also be a list or a scalar owes `@MaxJsonBytes` alone.
 *     This one rule holds the whole obligation: it replaces `dto-needs-validator`, which held only its first sentence.
 *     A property whose GraphQL type is a JSON scalar of `platform/graphql` (`@Field(() => GraphqlJsonValue)`, a `GraphQLScalarType`) is
 *     one scalar on the wire, so the emitter refuses a collection bound there: its bound is the byte size of the value,
 *     `@MaxJsonBytes(n)` of `platform/graphql` (a class-validator constraint on the length of its JSON text). An array-typed JSON
 *     field owes it and nothing else counts; a class-typed one may carry it instead of `@ValidateNested()` + `@Type`. No JSON field
 *     is left unbounded.
 *   - `no-offset-pagination` refuses offset paging: `skip`/`offset` in the options of a `find*` on an `EntityManager`,
 *     an `OFFSET` keyword in an `sql` template (or a static string given to `.query`), and `page`/`pageNumber`/`offset`
 *     properties on a transport `dto` class. Pagination is cursor-only: unstable under writes and unbounded in cost otherwise.
 *   - `auth-door-strict-rate-tier` holds the rate-limit sentence of BE-CONVENTION 1.7: a door opened for
 *     `PublicReason.AuthHandshake` or `PublicReason.SignedWebhook` (the member of the `PublicReason` enum of
 *     `domain/identity`, read from the `reason` of the opening decorator by its TYPE) also carries a decorator whose
 *     argument is `RateTier.Strict` of `platform/http-security`, on the method or on its class. A sign-in, sign-up,
 *     password-reset or callback door on the default tier is the brute-force path the strict tier exists for. A door opened for
 *     `PublicReason.PodBearer` (server to server, one pod address for a whole workspace's sites) is exempt from the strict tier but never
 *     unlimited: it carries `RateTier.Account`, the tier whose door counts its callers per bearer identity. A door opened for
 *     `PublicReason.PublicAsset` (anonymous visitors of static files) stays on a per-address tier, the default or the strict one, never `Account`.
 */
import { isTransportSlot } from "../lib/transport-slots.ts"
import ts from "typescript"
import { decoratorName, keyName, staticText } from "../lib/ast.ts"
import { importsFrom, isOwnedEnumMember, partsOf, presentParts, typeOf } from "../lib/declared.ts"
import { hfsOf } from "../lib/hfs.ts"
import { decoratorArguments, decoratorCallee, isImportedFrom } from "../lib/import-source.ts"
import { normalizePath } from "../lib/path.ts"
import { isOwnedBy } from "../lib/ports.ts"
import { isPackageType, typed } from "../lib/types.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

/** True when the file sits in a transport slot inside a `dto/` folder, judged by the slot and the owner-relative path. */
const isTransportDto = (hfs: HfsView, filename: string): boolean => {
    const slot = hfs.slotOf(filename) ?? ""
    if (!isTransportSlot(slot) && !slot.startsWith("be.feature.transport.")) return false
    return hfs.relative(filename).split("/").slice(0, -1).includes("dto")
}

const INPUT_FILE = /\.(?:input|args|request)\.ts$/
const INPUT_DECORATORS = new Set<string | null>(["InputType", "ArgsType"])

const decoratorsOf = (node: Node): TSESTree.Decorator[] => ("decorators" in node ? node.decorators ?? [] : [])

/** The imported names of the decorators a member carries, mapped through the file's `class-validator`/`class-transformer` imports. */
const boundsOf = (member: Node, validators: Map<string, string>, transformers: Map<string, string>): Set<string> => {
    const names = new Set<string>()
    for (const decorator of decoratorsOf(member)) {
        const local = decoratorName(decorator)
        if (local === null) continue
        const validator = validators.get(local)
        if (validator !== undefined) names.add(validator)
        if (transformers.has(local)) names.add(`transform:${transformers.get(local)}`)
    }
    return names
}

const STRINGY = ts.TypeFlags.String | ts.TypeFlags.StringLiteral | ts.TypeFlags.TemplateLiteral
const NOT_NESTED = new Set(["Date", "Array", "ReadonlyArray", "Map", "Set", "Buffer", "Promise"])

/** What a property's type obliges: `enum`, `string`, `array`, `nested` or null for a scalar with no further bound. */
const obligationOf = (checker: ts.TypeChecker, type: ts.Type | null): "enum" | "string" | "array" | "nested" | null => {
    const parts = presentParts(type)
    if (parts.length === 0) return null
    if (parts.every((part) => part.flags & ts.TypeFlags.EnumLike)) return "enum"
    if (parts.every((part) => part.flags & STRINGY)) return "string"
    if (parts.some((part) => (checker.isArrayType?.(part) ?? false) || part.getSymbol()?.name === "Array" || part.getSymbol()?.name === "ReadonlyArray")) return "array"
    if (parts.some(isObjectPart)) return "nested"
    return null
}

/** True for a type whose value is an object with keys: `object`, or an object type that is no list, date, map or function. */
const isObjectPart = (part: ts.Type): boolean =>
    (part.flags & ts.TypeFlags.NonPrimitive) !== 0 || ((part.flags & ts.TypeFlags.Object) !== 0 && !NOT_NESTED.has(part.getSymbol()?.name ?? "") && part.getCallSignatures().length === 0)

const isClassType = (part: ts.Type): boolean => ((part.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) !== 0

/** What the object-shaped values under a property are: instances of a class, keys nothing declares (`free`), or none. A list is read by its elements. */
const objectsOf = (checker: ts.TypeChecker, type: ts.Type | null): "class" | "free" | null => {
    const values = presentParts(type).flatMap((part) => {
        if (!(checker.isArrayType?.(part) ?? false)) return [part]
        const element = checker.getIndexTypeOfType(part, ts.IndexKind.Number)
        return element ? presentParts(element) : []
    }).filter(isObjectPart)
    if (values.length === 0) return null
    return values.every(isClassType) ? "class" : "free"
}

/** True for a JSON value type: it may be a list and may also be a keyed object nothing declares, so no list bound and no object check fits it. */
const isJsonValue = (checker: ts.TypeChecker, type: ts.Type | null): boolean => {
    const parts = presentParts(type)
    const list = (part: ts.Type): boolean => (checker.isArrayType?.(part) ?? false) || part.getSymbol()?.name === "ReadonlyArray"
    return parts.some(list) && parts.some((part) => !list(part) && isObjectPart(part) && !isClassType(part))
}

/** Packages whose property decorators say nothing to `class-validator`. */
const NOT_VALIDATORS = new Set(["@nestjs/graphql", "@nestjs/swagger", "class-transformer", "typeorm"])

/** The module a decorator's name is imported from, or null when its file declares it. */
const importedFrom = (checker: ts.TypeChecker, callee: ts.Node): string | null => {
    let node: ts.Node | undefined = declarationsOf(checker.getSymbolAtLocation(callee))[0]
    while (node && !ts.isImportDeclaration(node)) node = node.parent
    return node && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : null
}

/** True when the class (its inherited and mapped members too) has a property `class-validator` knows. */
const hasValidatedProperty = (checker: ts.TypeChecker, symbol: ts.Symbol): boolean =>
    checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol)).some((property) =>
        (declarationsOf(property)).some((declaration) =>
            ts.canHaveDecorators(declaration) && (ts.getDecorators(declaration) ?? []).some(({ expression }) => {
                const callee = ts.isCallExpression(expression) ? expression.expression : expression
                const source = importedFrom(checker, callee)
                return source === null || !NOT_VALIDATORS.has(source)
            })))

/** True when the property's `@Type` names a class with validated properties of its own, or declares a discriminator over classes. */
const namesValidatedClass = (context: Context, member: Node, transformers: Map<string, string>): boolean => {
    const { checker, toTs } = typed(context)
    return decoratorsOf(member).some((decorator) => {
        const local = decoratorName(decorator)
        if (local === null || transformers.get(local) !== "Type") return false
        const [thunk, options] = decoratorArguments(decorator)
        if (options?.type === "ObjectExpression" && options.properties.some((item) => item.type === "Property" && keyName(item.key) === "discriminator")) return true
        if (thunk?.type !== "ArrowFunctionExpression" || thunk.body.type === "BlockStatement") return false
        const symbol = symbolOf(checker, toTs(thunk.body))
        return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Class) !== 0 && hasValidatedProperty(checker, symbol)
    })
}

/** The symbol an expression names, through an import alias. */
const symbolOf = (checker: ts.TypeChecker, node: ts.Node | undefined): ts.Symbol | undefined => {
    const symbol = node ? checker.getSymbolAtLocation(node) : undefined
    return symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
}

/** True when the expression names a value declared by the `platform/graphql` capability of the app (an import of it, never a local of the same name). */
const graphqlExport = (context: Context, node: Node, check: (symbol: ts.Symbol) => boolean): boolean => {
    const { checker, toTs } = typed(context)
    const symbol = symbolOf(checker, toTs(node))
    if (!symbol || !check(symbol)) return false
    const hfs = hfsOf(context)
    return (declarationsOf(symbol)).some((declaration) => isOwnedBy(hfs, sourceFileOf(declaration).fileName, "platform", "graphql"))
}

/**
 * True when the property's `@Field(() => X)` (of `@nestjs/graphql`) names a JSON scalar of `platform/graphql`: X is declared there and is a
 * `GraphQLScalarType`. A list `() => [X]` is a GraphQL list, which a collection bound constrains, so it is not this case.
 */
const isJsonScalarField = (context: Context, member: Node): boolean => {
    const { checker, toTs } = typed(context)
    return decoratorsOf(member).some((decorator) => {
        if (!isImportedFrom(context, decoratorCallee(decorator), "@nestjs/graphql", "Field")) return false
        const thunk = decoratorArguments(decorator)[0]
        if (thunk?.type !== "ArrowFunctionExpression" || thunk.body.type !== "Identifier") return false
        const body = thunk.body
        return graphqlExport(context, body, () => {
            const target = toTs(body)
            return target !== undefined && checker.getTypeAtLocation(target).getSymbol()?.getName() === "GraphQLScalarType"
        })
    })
}

/** The written name of the scalar of a property's `@Field(() => X)`, for the message. */
const jsonScalarName = (member: Node): string => {
    for (const decorator of decoratorsOf(member)) {
        const thunk = decoratorArguments(decorator)[0]
        if (thunk?.type === "ArrowFunctionExpression" && thunk.body.type === "Identifier") return thunk.body.name
    }
    return "JSON"
}

/** True when the property carries `@MaxJsonBytes(n)` of `platform/graphql` with a positive integer literal `n`. */
const hasJsonByteBound = (context: Context, member: Node): boolean =>
    decoratorsOf(member).some((decorator) => {
        const callee = decoratorCallee(decorator)
        if (callee?.type !== "Identifier" || !graphqlExport(context, callee, (symbol) => symbol.getName() === "MaxJsonBytes")) return false
        const bytes = decoratorArguments(decorator)[0]
        return bytes?.type === "Literal" && typeof bytes.value === "number" && Number.isSafeInteger(bytes.value) && bytes.value > 0
    })

/** True when a string-typed property can only hold a fixed set of literals (`"paid" | "failed"`): a membership validator bounds it as `@MaxLength` does. */
const isLiteralSet = (type: ts.Type | null): boolean => presentParts(type).every((part) => part.flags & ts.TypeFlags.StringLiteral)

/** Every property of an input class carries the validators its type calls for. */
export const inputBounded: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every property of an input class is validated and bounded by its type." },
        schema: [],
        messages: {
            missing:
                "`{{name}}` has no `class-validator` decorator, so the wire may deliver any value here. Add the validators the field needs (`@IsString() @MaxLength(n)`, `@IsInt() @Min(0) @Max(n)`, `@IsEnum(E)`, `@IsArray() @ArrayMaxSize(n)`, `@IsOptional()` for a nullable field).",
            string: "`{{name}}` is a `string` with no `@MaxLength(n)`, so a string of any length is accepted. Bound it with `@MaxLength`.",
            enum: "`{{name}}` is enum-typed with no `@IsEnum(...)`, so any string is accepted. Add `@IsEnum(TheEnum)`.",
            array: "`{{name}}` is an array with no `@ArrayMaxSize(n)`, so an array of any count is accepted. Bound it with `@ArrayMaxSize`.",
            nested: "`{{name}}` is a nested object and needs both `@ValidateNested()` (from `class-validator`) and `@Type(() => X)` (from `class-transformer`), `X` a class whose properties carry validators, or its fields are never validated and the validation pipe refuses a filled object.",
            freeForm: "`{{name}}` is a free-form object: `class-validator` knows no key of it, so `@ValidateNested()` with `@Type(() => Object)` makes the validation pipe refuse every filled object. Write `@IsObject() @MaxJsonBytes(n)` (`MaxJsonBytes` of `platform/graphql`); when its keys are fixed, declare a class with validators and name it in `@ValidateNested()` + `@Type(() => X)`.",
            freeFormList: "`{{name}}` is a list of free-form objects: `class-validator` knows no key of them, so `@ValidateNested({ each: true })` on them makes the validation pipe refuse every filled object. Write `@IsArray() @ArrayMaxSize(n) @IsObject({ each: true }) @MaxJsonBytes(m)` (`MaxJsonBytes` of `platform/graphql`).",
            jsonValue: "`{{name}}` is a JSON value (a list, an object with any keys or a scalar) and no bound holds its size. Write `@MaxJsonBytes(n)` of `platform/graphql`.",
            json: "`{{name}}` is a JSON scalar on the wire (`@Field(() => {{scalar}})`) whose value may be a list, and no bound holds its size. Bound it with `@MaxJsonBytes(n)` of `platform/graphql` (the byte length of its JSON text): a collection bound such as `@ArrayMaxSize` constrains a GraphQL list, never a scalar, and the emitter refuses it.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = normalizePath(context.filename)
        const sourceCode = context.sourceCode
        const { checker } = typed(context)
        const fileIsInput = isTransportDto(hfs, filename) && INPUT_FILE.test(filename)
        let validators = new Map<string, string>()
        let transformers = new Map<string, string>()
        const checkClass = (node: TSESTree.ClassDeclaration | TSESTree.ClassExpression): void => {
            const target = node.parent?.type === "ExportNamedDeclaration" || node.parent?.type === "ExportDefaultDeclaration" ? node.parent : node
            const decorated = [...decoratorsOf(node), ...decoratorsOf(target)].map(decoratorName).some((name) => INPUT_DECORATORS.has(name))
            if (!fileIsInput && !decorated) return
            for (const member of node.body.body) {
                if (member.type !== "PropertyDefinition" || member.static || member.computed || member.key.type !== "Identifier") continue
                const name = sourceCode.getText(member.key)
                const have = boundsOf(member, validators, transformers)
                const validated = [...have].some((entry) => !entry.startsWith("transform:")) || hasJsonByteBound(context, member)
                if (!validated) {
                    context.report({ node: member.key, messageId: "missing", data: { name } })
                    continue
                }
                const memberType = typeOf(context, member)
                const obligation = obligationOf(checker, memberType)
                const report = (messageId: string, data: Record<string, string> = {}): void => context.report({ node: member.key, messageId, data: { name, ...data } })
                const scalar = isJsonScalarField(context, member)
                const bytes = hasJsonByteBound(context, member)
                const objects = objectsOf(checker, memberType)
                const nestedPair = have.has("ValidateNested") && have.has("transform:Type") && namesValidatedClass(context, member, transformers)
                const heldAsObject = have.has("IsObject") && bytes
                // `@ValidateNested` over objects whose class `@Type` does not name refuses every filled one.
                const broken = have.has("ValidateNested") && objects === "free" && !nestedPair
                if (obligation === "nested") {
                    if (objects !== "free") {
                        if (!nestedPair && !(scalar && bytes && !have.has("ValidateNested"))) report("nested")
                    } else if (broken || (!nestedPair && !heldAsObject)) report("freeForm")
                    continue
                }
                if (obligation === "array") {
                    if (scalar) {
                        if (!bytes) report("json", { scalar: jsonScalarName(member) })
                        else if (broken) report("freeFormList")
                    } else if (isJsonValue(checker, memberType)) {
                        if (!bytes || have.has("ValidateNested")) report("jsonValue")
                    } else if (!have.has("ArrayMaxSize")) report("array")
                    else if (broken || (objects === "free" && !nestedPair && !heldAsObject)) report("freeFormList")
                    continue
                }
                const boundedByMembership = obligation === "string" && isLiteralSet(memberType) && (have.has("IsIn") || have.has("Equals"))
                if (obligation === "string" && !have.has("MaxLength") && !boundedByMembership) report("string")
                else if (obligation === "enum" && !have.has("IsEnum")) report("enum")
            }
        }
        return {
            Program(node) {
                validators = importsFrom(node, (source) => source === "class-validator")
                transformers = importsFrom(node, (source) => source === "class-transformer")
            },
            ClassDeclaration: checkClass,
            ClassExpression: checkClass,
        }
    },
}

const PAGE_PROPERTIES = new Set(["page", "pageNumber", "offset"])
const OFFSET_KEYS = new Set(["skip", "offset"])
const OFFSET_KEYWORD = /\bOFFSET\b/i

/** Reads are paged by cursor: no `skip`, `offset`, `OFFSET` or page number anywhere. */
export const noOffsetPagination: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No offset or page-number pagination: `skip`/`offset` reads, `OFFSET` SQL, `page`/`offset` DTO fields." },
        schema: [],
        messages: {
            option: "`{{key}}` in a `find*` option is offset pagination: unstable under writes and unbounded in cost. Page by cursor (`PageArgs { first, after }`) with a keyset `WHERE`.",
            sql: "`OFFSET` in SQL is offset pagination: unstable under writes and unbounded in cost. Page by keyset: `WHERE (sort_key, id) > ($1, $2) ORDER BY sort_key, id LIMIT $3`.",
            field: "`{{name}}` is a page-number or offset field on a transport DTO. Take `PageArgs { first, after }` and return a `<X>Connection`; clients page by opaque cursor.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const filename = normalizePath(context.filename)
        const { checker } = typed(context)
        const inDto = isTransportDto(hfs, filename)
        return {
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                const method = callee.property.name
                if (!isPackageType(context, callee.object, "EntityManager", "typeorm")) return
                if (method === "query") {
                    const first = node.arguments[0]
                    const text = staticText(first)
                    if (first && text !== null && OFFSET_KEYWORD.test(text)) context.report({ node: first, messageId: "sql" })
                    return
                }
                if (!method.startsWith("find")) return
                for (const argument of node.arguments) {
                    const type = typeOf(context, argument)
                    if (!type) continue
                    for (const property of checker.getPropertiesOfType(type)) {
                        if (!OFFSET_KEYS.has(property.name)) continue
                        const literal = argument.type === "ObjectExpression" ? argument.properties.find((item) => item.type === "Property" && keyName(item.key) === property.name) : null
                        context.report({ node: literal ?? argument, messageId: "option", data: { key: property.name } })
                    }
                }
            },
            TaggedTemplateExpression(node) {
                const tag = node.tag
                const isSql = (tag.type === "Identifier" && tag.name === "sql") || (tag.type === "MemberExpression" && !tag.computed && keyName(tag.property) === "sql")
                if (isSql && node.quasi.quasis.some((quasi) => OFFSET_KEYWORD.test(quasi.value.cooked ?? ""))) context.report({ node: node.quasi, messageId: "sql" })
            },
            PropertyDefinition(node) {
                if (!inDto || node.static || node.computed || node.key.type !== "Identifier") return
                if (PAGE_PROPERTIES.has(node.key.name)) context.report({ node: node.key, messageId: "field", data: { name: node.key.name } })
            },
        }
    },
}

/** The `PublicReason` members whose doors are the brute-force and forgery paths: they owe the strict tier. */
const STRICT_REASONS = new Set(["AuthHandshake", "SignedWebhook"])
/**
 * The `PublicReason` members of a server-to-server door proven by a bearer (a pod of the same install). One pod address carries the traffic of every
 * visitor of a workspace's sites, so the per-address strict tier would throttle a whole site: such a door owes `RateTier.Account` instead, the tier
 * whose door counts its callers per bearer identity itself. Exempt from the strict tier is never unlimited: no tier, the default tier or the strict
 * tier (all per address) is refused.
 */
const IDENTITY_REASONS = new Set(["PodBearer"])
/**
 * The `PublicReason` members of an anonymous asset door: its visitors have no identity, so the per-address tiers are the only count. It stays on
 * the default tier (no `@RateLimit`) or a stricter one; `RateTier.Account` would hand the count to a door that counts nobody.
 */
const ADDRESS_REASONS = new Set(["PublicAsset"])
/** The per-address tiers an anonymous asset door may carry. */
const ADDRESS_TIERS = new Set(["Default", "Strict"])

/** The member names of an enum-typed value, when every part of its type is a member of the owned enum; else []. */
const ownedMembers = (context: Context, node: Node, enumName: string, tier: string, capability: string): string[] =>
    isOwnedEnumMember(context, node, enumName, tier, capability) ? partsOf(typeOf(context, node)).map((part) => part.getSymbol()?.name ?? "") : []

/** The arguments of a decorator call (`@X(a, b)`), or [] for a bare `@X`. */
const argumentsOf = (decorator: TSESTree.Decorator): TSESTree.CallExpressionArgument[] => (decorator.expression.type === "CallExpression" ? decorator.expression.arguments : [])

/** The `reason` value of an opening decorator's options object (`@Public({ reason })`), or null. */
const reasonOf = (decorator: TSESTree.Decorator): TSESTree.Property["value"] | null => {
    const options = argumentsOf(decorator)[0]
    if (options?.type !== "ObjectExpression") return null
    const property = options.properties.find((item): item is TSESTree.ObjectExpressionProperty => item.type === "Property" && !item.computed && keyName(item.key) === "reason")
    return property ? property.value : null
}

/** A door opened for a handshake or a webhook is on the strict rate-limit tier; a pod-bearer door is on the per-identity tier. */
export const authDoorStrictRateTier: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A door opened for `PublicReason.AuthHandshake` or `PublicReason.SignedWebhook` carries `RateTier.Strict` of `platform/http-security`; a door opened for `PublicReason.PodBearer` carries `RateTier.Account`, its per-identity tier; a door opened for `PublicReason.PublicAsset` stays on a per-address tier (default or strict), never `RateTier.Account`." },
        schema: [],
        messages: {
            strict: "This door is open for `PublicReason.{{reason}}` but is not on the strict rate-limit tier. Add `@RateLimit(RateTier.Strict)` (`RateTier` of `platform/http-security`) to the method or its class: a handshake or webhook door on the default tier is an open brute-force path.",
            address: "This door is open for `PublicReason.{{reason}}`, an anonymous asset, but carries a tier that is not per address. Keep the default tier (no `@RateLimit`) or `@RateLimit(RateTier.Strict)`: its visitors have no identity, so `RateTier.Account` leaves the door counted by nobody.",
            identity: "This door is open for `PublicReason.{{reason}}` but is not on the per-identity rate-limit tier. Add `@RateLimit(RateTier.Account)` (`RateTier` of `platform/http-security`) to the method or its class and count the callers per bearer in the door's service: one pod address carries a whole workspace's site traffic, so a per-address tier throttles every site, and no tier at all leaves the door unlimited.",
        },
    },
    create(context) {
        const isTier = (tier: string) => (decorator: TSESTree.Decorator): boolean => argumentsOf(decorator).some((argument) => {
            const members = ownedMembers(context, argument, "RateTier", "platform", "http-security")
            return members.length > 0 && members.every((name) => name === tier)
        })
        const perAddress = (decorator: TSESTree.Decorator): boolean => argumentsOf(decorator).every((argument) => {
            const members = ownedMembers(context, argument, "RateTier", "platform", "http-security")
            return members.every((name) => ADDRESS_TIERS.has(name))
        })
        const isStrict = isTier("Strict")
        const isAccount = isTier("Account")
        const judge = (target: TSESTree.ClassDeclaration | TSESTree.MethodDefinition, enclosing: TSESTree.ClassDeclaration | TSESTree.ClassExpression | null): void => {
            for (const decorator of target.decorators ?? []) {
                const reason = reasonOf(decorator)
                if (reason === null) continue
                const members = ownedMembers(context, reason, "PublicReason", "domain", "identity")
                const carried = [...(target.decorators ?? []), ...(enclosing?.decorators ?? [])]
                const bearer = members.find((name) => IDENTITY_REASONS.has(name))
                if (bearer !== undefined && !carried.some(isAccount)) context.report({ node: decorator, messageId: "identity", data: { reason: bearer } })
                const asset = members.find((name) => ADDRESS_REASONS.has(name))
                if (asset !== undefined && !carried.every(perAddress)) context.report({ node: decorator, messageId: "address", data: { reason: asset } })
                const opened = members.find((name) => STRICT_REASONS.has(name))
                if (opened === undefined) continue
                if (carried.some(isStrict)) continue
                context.report({ node: decorator, messageId: "strict", data: { reason: opened } })
            }
        }
        return {
            ClassDeclaration(node) {
                judge(node, null)
            },
            MethodDefinition(node) {
                const owner = node.parent?.parent
                judge(node, owner?.type === "ClassDeclaration" || owner?.type === "ClassExpression" ? owner : null)
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "input-bounded": inputBounded,
    "no-offset-pagination": noOffsetPagination,
    "auth-door-strict-rate-tier": authDoorStrictRateTier,
} satisfies Rules

/** All start at error: no baseline exists, and the repositories' fix lanes clear the debt. */
export const recommended: Recommended = {
    "starci-be/input-bounded": "error",
    "starci-be/no-offset-pagination": "error",
    "starci-be/auth-door-strict-rate-tier": "error",
}
