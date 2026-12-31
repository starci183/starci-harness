
import type { TSESTree } from "@typescript-eslint/utils"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const ZOD = /^zod(?:\/|$)/

/** Constructors that build a string-valued schema and owe a `.max(n)` or `.length(n)`. */
const STRINGY = new Set(["string", "email", "url", "httpUrl", "hostname", "base64", "base64url", "jwt", "emoji", "hex", "iso.datetime", "iso.date", "iso.time", "iso.duration"])
/** The ISO namespace constructs strings; `z.date()` instead constructs a Date-valued schema. */
const ISO_STRINGY = new Set(["datetime", "date", "time", "duration"])
/** Constructors that build a counted container: bounded by `.max(n)`, `.length(n)` or `.size(n)`. */
const COUNTED = new Set(["array", "set"])
/** Constructors whose entry count only a refinement can bound. */
const REFINED = new Set(["record", "looseRecord", "partialRecord", "map"])
/** The record constructors: an enum key closes their entry count. */
const RECORDS = new Set(["record", "looseRecord", "partialRecord"])
/** The key constructor that closes a record's entry count. */
const CLOSED_KEY = "enum"

/** Constructors that accept anything: refused outright. */
const OPEN = new Set(["any", "unknown", "json"])
/** The chain members that bound a string or a counted container. */
const BOUNDING = new Set(["max", "length", "size"])
const REFINING = new Set(["refine", "superRefine", "check"])

/** The member names a `z.coerce.string()` style callee passes through before its constructor. */
const PASS_THROUGH = new Set(["coerce"])

/** True for a bound argument that is not a way to say "no bound": absent, `Infinity`, `NaN`, a non-positive literal, `Number.MAX_*`. */
const isRealBound = (argument: TSESTree.CallExpressionArgument | undefined): boolean => {
    if (argument === undefined) return false
    if (argument.type === "Identifier") return argument.name !== "Infinity" && argument.name !== "NaN" && argument.name !== "undefined"
    if (argument.type === "Literal") return typeof argument.value === "number" && Number.isFinite(argument.value) && argument.value > 0
    if (argument.type === "MemberExpression" && !argument.computed && argument.object.type === "Identifier" && argument.object.name === "Number") {
        return !/^(?:MAX_|POSITIVE_INFINITY)/.test(argument.property.name ?? "")
    }
    return true
}

/** The methods chained on `node` (`z.string().trim().max(5)` gives `trim`, `max` with their calls), outermost last. */
const chainOf = (node: Node): { name: string; call: TSESTree.CallExpression }[] => {
    const calls: { name: string; call: TSESTree.CallExpression }[] = []
    let current: Node = node
    for (;;) {
        const member = current.parent
        if (member?.type !== "MemberExpression" || member.object !== current || member.computed || member.property.type !== "Identifier") break
        const call = member.parent
        if (call?.type !== "CallExpression" || call.callee !== member) break
        calls.push({ name: member.property.name, call })
        current = call
    }
    return calls
}

/** Resolves a zod constructor, including `z.iso.datetime()` and a renamed named import of `iso`. */
const constructorOf = (callee: TSESTree.Expression, namespaces: Set<string>, named: Map<string, string>): string | null => {
    if (callee.type === "Identifier") return named.get(callee.name) ?? null
    if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return null
    let object = callee.object
    if (ISO_STRINGY.has(callee.property.name)) {
        const importedIso = object.type === "Identifier" && named.get(object.name) === "iso"
        const namespaceIso = object.type === "MemberExpression" && !object.computed && object.property.type === "Identifier" && object.property.name === "iso" && object.object.type === "Identifier" && namespaces.has(object.object.name)
        if (importedIso || namespaceIso) return `iso.${callee.property.name}`
    }
    while (object.type === "MemberExpression" && !object.computed && object.property.type === "Identifier" && PASS_THROUGH.has(object.property.name)) object = object.object
    return object.type === "Identifier" && namespaces.has(object.name) ? callee.property.name : null
}

/** Every schema built by this file is bounded and none accepts anything. */
export const schemaBounded: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every zod string, array, set, map and record has an upper bound; `z.any()`, `z.unknown()` and `z.json()` are refused." },
        schema: [],
        messages: {
            string: "`z.{{name}}()` has no `.max(n)` or `.length(n)`, so a string of any length is accepted. Bound it: `z.{{name}}().max(200)`.",
            counted: "`z.{{name}}(...)` has no `.max(n)`, `.length(n)` or `.size(n)`, so a collection of any count is accepted (and every failing element allocates an issue). Bound it: `z.{{name}}(item).max(100)`.",
            refined: "`z.{{name}}(...)` has no bound on its entry count. Where the keys are known, key it by a `z.enum`. Where they are open, bound the count: `.check(maxEntries(100))` with `maxEntries` of `@starci/nivoos-sdk` in a nivoos package, whose check refuses a `.refine` as code; `.refine((entries) => Object.keys(entries).length <= N)` anywhere else (a `Map`: `.size`).",
            open: "`z.{{name}}()` accepts any value, so nothing is validated. Describe the shape: an object of bounded fields, or a bounded union.",
            bound: "`.{{name}}()` here is no bound (a missing, non-positive or infinite argument). Give a finite positive count.",
        },
    },
    create(context) {
        const namespaces = new Set<string>()
        const named = new Map<string, string>()
        return {
            ImportDeclaration(node) {
                if (typeof node.source.value !== "string" || !ZOD.test(node.source.value)) return
                for (const specifier of node.specifiers) {
                    if (specifier.type === "ImportNamespaceSpecifier") namespaces.add(specifier.local.name)
                    else if (specifier.type === "ImportSpecifier") {
                        const imported = specifier.imported.type === "Identifier" ? specifier.imported.name : String(specifier.imported.value)
                        if (imported === "z") namespaces.add(specifier.local.name)
                        else named.set(specifier.local.name, imported)
                    } else if (specifier.type === "ImportDefaultSpecifier") namespaces.add(specifier.local.name)
                }
            },
            CallExpression(node) {
                const name = constructorOf(node.callee, namespaces, named)
                if (name === null) return
                if (OPEN.has(name)) {
                    context.report({ node, messageId: "open", data: { name } })
                    return
                }
                const kind = STRINGY.has(name) ? "string" : COUNTED.has(name) ? "counted" : REFINED.has(name) ? "refined" : null
                if (kind === null) return
                const chain = chainOf(node)
                if (kind === "refined") {
                    const key = node.arguments.length > 1 ? node.arguments[0] : undefined
                    if (RECORDS.has(name) && key?.type === "CallExpression" && constructorOf(key.callee, namespaces, named) === CLOSED_KEY) return
                    if (!chain.some((entry) => REFINING.has(entry.name))) context.report({ node, messageId: "refined", data: { name } })
                    return
                }
                const bounds = chain.filter((entry) => BOUNDING.has(entry.name))
                const [first] = bounds
                if (!first) {
                    context.report({ node, messageId: kind, data: { name } })
                    return
                }
                if (!bounds.some((entry) => isRealBound(entry.call.arguments[0]))) context.report({ node: first.call, messageId: "bound", data: { name: first.name } })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "schema-bounded": schemaBounded,
} satisfies Rules

/** Both start at error: no baseline exists. */
export const recommended: Recommended = {
    "starci-be/schema-bounded": "error",
}
