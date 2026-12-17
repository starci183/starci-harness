/** True for a non-null object (an array included), so untrusted parsed data can be narrowed before any key is read. */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/** True for a non-null object that is not an array: a parsed JSON object, never a list. */
export const isPlainRecord = (value: unknown): value is Record<string, unknown> => isRecord(value) && !Array.isArray(value)

/**
 * Options for a module that takes none: the empty object type, written as a mapped type over no keys (`keyof unknown` is `never`) so it equals `Record<never, never>` and passes
 * `no-generated-empty-object-type` and `consistent-indexed-object-style`. Never `Record<string, never>` (its index signature turns the configurable module's `isGlobal` extra into
 * `never`) and never an empty interface (no-empty-object-type).
 */
export type EmptyOptions = { readonly [K in keyof unknown]: never }
