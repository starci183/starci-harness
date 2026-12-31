/**
 * What a written name stands for, told from the one file that is linted: no TypeScript program, no other file.
 *
 * - `originOf` - what a name IS: the export of a module (`import { A as B }`, `ns.A`, `const { A } = ns`, `const b = a`), a declaration of this file,
 *   or a global of the runtime.
 * - `typesOf` - what a value is WRITTEN with: the annotation of a parameter, a variable, a class member or a parameter property (`this.x`), the class
 *   of `new X()`, the type of `x as X`, the return type of a function or method of this file, a member of a type of this file.
 * - `decoratorsOf` - the decorators of the constructor parameter or class member behind `this.x`, a parameter or a name taken from either.
 *
 * WHAT IT DOES NOT KNOW, and answers with null or an empty list: a type nobody wrote in this file (the inferred result of an imported function, a
 * callback parameter without an annotation, a member inherited from an imported class). A rule says in its head what that lets through.
 *
 * The same file stands in `@starci/eslint-canon-be` (src/lib) and `@starci/eslint-grammar` (src/shared, which the front-end canon imports): neither
 * package asks for the other. `names.spec.ts` holds the two to one text.
 */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"

type Node = TSESTree.Node
type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression
type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

/** What this file needs of a rule context. */
export interface NameContext {
    readonly sourceCode: Readonly<TSESLint.SourceCode>
}

/** What a name stands for. */
export interface Origin {
    /** `import`: the export of a module; `local`: a declaration of this file; `global`: declared nowhere in it. */
    readonly kind: "import" | "local" | "global"
    /** The exported name (`*` for a whole module, `default` for a default export), or the name as declared. */
    readonly name: string
    /** The module specifier as written; null unless `kind` is `import`. */
    readonly from: string | null
    /** The declaration in this file; null unless `kind` is `local`. */
    readonly node: Node | null
}

/** A decorator: what it is, and its arguments (none for a bare `@Foo`). */
export interface WrittenDecorator {
    readonly origin: Origin | null
    readonly args: readonly TSESTree.CallExpressionArgument[]
    readonly node: TSESTree.Decorator
}

/** How many names one question follows before it gives up (`const a = b`, `type A = B`). */
const DEPTH = 8

/** Types that only wrap the one they are handed: the wrapped type is the answer. */
const TRANSPARENT = new Set(["Readonly", "Partial", "Required", "NonNullable", "Promise", "Awaited"])

/** The text of a name written as an identifier or a string; null when it is computed. */
export const keyText = (node: Node | null | undefined): string | null => {
    if (node?.type === "Identifier" || node?.type === "PrivateIdentifier") return node.name
    return node?.type === "Literal" && typeof node.value === "string" ? node.value : null
}

/** An expression without what changes nothing of its value: `await`, `!`, `as`, `satisfies` and an optional chain. */
export const unwrapped = (node: Node): Node => {
    switch (node.type) {
        case "AwaitExpression": return unwrapped(node.argument)
        case "TSNonNullExpression":
        case "TSAsExpression":
        case "TSTypeAssertion":
        case "TSSatisfiesExpression":
        case "ChainExpression": return unwrapped(node.expression)
        default: return node
    }
}

/** The member a node names: `a.b` and `a["b"]` give `b`; null for a computed one and for anything else. */
export const memberName = (node: Node): string | null => {
    if (node.type !== "MemberExpression") return null
    return node.computed && node.property.type === "Identifier" ? null : keyText(node.property)
}

/** The variable an identifier reads, looked for outward from where it stands; null for a global. */
export const variableOf = (context: NameContext, identifier: TSESTree.Identifier): TSESLint.Scope.Variable | null => {
    for (let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (variable !== undefined && variable.defs.length > 0) return variable
    }
    return null
}

/** The binding of an import as an origin. */
const importedAs = (specifier: Node, declaration: Node | null | undefined): Origin | null => {
    if (declaration?.type !== "ImportDeclaration") return null
    const name = specifier.type === "ImportSpecifier" ? keyText(specifier.imported) : specifier.type === "ImportNamespaceSpecifier" ? "*" : "default"
    return name === null ? null : { kind: "import", name, from: declaration.source.value, node: null }
}

/** The key under which a destructuring pattern takes a name (`const { a: b } = x`: `b` is `a`); null when it is not one plain key. */
const takenKey = (pattern: Node, taken: Node): string | null => {
    if (pattern.type !== "ObjectPattern") return null
    for (const property of pattern.properties) {
        if (property.type !== "Property" || property.computed) continue
        const target = property.value.type === "AssignmentPattern" ? property.value.left : property.value
        if (target === taken) return keyText(property.key)
    }
    return null
}

/**
 * What a name stands for. A `const` that only renames another name is followed to it.
 *
 * @param context - The rule context.
 * @param node - An identifier, a type name (`ns.Type`) or a member expression.
 * @returns The origin; null when the node is no name, or a member of something other than a whole module.
 */
export const originOf = (context: NameContext, node: Node | null | undefined, depth = 0): Origin | null => {
    if (node === null || node === undefined || depth > DEPTH) return null
    const name = unwrapped(node)
    if (name.type === "MemberExpression" || name.type === "TSQualifiedName") {
        const owner = originOf(context, name.type === "MemberExpression" ? name.object : name.left, depth + 1)
        const member = name.type === "MemberExpression" ? memberName(name) : name.right.name
        return owner?.kind === "import" && owner.name === "*" && member !== null ? { ...owner, name: member } : null
    }
    if (name.type !== "Identifier") return null
    const definition = variableOf(context, name)?.defs[0]
    if (definition === undefined) return { kind: "global", name: name.name, from: null, node: null }
    if (definition.type === "ImportBinding") return importedAs(definition.node, definition.parent)
    if (definition.type === "Variable" && definition.parent.kind === "const" && definition.node.init !== null) {
        const source = unwrapped(definition.node.init)
        if (source.type === "Identifier" || source.type === "MemberExpression") {
            const taken = definition.node.id === definition.name ? "" : takenKey(definition.node.id, definition.name)
            const target = taken === null ? null : originOf(context, source, depth + 1)
            if (target !== null && taken === "") return target
            if (target?.kind === "import" && target.name === "*" && taken !== null) return { ...target, name: taken }
        }
    }
    return { kind: "local", name: name.name, from: null, node: definition.node }
}

/** The class a node stands in, `this` included; null outside a class and inside a `function` of its own. */
export const classOf = (node: Node): ClassNode | null => {
    for (let current: Node | undefined = node.parent; current; current = current.parent) {
        if (current.type === "ClassDeclaration" || current.type === "ClassExpression") return current
        const ownThis = current.type === "FunctionDeclaration" || (current.type === "FunctionExpression" && current.parent.type !== "MethodDefinition" && current.parent.type !== "PropertyDefinition")
        if (ownThis) return null
    }
    return null
}

/** A constructor parameter without its access word and its default. */
const parameterCore = (parameter: TSESTree.Parameter): Node => {
    const inner = parameter.type === "TSParameterProperty" ? parameter.parameter : parameter
    return inner.type === "AssignmentPattern" ? inner.left : inner
}

/** The parameters of a class's constructor. */
export const constructorParameters = (owner: ClassNode): readonly TSESTree.Parameter[] => {
    for (const member of owner.body.body) if (member.type === "MethodDefinition" && member.kind === "constructor") return member.value.params
    return []
}

/** The member a class declares under a name: a property, an accessor, a method or a parameter property of its constructor. */
export const classMember = (owner: ClassNode, name: string): Node | null => {
    for (const member of owner.body.body) {
        const named = member.type === "PropertyDefinition" || member.type === "MethodDefinition" || member.type === "AccessorProperty" || member.type === "TSAbstractPropertyDefinition" || member.type === "TSAbstractMethodDefinition"
        if (named && !member.computed && keyText(member.key) === name) return member
    }
    for (const parameter of constructorParameters(owner)) {
        const core = parameterCore(parameter)
        if (parameter.type === "TSParameterProperty" && core.type === "Identifier" && core.name === name) return parameter
    }
    return null
}

/** What a value is written with: a type node, or the class of a `new`. */
type Written = { readonly type: TSESTree.TypeNode } | { readonly origin: Origin }

const written = (type: TSESTree.TypeNode | null | undefined): Written | null => (type === null || type === undefined ? null : { type })

/** The type written on a declaration: its annotation, else what its first value is written with. */
const writtenOnMember = (context: NameContext, member: Node, depth: number): Written | null => {
    if (member.type === "TSParameterProperty") {
        const core = parameterCore(member)
        return core.type === "Identifier" ? written(core.typeAnnotation?.typeAnnotation) : null
    }
    if (member.type === "PropertyDefinition" || member.type === "AccessorProperty" || member.type === "TSAbstractPropertyDefinition") {
        return written(member.typeAnnotation?.typeAnnotation) ?? (member.value === null || member.value === undefined ? null : writtenWith(context, member.value, depth + 1))
    }
    return member.type === "MethodDefinition" && member.kind === "get" ? written(member.value.returnType?.typeAnnotation) : null
}

/** The type written for a member of a type of this file (a type literal, an interface, a class, or an alias of one). */
const writtenInType = (context: NameContext, owner: Written | null, name: string, depth: number): Written | null => {
    if (owner === null || depth > DEPTH) return null
    if ("origin" in owner) {
        const { node } = owner.origin
        if (node?.type === "ClassDeclaration" || node?.type === "ClassExpression") {
            const member = classMember(node, name)
            return member === null ? null : writtenOnMember(context, member, depth)
        }
        if (node?.type === "TSTypeAliasDeclaration") return writtenInType(context, { type: node.typeAnnotation }, name, depth + 1)
        return node?.type === "TSInterfaceDeclaration" ? writtenInElements(node.body.body, name) : null
    }
    const { type } = owner
    if (type.type === "TSTypeLiteral") return writtenInElements(type.members, name)
    if (type.type === "TSIntersectionType" || type.type === "TSUnionType") {
        for (const part of type.types) {
            const found = writtenInType(context, { type: part }, name, depth + 1)
            if (found !== null) return found
        }
        return null
    }
    if (type.type !== "TSTypeReference") return null
    const origin = originOf(context, type.typeName)
    const wrapped = type.typeArguments?.params[0]
    if (origin?.kind === "global" && TRANSPARENT.has(origin.name) && wrapped !== undefined) return writtenInType(context, { type: wrapped }, name, depth + 1)
    return origin?.kind === "local" ? writtenInType(context, { origin }, name, depth + 1) : null
}

const writtenInElements = (elements: readonly TSESTree.TypeElement[], name: string): Written | null => {
    for (const element of elements) {
        if (element.type === "TSPropertySignature" && !element.computed && keyText(element.key) === name) return written(element.typeAnnotation?.typeAnnotation)
    }
    return null
}

/** The return type written on a function of this file. */
const returnOf = (node: Node | null | undefined): Written | null => {
    if (node?.type === "FunctionDeclaration" || node?.type === "FunctionExpression" || node?.type === "ArrowFunctionExpression") return written(node.returnType?.typeAnnotation)
    if (node?.type === "MethodDefinition") return written(node.value.returnType?.typeAnnotation)
    if (node?.type === "TSAbstractMethodDefinition") return written(node.value.returnType?.typeAnnotation)
    if (node?.type === "PropertyDefinition") return returnOf(node.value)
    return node?.type === "VariableDeclarator" ? returnOf(node.init) : null
}

/** What a value is written with, one step at a time; null when this file does not say. */
const writtenWith = (context: NameContext, node: Node, depth = 0): Written | null => {
    if (depth > DEPTH) return null
    switch (node.type) {
        case "TSAsExpression":
        case "TSTypeAssertion": return node.typeAnnotation.type === "TSTypeReference" && node.typeAnnotation.typeName.type === "Identifier" && node.typeAnnotation.typeName.name === "const"
            ? writtenWith(context, node.expression, depth + 1)
            : written(node.typeAnnotation)
        case "AwaitExpression": return writtenWith(context, node.argument, depth + 1)
        case "TSNonNullExpression":
        case "TSSatisfiesExpression":
        case "ChainExpression": return writtenWith(context, node.expression, depth + 1)
        case "LogicalExpression": return writtenWith(context, node.left, depth + 1) ?? writtenWith(context, node.right, depth + 1)
        case "ConditionalExpression": return writtenWith(context, node.consequent, depth + 1) ?? writtenWith(context, node.alternate, depth + 1)
        case "NewExpression": {
            const origin = originOf(context, node.callee)
            return origin === null ? null : { origin }
        }
        case "ThisExpression": {
            const owner = classOf(node)
            return owner === null ? null : { origin: { kind: "local", name: owner.id?.name ?? "", from: null, node: owner } }
        }
        case "MemberExpression": {
            const name = memberName(node)
            return name === null ? null : writtenInType(context, writtenWith(context, node.object, depth + 1), name, depth + 1)
        }
        case "CallExpression": {
            const callee = unwrapped(node.callee)
            if (callee.type === "Identifier") return returnOf(originOf(context, callee)?.node)
            const name = memberName(callee)
            const owner = callee.type === "MemberExpression" && callee.object.type === "ThisExpression" ? classOf(callee) : null
            return owner === null || name === null ? null : returnOf(classMember(owner, name))
        }
        case "Identifier": return writtenOnVariable(context, node, depth)
        default: return null
    }
}

/** What the variable behind an identifier is written with. */
const writtenOnVariable = (context: NameContext, identifier: TSESTree.Identifier, depth: number): Written | null => {
    const definition = variableOf(context, identifier)?.defs[0]
    if (definition?.type === "Variable") {
        const { id, init } = definition.node
        const whole = written(id.typeAnnotation?.typeAnnotation) ?? (init === null ? null : writtenWith(context, init, depth + 1))
        if (id === definition.name) return whole
        const key = takenKey(id, definition.name)
        return key === null ? null : writtenInType(context, whole, key, depth + 1)
    }
    if (definition?.type !== "Parameter") return null
    for (const parameter of definition.node.params) {
        const core = parameterCore(parameter)
        if (core === definition.name) return core.type === "Identifier" ? written(core.typeAnnotation?.typeAnnotation) : null
        const key = takenKey(core, definition.name)
        if (key !== null && core.type === "ObjectPattern") return writtenInType(context, written(core.typeAnnotation?.typeAnnotation), key, depth + 1)
    }
    return null
}

/**
 * The names a type node is made of: each part of a union or an intersection, the type inside `Readonly`, `Promise` and their kind, and for an alias of
 * this file both the alias and what it stands for.
 *
 * @param context - The rule context.
 * @param type - A type node.
 * @returns The origins; empty for a keyword, a literal or a type literal.
 */
export const typeNames = (context: NameContext, type: TSESTree.TypeNode | null | undefined, depth = 0): readonly Origin[] => {
    if (type === null || type === undefined || depth > DEPTH) return []
    if (type.type === "TSUnionType" || type.type === "TSIntersectionType") return type.types.flatMap((part) => typeNames(context, part, depth + 1))
    if (type.type === "TSImportType") {
        const from = type.source.value
        return type.qualifier?.type === "Identifier" ? [{ kind: "import", name: type.qualifier.name, from, node: null }] : []
    }
    if (type.type !== "TSTypeReference") return []
    const origin = originOf(context, type.typeName)
    if (origin === null) return []
    if (origin.kind === "global" && TRANSPARENT.has(origin.name)) return typeNames(context, type.typeArguments?.params[0], depth + 1)
    return origin.node?.type === "TSTypeAliasDeclaration" ? [origin, ...typeNames(context, origin.node.typeAnnotation, depth + 1)] : [origin]
}

/**
 * The types a value is written with, as names.
 *
 * @param context - The rule context.
 * @param node - An expression.
 * @returns The origins of its written type; empty when this file does not say.
 */
export const typesOf = (context: NameContext, node: Node): readonly Origin[] => {
    const found = writtenWith(context, node)
    if (found === null) return []
    return "origin" in found ? [found.origin] : typeNames(context, found.type)
}

/** The type node a value is written with; null when this file does not say, or says it by a `new`. */
export const typeNodeOf = (context: NameContext, node: Node): TSESTree.TypeNode | null => {
    const found = writtenWith(context, node)
    return found !== null && "type" in found ? found.type : null
}

/** Whether an origin is one of the named exports of one of the modules. */
export const isExportOf = (origin: Origin | null | undefined, from: string | readonly string[], names: string | readonly string[]): boolean =>
    origin?.kind === "import" && origin.from !== null
    && (typeof from === "string" ? from === origin.from : from.includes(origin.from))
    && (typeof names === "string" ? names === origin.name : names.includes(origin.name))

/** Whether a node names a global of the runtime (`fetch`, `globalThis.fetch`), not something of the same name that this file declares or imports. */
export const isGlobalName = (context: NameContext, node: Node | null | undefined, name: string): boolean => {
    if (node === null || node === undefined) return false
    const value = unwrapped(node)
    if (value.type === "MemberExpression") {
        return memberName(value) === name && ["globalThis", "global"].some((root) => isGlobalName(context, value.object, root))
    }
    const origin = originOf(context, value)
    return origin?.kind === "global" && origin.name === name
}

/** The decorators written on a class, a member or a parameter. */
export const writtenDecorators = (context: NameContext, node: Node): readonly WrittenDecorator[] => {
    const list = "decorators" in node && Array.isArray(node.decorators) ? node.decorators as readonly TSESTree.Decorator[] : []
    return list.map((decorator) => {
        const { expression } = decorator
        return expression.type === "CallExpression"
            ? { origin: originOf(context, expression.callee), args: expression.arguments, node: decorator }
            : { origin: originOf(context, expression), args: [], node: decorator }
    })
}

/** The place a value enters its class: the constructor parameter or the member behind `this.x`, a parameter, or a `const` taken from either. */
export const declaredAt = (context: NameContext, node: Node, depth = 0): Node | null => {
    if (depth > DEPTH) return null
    const value = unwrapped(node)
    if (value.type === "MemberExpression" && value.object.type === "ThisExpression") {
        const owner = classOf(value)
        const name = memberName(value)
        return owner === null || name === null ? null : classMember(owner, name)
    }
    if (value.type !== "Identifier") return null
    const definition = variableOf(context, value)?.defs[0]
    if (definition?.type === "Parameter") {
        return definition.node.params.find((parameter) => parameterCore(parameter) === definition.name) ?? null
    }
    if (definition?.type !== "Variable" || definition.node.init === null) return null
    const source = unwrapped(definition.node.init)
    if (definition.node.id === definition.name) return declaredAt(context, source, depth + 1)
    const key = takenKey(definition.node.id, definition.name)
    const owner = source.type === "ThisExpression" ? classOf(source) : null
    return owner === null || key === null ? null : classMember(owner, key)
}

/** The decorators of the place a value enters its class (`@InjectClock() private readonly clock: Clock` for `this.clock`). */
export const decoratorsOf = (context: NameContext, node: Node): readonly WrittenDecorator[] => {
    const place = declaredAt(context, node)
    return place === null ? [] : writtenDecorators(context, place)
}

/** The function of this file a call runs: a declaration, a `const` that holds one, a method called on `this`; null for any other. */
export const calledFunction = (context: NameContext, call: TSESTree.CallExpression): FunctionNode | null => {
    const callee = unwrapped(call.callee)
    const place = callee.type === "Identifier" ? originOf(context, callee)?.node ?? null : callee.type === "MemberExpression" && callee.object.type === "ThisExpression" ? declaredAt(context, callee) : null
    const held = place?.type === "VariableDeclarator" ? place.init : place?.type === "MethodDefinition" || place?.type === "PropertyDefinition" ? place.value : place
    return held?.type === "FunctionDeclaration" || held?.type === "FunctionExpression" || held?.type === "ArrowFunctionExpression" ? held : null
}
