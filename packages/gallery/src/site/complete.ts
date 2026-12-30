// A sample's answer made whole against the API's schema, at build time: only the finished answer is shipped, never the schema. The queries are the ones the front end's
// own sources hold.
import { buildSchema, getNamedType, isAbstractType, isEnumType, isListType, isNonNullType, isObjectType, isInterfaceType, Kind, parse } from "graphql"
import type { FragmentDefinitionNode, GraphQLOutputType, GraphQLSchema, OperationDefinitionNode, SelectionNode, SelectionSetNode } from "graphql"
import { isRecord } from "../records.ts"

interface Operation {
    readonly kind: OperationDefinitionNode["operation"]
    readonly set: SelectionSetNode
    readonly fragments: ReadonlyMap<string, FragmentDefinitionNode>
}

export type Operations = ReadonlyMap<string, readonly Operation[]>

/** The named operations of `gql` templates; a `${NAME}` of a template is the constant of that name, wherever it stands. */
export function operationsOf(sources: readonly string[]): Operations {
    const constants = new Map<string, string>()
    for (const source of sources) {
        for (const found of source.matchAll(/const\s+([A-Z][A-Z0-9_]+)[^=\n]*=\s*(?:gql)?\s*`([^`]*)`/gu)) constants.set(found[1] ?? "", found[2] ?? "")
    }
    const filled = (text: string, depth = 0): string =>
        text.replaceAll(/\$\{(\w+)\}/gu, (all: string, name: string) => {
            const value = constants.get(name)
            return depth < 5 && value !== undefined ? filled(value, depth + 1) : all
        })
    const operations = new Map<string, Operation[]>()
    for (const source of sources) {
        for (const found of source.matchAll(/gql`([^`]*)`/gu)) {
            let document
            try {
                document = parse(filled(found[1] ?? ""))
            } catch {
                continue
            }
            const fragments = new Map(document.definitions.flatMap((one) => (one.kind === Kind.FRAGMENT_DEFINITION ? [[one.name.value, one] as const] : [])))
            for (const one of document.definitions) {
                if (one.kind !== Kind.OPERATION_DEFINITION || one.name === undefined) continue
                const known = operations.get(one.name.value) ?? []
                operations.set(one.name.value, [...known, { kind: one.operation, set: one.selectionSet, fragments }])
            }
        }
    }
    return operations
}

/** The value of a field a sample says nothing of. */
function empty(type: GraphQLOutputType): unknown {
    if (!isNonNullType(type)) return isListType(type) ? [] : null
    const inner = type.ofType
    if (isListType(inner)) return []
    if (isObjectType(inner) || isAbstractType(inner)) return {}
    if (isEnumType(inner)) return inner.getValues()[0]?.value
    const scalars: Readonly<Record<string, unknown>> = { Int: 0, Float: 0, Boolean: false, DateTime: "2026-01-01T00:00:00.000Z", JSON: null }
    return inner.name in scalars ? scalars[inner.name] : ""
}

/** The completer of one schema: an answer of an operation, with every field its queries ask for. A missing scalar is taken from `under`, the answer of `answers.json`. */
export function completer(schemaText: string, operations: Operations): (operation: string, answer: unknown, under?: unknown) => unknown {
    const schema: GraphQLSchema = buildSchema(schemaText)
    const shaped = (type: GraphQLOutputType, value: unknown, set: SelectionSetNode | undefined, fragments: Operation["fragments"], under: unknown): unknown => {
        if (value === null || value === undefined) return value
        const bare = isNonNullType(type) ? type.ofType : type
        if (isListType(bare)) {
            if (!Array.isArray(value)) return value
            const list = Array.isArray(under) ? (under as unknown[]) : []
            return value.map((one, index) => shaped(bare.ofType, one, set, fragments, list[index] ?? list[0]))
        }
        const named = getNamedType(bare)
        if (set === undefined || !isRecord(value) || !(isObjectType(named) || isInterfaceType(named) || isAbstractType(named))) return value
        const said = typeof value.__typename === "string" ? schema.getType(value.__typename) : undefined
        const concrete = isAbstractType(named) ? (isObjectType(said) ? said : schema.getPossibleTypes(named)[0]) : named
        if (concrete === undefined || !isObjectType(concrete)) return value
        const out: Record<string, unknown> = { ...value, __typename: concrete.name }
        const fits = (name: string | undefined): boolean => {
            if (name === undefined || name === concrete.name) return true
            const condition = schema.getType(name)
            return isAbstractType(condition) && schema.isSubType(condition, concrete)
        }
        const walk = (selections: readonly SelectionNode[]): void => {
            for (const selection of selections) {
                if (selection.kind === Kind.FRAGMENT_SPREAD) {
                    const fragment = fragments.get(selection.name.value)
                    if (fragment !== undefined && fits(fragment.typeCondition.name.value)) walk(fragment.selectionSet.selections)
                    continue
                }
                if (selection.kind === Kind.INLINE_FRAGMENT) {
                    if (fits(selection.typeCondition?.name.value)) walk(selection.selectionSet.selections)
                    continue
                }
                const key = selection.alias?.value ?? selection.name.value
                const field = concrete.getFields()[selection.name.value]
                if (field === undefined) continue
                const other = isRecord(under) ? under[key] : undefined
                let own = out[key]
                if (own === undefined || (own === null && isNonNullType(field.type))) own = other !== undefined && other !== null && typeof other !== "object" ? other : empty(field.type)
                out[key] = shaped(field.type, own, selection.selectionSet, fragments, other)
            }
        }
        walk(set.selections)
        return out
    }
    return (operation, answer, under) => {
        if (!isRecord(answer) || !isRecord(answer.data) || answer.errors !== undefined) return answer
        let data: unknown = answer.data
        for (const one of operations.get(operation) ?? []) {
            const root = schema.getRootType(one.kind)
            if (root) data = shaped(root, data, one.set, one.fragments, isRecord(under) ? under.data : undefined)
        }
        return { ...answer, data }
    }
}
