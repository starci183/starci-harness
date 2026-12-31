import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { ROOT_ROLE, contractDir, grammarFamilies, readContractTree } from "../../shared/truth-tree.js"
import type { LawData, TokenData, Truth } from "../../shared/truth-tree.js"

/*
 * The DNA measurement: the one owner of the shape a measured law of packages/grammar/contract/law/ takes, and of how a measured value is judged
 * against it. shared/truth-tree.ts reads the files:
 *
 *   law/<DNA-ID>.yaml   { ask, answer, data: { role, measure, owner, followUp? } }   the id says the scope: DNA-COMMON-* or one grammar's
 *
 * A measure names a `kind` (what is read on the rendered page), a `select` (which elements), a `metric`, an `op` and a `value`.
 * Kinds: box, style, attr, relation, uniform, count, seams, a11y, text, tokens, interaction, source. Values: a literal with its
 * unit, or { token }, { threshold }, { vendor }, { self }, { count }, { rows }, { oneOf }, { before }, { fixture }.
 *
 * The loader flattens an entry into variants: the `cases` and `checks` of a measure each become one fully specified variant, so
 * the page evaluates one select, one metric list, one op and one value at a time. `{ threshold }` and `{ contract }` are resolved
 * here, from the contract's thresholds.yaml and from its token groups (token/), so a number is read where it is owned and the page
 * receives a plain value. The page side (command/check/dna-measure.ts) reads the page; this side judges what it read.
 *
 * Coverage. An entry none of whose variants matched an element is not exercised; the run reports it per id and never passes it.
 * A law that carries `followUp` is red by design: it is listed with the open item that makes it hold and does not fail the run, but
 * the moment it holds in every grammar the run says so (stale-follow-up) and asks for the `followUp` to be removed, so a known-red list
 * only ever shrinks by hand; it does not fail the run, because a measurement that differs by host (fonts) must not turn a green law red.
 */

/** The kinds a measure may name. */
export const DNA_KINDS = ["box", "style", "attr", "relation", "uniform", "count", "seams", "a11y", "text", "tokens", "interaction", "source"] as const

/** One kind. */
export type DnaKind = (typeof DNA_KINDS)[number]

/** The comparison operators. */
export const DNA_OPS = ["=", "!=", "<", "<=", ">", ">=", "set", "matches"] as const

/** One operator. */
export type DnaOp = (typeof DNA_OPS)[number]

/** A literal a value may be. */
export type DnaLiteral = string | number | boolean

/** A value as the contract writes it, before the page resolves it. */
export type DnaValue =
    | DnaLiteral
    | readonly DnaLiteral[]
    | { readonly token: string }
    | { readonly threshold: string }
    | { readonly vendor: { readonly component: string; readonly props: Readonly<Record<string, DnaLiteral>>; readonly metric: string | readonly string[] } }
    | { readonly self: string; readonly times: number }
    | { readonly count: string; readonly offset?: number | undefined }
    | { readonly rows: number }
    | { readonly oneOf: readonly DnaValue[] }
    | { readonly before: true }
    | { readonly fixture: string }

const literalSchema = z.union([z.string(), z.number(), z.boolean()])

const valueSchema: z.ZodType<DnaValue> = z.lazy(() =>
    z.union([
        literalSchema,
        // One literal per metric, in the metric list's order (`metric: [width, height], value: [113px, 40px]`).
        z.array(literalSchema).min(1),
        z.strictObject({ token: z.string().regex(/^--[\w-]+$/) }),
        z.strictObject({ threshold: z.string().min(1) }),
        z.strictObject({ vendor: z.strictObject({ component: z.string().min(1), props: z.record(z.string(), literalSchema), metric: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]) }) }),
        z.strictObject({ self: z.string().min(1), times: z.number() }),
        z.strictObject({ count: z.string().min(1), offset: z.number().optional() }),
        z.strictObject({ rows: z.number() }),
        z.strictObject({ oneOf: z.array(valueSchema).min(1) }),
        z.strictObject({ before: z.literal(true) }),
        z.strictObject({ fixture: z.string().min(1) }),
    ]),
)

const metricSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1), z.strictObject({ contract: z.string().min(1) })])
const opSchema = z.enum(DNA_OPS)

// A check states its value, except `set`, which asks only that the metric holds one (the app-tone law: each of a custom tone's four tokens is set).
const checkSchema = z
    .strictObject({ metric: metricSchema, op: opSchema, value: valueSchema.optional() })
    .refine((check) => check.op === "set" || check.value !== undefined, { error: "a check other than `set` states its value" })

const contextSchema = z.strictObject({
    pointer: z.enum(["coarse", "fine"]).optional(),
    viewport: z.string().regex(/^\d+x\d+$/).optional(),
    // The widths in px a static law is judged at instead of the run's own widths: a phone law names the phone widths it holds at (320, 360, 390), and the run opens each story at every one of them.
    widths: z.array(z.number().int().min(200).max(4000)).min(1).optional(),
    theme: z.enum(["light", "dark"]).optional(),
    forcedColors: z.literal("active").optional(),
    reducedMotion: z.literal("reduce").optional(),
    state: z.enum(["hover", "pressed", "focus-visible"]).optional(),
})

const refSchema = z.strictObject({
    within: z.string().min(1),
    select: z.string().min(1),
    metric: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
    offset: z.union([z.string(), z.number()]).optional(),
})

const caseSchema = z.strictObject({ select: z.string().min(1), metric: metricSchema.optional(), value: valueSchema.optional() })

/** The fields every measure and the `then` of an interaction share. */
const measureFields = {
    select: z.string().min(1).optional(),
    scope: z.string().min(1).optional(),
    target: z.literal("painted-box").optional(),
    pseudo: z.string().min(1).optional(),
    metric: metricSchema.optional(),
    op: opSchema.optional(),
    value: valueSchema.optional(),
    checks: z.array(checkSchema).min(1).optional(),
    cases: z.array(caseSchema).min(1).optional(),
    where: checkSchema.optional(),
    context: contextSchema.optional(),
    tolerance: z.number().min(0).optional(),
    ref: refSchema.optional(),
    rows: z.string().min(1).optional(),
}

const thenSchema = z.strictObject({ kind: z.enum(DNA_KINDS).optional(), ...measureFields })

const measureFieldsSchema = z.strictObject({
    kind: z.enum(DNA_KINDS),
    ...measureFields,
    act: z.array(z.string().min(1)).min(1).optional(),
    after: thenSchema.optional(),
    check: z.string().min(1).optional(),
})

// Keep the contract's `then` spelling at the input boundary, outside serialised measurement objects.
const measureSchema = z.preprocess((input, context) => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return input
    if ("after" in input) {
        context.addIssue({ code: "unrecognized_keys", keys: ["after"] })
        return z.NEVER
    }
    if (!("then" in input)) return input
    const { then: after, ...measure } = input
    return { ...measure, after }
}, measureFieldsSchema)

const entrySchema = z.strictObject({
    id: z.string().regex(/^DNA-[A-Z0-9]+(?:-[A-Z0-9]+)+$/, "an id is DNA-<SCOPE>-<NAME> in upper case"),
    role: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
    law: z.string().min(1),
    measure: measureSchema,
    owner: z.string().min(1),
    followUp: z.string().min(1).optional(),
})

/** The `then` of an interaction, flat: the measure on the same match (or on `select`) after the steps ran. */
export interface DnaThen {
    readonly kind: DnaKind
    readonly select: string | null
    readonly metrics: readonly string[]
    readonly op: DnaOp
    readonly value: DnaValue | undefined
    readonly where: DnaWhere | null
    readonly scope: string | null
    readonly pseudo: string | null
}

/** A filter on the matches of a count or a style variant: the match is kept when its metric holds. */
export interface DnaWhere {
    readonly metric: string
    readonly op: DnaOp
    readonly value: DnaValue
}

/** What a page must be set up as before a variant is measured. */
export interface DnaContext {
    readonly pointer: "coarse" | "fine" | null
    readonly viewport: { readonly width: number; readonly height: number } | null
    /** The widths a static law is judged at instead of the run's own widths (a phone law: 320, 360, 390); null for a law judged at the run's widths. */
    readonly widths: readonly number[] | null
    readonly theme: "light" | "dark" | null
    readonly forcedColors: boolean
    readonly reducedMotion: boolean
    readonly state: "hover" | "pressed" | "focus-visible" | null
}

/** One fully specified measurement: one select, one metric list, one operator, one value. */
export interface DnaVariant {
    readonly kind: DnaKind
    readonly select: string
    readonly scope: string | null
    readonly target: "painted-box" | null
    readonly pseudo: string | null
    readonly metrics: readonly string[]
    readonly op: DnaOp
    readonly value: DnaValue | undefined
    readonly where: DnaWhere | null
    readonly context: DnaContext
    readonly tolerance: number | null
    readonly ref: { readonly within: string; readonly select: string; readonly metrics: readonly string[]; readonly offset: string | number | undefined } | null
    readonly rows: string | null
    readonly act: readonly string[]
    readonly after: DnaThen | null
    /** source: the named check. */
    readonly check: string | null
}

/** One measured law with the grammars it binds, as the gate loads it. */
export interface DnaEntry {
    readonly id: string
    readonly law: string
    readonly roles: readonly string[]
    readonly owner: string
    /** The grammars it binds: every grammar of the contract for a `common` law, else the one grammar. */
    readonly families: readonly string[]
    readonly followUp: string | null
    readonly variants: readonly DnaVariant[]
}

/** The measured laws, the grammars and the folder they were read from. */
export interface DnaContract {
    readonly file: string
    readonly grammars: readonly string[]
    readonly entries: readonly DnaEntry[]
}

/** The contexts folder of this harness. */
export const defaultKnowledge = (): string => join(runtimeRoot(), "contexts")

/** The Grammar's contract of this harness or packaged CLI: the laws, and the roles, token groups and thresholds they read. */
export const defaultContract = (): string => contractDir(runtimeRoot())

/** The thresholds the laws read, in the contract they lie in. */
const thresholdsFileOf = (contract: string): string => join(contract, "thresholds.yaml")

const thresholdsOf = (file: string): unknown => z.object({ data: z.unknown() }).parse(parse(readFileSync(file, "utf8"))).data

/** A dotted path read from a parsed YAML tree; undefined when a step is missing. */
const pathOf = (tree: unknown, path: string): unknown => {
    let at: unknown = tree
    for (const step of path.split(".")) {
        if (typeof at !== "object" || at === null || !(step in at)) return undefined
        at = (at as Record<string, unknown>)[step]
    }
    return at
}

/** The number a `{ threshold: key }` reads: the scalar at the key, else the `min` (a floor) or `max` (a ceiling) of the object there. */
export const thresholdValue = (thresholds: unknown, key: string, op: DnaOp): number => {
    const found = pathOf(thresholds, key)
    if (typeof found === "number") return found
    if (typeof found === "object" && found !== null) {
        const record = found as Record<string, unknown>
        const wantsFloor = op === ">=" || op === ">"
        const ceiling = op === "<=" || op === "<" ? record.max : (record.max ?? record.min)
        const picked = wantsFloor ? record.min : ceiling
        if (typeof picked === "number") return picked
    }
    throw new Refusal("DNA_CONTRACT_INVALID", `{ threshold: ${key} } reads no number in thresholds.yaml for the operator ${op}`)
}

interface Sources {
    readonly contract: unknown
    readonly thresholds: unknown
    readonly file: string
}

/** A value with its { threshold } read from the thresholds file; the rest is the page's to resolve. */
const resolveValue = (value: DnaValue | undefined, op: DnaOp, sources: Sources): DnaValue | undefined => {
    if (value === undefined || typeof value !== "object") return value
    if ("threshold" in value) return thresholdValue(sources.thresholds, value.threshold, op)
    if ("oneOf" in value) return { oneOf: value.oneOf.map((item) => resolveValue(item, op, sources) ?? item) }
    return value
}

/** Metric names: a string, a list, or { contract: tokens.<group> }, the names in the contract's token/<group>.yaml, each `--name`. */
const metricsOf = (metric: z.infer<typeof metricSchema> | undefined, sources: Sources): string[] => {
    if (metric === undefined) return []
    if (typeof metric === "string") return [metric]
    if (Array.isArray(metric)) return metric
    const found = pathOf(sources.contract, metric.contract)
    if (!Array.isArray(found) || found.length === 0 || !found.every((item): item is string => typeof item === "string")) {
        throw new Refusal("DNA_CONTRACT_INVALID", `${sources.file}: { contract: ${metric.contract} } is no token group of the contract (token/)`)
    }
    return found.map((name) => (name.startsWith("--") ? name : `--${name}`))
}

const contextOf = (context: z.infer<typeof contextSchema> | undefined): DnaContext => {
    const parts = context?.viewport?.split("x").map(Number)
    return {
        pointer: context?.pointer ?? null,
        viewport: parts?.[0] === undefined || parts[1] === undefined ? null : { width: parts[0], height: parts[1] },
        widths: context?.widths ?? null,
        theme: context?.theme ?? null,
        forcedColors: context?.forcedColors === "active",
        reducedMotion: context?.reducedMotion === "reduce",
        state: context?.state ?? null,
    }
}

const whereOf = (where: z.infer<typeof checkSchema> | undefined, sources: Sources): DnaWhere | null => {
    if (where === undefined) return null
    const [metric] = metricsOf(where.metric, sources)
    const value = resolveValue(where.value, where.op, sources)
    if (metric === undefined || value === undefined) return null
    return { metric, op: where.op, value }
}

const DEFAULT_OP: Readonly<Record<DnaKind, DnaOp>> = {
    box: "=",
    style: "=",
    attr: "=",
    relation: "=",
    uniform: "=",
    count: "=",
    seams: "=",
    a11y: "=",
    text: "=",
    tokens: "=",
    interaction: "=",
    source: "=",
}

/** The measure's fields, each case and each check one variant; a variant states everything the page needs. */
const variantsOf = (measure: z.infer<typeof measureSchema>, sources: Sources, id: string): DnaVariant[] => {
    const fail = (message: string): never => {
        throw new Refusal("DNA_CONTRACT_INVALID", `${sources.file}: ${id}: ${message}`)
    }
    if (measure.kind === "source") {
        if (measure.check === undefined) return fail("a source measure names its check")
        return [{ kind: "source", select: "", scope: null, target: null, pseudo: null, metrics: [], op: "=", value: undefined, where: null, context: contextOf(undefined), tolerance: null, ref: null, rows: null, act: [], after: null, check: measure.check }]
    }
    const base = {
        kind: measure.kind,
        scope: measure.scope ?? null,
        target: measure.target ?? null,
        pseudo: measure.pseudo ?? null,
        where: whereOf(measure.where, sources),
        context: contextOf(measure.context),
        tolerance: measure.tolerance ?? null,
        ref: measure.ref === undefined ? null : { within: measure.ref.within, select: measure.ref.select, metrics: metricsOf(measure.ref.metric, sources), offset: measure.ref.offset },
        rows: measure.rows ?? null,
        act: measure.act ?? [],
        check: null,
    }
    const afterOf = (): DnaThen | null => {
        const after = measure.after
        if (after === undefined) return null
        const op = after.op ?? DEFAULT_OP[after.kind ?? "style"]
        return {
            kind: after.kind ?? "style",
            select: after.select ?? null,
            metrics: metricsOf(after.metric, sources),
            op,
            value: resolveValue(after.value, op, sources),
            where: whereOf(after.where, sources),
            scope: after.scope ?? null,
            pseudo: after.pseudo ?? null,
        }
    }
    const make = (select: string | undefined, metric: z.infer<typeof metricSchema> | undefined, op: DnaOp | undefined, value: DnaValue | undefined): DnaVariant => {
        if (select === undefined && measure.kind !== "tokens") return fail("a measure names its select")
        const resolved = op ?? measure.op ?? DEFAULT_OP[measure.kind]
        return { ...base, select: select ?? "", metrics: metricsOf(metric, sources), op: resolved, value: resolveValue(value, resolved, sources), after: afterOf() }
    }
    if (measure.cases !== undefined) return measure.cases.map((one) => make(one.select, one.metric ?? measure.metric, measure.op, one.value ?? measure.value))
    if (measure.checks !== undefined) return measure.checks.map((one) => make(measure.select, one.metric, one.op, one.value))
    return [make(measure.select, measure.metric, measure.op, measure.value)]
}

const entryOf = (truth: Truth, grammars: readonly string[], sources: Sources): DnaEntry => {
    const file = `${sources.file}/${truth.file}`
    const parsed = entrySchema.safeParse({ ...(truth.doc.data as LawData), id: truth.short, law: truth.doc.answer })
    if (!parsed.success) throw new Refusal("DNA_CONTRACT_INVALID", `${file} is not a measured law: ${z.prettifyError(parsed.error)}`)
    const entry = parsed.data
    const scope = ["common", ...grammars].find((one) => entry.id.startsWith(`DNA-${one.toUpperCase()}-`))
    if (scope === undefined) throw new Refusal("DNA_CONTRACT_INVALID", `${file}: its name starts with neither DNA-COMMON- nor one of the grammars (${grammars.join(", ")})`)
    return {
        id: entry.id,
        law: entry.law,
        roles: typeof entry.role === "string" ? [entry.role] : entry.role,
        owner: entry.owner,
        families: scope === "common" ? grammars : [scope],
        followUp: entry.followUp ?? null,
        variants: variantsOf(entry.measure, sources, entry.id),
    }
}

/** The laws of `truths` that name a role the contract has no file for; `root` is every grammar's. */
export const unknownRoles = (truths: readonly Truth[]): { readonly file: string; readonly role: string }[] => {
    const roles = new Set([ROOT_ROLE, ...truths.filter((truth) => truth.kind === "role").map((truth) => truth.short)])
    return truths
        .filter((truth) => truth.kind === "law")
        .flatMap(({ file, doc }) => [(doc.data as LawData).role].flat().filter((role) => !roles.has(role)).map((role) => ({ file, role })))
}

/**
 * Reads every measured law of `contract` (packages/grammar/contract/) for the grammars `families`; refuses a file that is not its form,
 * a law that names a role the contract lacks and a law of a scope that is neither `common` nor a grammar.
 */
export const loadDnaContract = (contract: string = defaultContract(), families: readonly string[] = grammarFamilies(join(defaultKnowledge(), "grammar"))): DnaContract => {
    if (!existsSync(join(contract, "law"))) throw new Refusal("DNA_CONTRACT_MISSING", `${join(contract, "law")} does not exist`)
    const { truths, faults } = readContractTree(contract)
    // only what this gate reads can break it: a role, a law or a token group
    const broken = faults.find((fault) => !fault.file.startsWith("vendor/"))
    if (broken !== undefined) throw new Refusal("DNA_CONTRACT_INVALID", `${contract}/${broken.file}: ${broken.detail}`)
    const [lost] = unknownRoles(truths)
    if (lost !== undefined) throw new Refusal("DNA_CONTRACT_INVALID", `${contract}/${lost.file} names the role ${lost.role}, and role/ has no such file`)
    const thresholdsFile = thresholdsFileOf(contract)
    if (!existsSync(thresholdsFile)) throw new Refusal("DNA_CONTRACT_INVALID", `the laws read thresholds from ${thresholdsFile}, which does not exist`)
    const tokens = Object.fromEntries(truths.filter((truth) => truth.kind === "token").map((truth) => [truth.short, (truth.doc.data as TokenData | undefined)?.tokens]))
    const sources: Sources = { contract: { tokens }, thresholds: thresholdsOf(thresholdsFile), file: contract }
    const entries = truths.filter((truth) => truth.kind === "law").map((truth) => entryOf(truth, families, sources))
    return { file: contract, grammars: families, entries }
}

/** The measured laws that bind one grammar family. */
export const entriesFor = (contract: DnaContract, family: string): DnaEntry[] => contract.entries.filter((entry) => entry.families.includes(family))

/** A scalar the page read or resolved. */
export type DnaScalar = string | number | boolean | null

/** One condition of a sample: what was read for each metric, and what each must be. */
export interface DnaPart {
    readonly metric: string
    readonly op: DnaOp
    readonly measured: readonly DnaScalar[]
    /** The alternatives the measured values may equal: one list per alternative, broadcast over the metrics when it has one scalar. */
    readonly expected: readonly (readonly DnaScalar[])[]
    /** `matches`: whether `expected` is a pattern (a contract literal) or a plain value (a fixture), which is contained. */
    readonly pattern: boolean
    readonly tolerance: number
}

/** One element (or scope, or the root) the page measured, with its conditions. */
export interface DnaSample {
    readonly path: string
    readonly parts: readonly DnaPart[]
    /** Set when the page could not measure the element: the reason, which is a failure of the gate, not of the law. */
    readonly error?: string
}

/**
 * Whether one part keeps the law; `want` says what it should have been when it does not. It is one self-contained function, because
 * the page that measures runs the very same source (command/check/dna-measure.ts is handed `judgePart.toString()`): a number is read with its
 * unit stripped, a non-number compares as blank-normalised text, `set` wants a non-empty value and `matches` a pattern or a fact.
 */
export function judgePart(part: DnaPart): { readonly ok: boolean; readonly want: string } {
    const asNumber = (value: DnaScalar): number | null => {
        if (typeof value === "number") return value
        if (typeof value !== "string") return null
        const match = /^(-?\d+(?:\.\d+)?(?:e-?\d+)?)(?:px)?$/i.exec(value.trim())
        return match?.[1] === undefined ? null : Number(match[1])
    }
    const text = (value: DnaScalar): string => (value === null ? "" : String(value).trim().replace(/\s+/g, " "))
    // The numeric operators; any other (>=) holds when the measure is not under the value by more than the tolerance.
    const numeric: Readonly<Record<string, (left: number, right: number) => boolean>> = {
        "=": (left, right) => Math.abs(left - right) <= part.tolerance,
        "!=": (left, right) => Math.abs(left - right) > part.tolerance,
        "<": (left, right) => left < right,
        "<=": (left, right) => left <= right + part.tolerance,
        ">": (left, right) => left > right,
    }
    const holds = (measured: DnaScalar, expected: DnaScalar | undefined): boolean => {
        if (part.op === "set") return measured !== null && text(measured) !== "" && text(measured) !== "none"
        if (expected === undefined) return false
        if (part.op === "matches") {
            try {
                return part.pattern ? new RegExp(text(expected)).test(text(measured)) : text(measured).includes(text(expected))
            } catch {
                return false
            }
        }
        const left = asNumber(measured)
        const right = asNumber(expected)
        if (left !== null && right !== null) return (numeric[part.op] ?? ((lower, upper) => lower >= upper - part.tolerance))(left, right)
        if (part.op === "=") return text(measured) === text(expected)
        if (part.op === "!=") return text(measured) !== text(expected)
        return false
    }
    const alternatives = part.op === "set" ? [[]] : part.expected
    const ok = alternatives.some((alternative) => part.measured.every((measured, index) => holds(measured, alternative[index] ?? alternative[0])))
    const wanted = part.op === "set" ? "a non-empty value" : `${part.op} ${part.expected.map((alternative) => alternative.map((scalar) => JSON.stringify(scalar)).join(", ")).join(" or ")}`
    return { ok: ok && part.measured.length > 0, want: wanted }
}

/** One part that broke: its metric, what was measured and what it wanted. */
export interface DnaBreak {
    readonly metric: string
    readonly measured: string
    readonly want: string
}

/** The parts of a sample that break the law; empty when the sample holds. */
export const breaksOf = (sample: DnaSample): DnaBreak[] =>
    sample.parts.flatMap((part) => {
        const verdict = judgePart(part)
        return verdict.ok ? [] : [{ metric: part.metric, measured: part.measured.map((scalar) => JSON.stringify(scalar)).join(", "), want: verdict.want }]
    })
