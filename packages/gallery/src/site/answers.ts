// What a shape's frame is answered with: `fe/gallery/shared/answers.json` under, the record's `shared` and the shape's `mock` over it (records.ts has joined those two),
// its `patch` last. No answer is taken from another record.
import { isRecord } from "../records.ts"

/** A key of a door that is not GraphQL: `/<path>` or `<METHOD> /<path>`. */
export const isPathKey = (key: string): boolean => /^(?:[A-Z]+ )?\//u.test(key)

/** Every answer a directive (`$after`, `$vary`, `$sequence`) may give, changed; `hang` and `empty` stay. */
export function eachAnswer(at: unknown, change: (answer: unknown) => unknown): unknown {
    if (!isRecord(at)) return at === "hang" || at === "empty" ? at : change(at)
    if (typeof at.$after === "string") return { ...at, then: eachAnswer(at.then, change), else: eachAnswer(at.else, change) }
    if (typeof at.$vary === "string") {
        const by = isRecord(at.by) ? at.by : {}
        return { ...at, by: Object.fromEntries(Object.entries(by).map(([key, one]) => [key, eachAnswer(one, change)])), else: eachAnswer(at.else, change) }
    }
    if (Array.isArray(at.$sequence)) return { $sequence: (at.$sequence as unknown[]).map((one) => eachAnswer(one, change)) }
    return change(at)
}

/** The answer with `[dotted path, value]` put in it; a last step `+` adds to a list. */
export function patched(answer: unknown, patches: unknown): unknown {
    if (!Array.isArray(patches)) return answer
    const out = structuredClone(answer)
    for (const patch of patches as unknown[]) {
        if (!Array.isArray(patch) || typeof patch[0] !== "string") continue
        const keys = patch[0].split(".")
        const last = keys.pop() ?? ""
        let at: unknown = out
        for (const key of keys) at = typeof at === "object" && at !== null ? (at as Record<string, unknown>)[key] : undefined
        if (typeof at !== "object" || at === null) continue
        if (last === "+" && Array.isArray(at)) at.push(patch[1])
        else (at as Record<string, unknown>)[last] = patch[1]
    }
    return out
}

/** The answer of a place with nothing in it: the lists empty, the counts zero. */
export function emptied(value: unknown): unknown {
    if (Array.isArray(value)) {
        const items = value as unknown[]
        if (items.some((item) => isRecord(item) && "count" in item)) return items.map(emptied)
        return items.some(isRecord) ? [] : items
    }
    if (!isRecord(value)) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, typeof item === "number" && /^total$|count$|Count$/u.test(key) ? 0 : emptied(item)]))
}

export type Complete = (operation: string, answer: unknown, under?: unknown) => unknown

/** The answers of `answers.json` made whole: what every frame of an app falls back to. */
export function defaultsOf(answers: Readonly<Record<string, unknown>>, complete: Complete): Record<string, unknown> {
    return Object.fromEntries(Object.entries(answers).map(([key, answer]) => [key, isPathKey(key) ? answer : eachAnswer(answer, (one) => complete(key, one))]))
}

/** The answers one shape ships: its own, and those of `answers.json` its `patch` lays over. */
export function answersOf(mock: unknown, patch: unknown, under: Readonly<Record<string, unknown>>, complete: Complete): Record<string, unknown> {
    const own = isRecord(mock) ? mock : {}
    const patches = isRecord(patch) ? patch : {}
    const out: Record<string, unknown> = {}
    for (const key of new Set([...Object.keys(own), ...Object.keys(patches)])) {
        const given = own[key] ?? under[key]
        if (given === undefined) continue
        const from = given === "empty" && under[key] !== undefined ? eachAnswer(under[key], emptied) : given
        out[key] = eachAnswer(from, (answer) => (isPathKey(key) ? patched(answer, patches[key]) : complete(key, patched(answer, patches[key]), under[key])))
    }
    return out
}
