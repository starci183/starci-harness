import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { readHfsSlots } from "../../shared/hfs-source.js"
import { capabilityGaps } from "./capability-owners.js"

/** The finding code of each gap. */
export const GAP_CODES = {
    "slot-code-unknown": "CATALOG_SLOT_CODE_UNKNOWN",
    "capability-reimplemented": "CATALOG_CAPABILITY_REIMPLEMENTED",
    "capability-known-stale": "CATALOG_CAPABILITY_KNOWN_STALE",
} as const
type GapKind = keyof typeof GAP_CODES

/** One gap between a slot, a finding code and the data they read. */
export interface Gap {
    readonly code: (typeof GAP_CODES)[GapKind]
    readonly kind: GapKind
    readonly subject: string
    readonly detail: string
}

const codesSchema = z.record(z.string(), z.unknown())

const slotsSchema = z.object({ slots: z.array(z.object({ id: z.string(), rules: z.array(z.string()).optional() })) })

const gap = (kind: GapKind, subject: string, detail: string): Gap => ({ code: GAP_CODES[kind], kind, subject, detail })

const validated = <T>(file: string, raw: unknown, schema: z.ZodType<T>): T => {
    const result = schema.safeParse(raw)
    if (!result.success) throw new Refusal("CATALOG_INVALID", `${file} is invalid: ${z.prettifyError(result.error)}`)
    return result.data
}

const codeMatcher = (code: string): RegExp => new RegExp(`^${code.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)).join(".*")}$`)

/** The codes slots name that have no words in the code list, each with the slots that name it. */
export const slotCodeGaps = (slots: z.infer<typeof slotsSchema>["slots"], codes: readonly string[]): Gap[] => {
    const named = new Map<string, string[]>()
    for (const slot of slots)
        for (const code of slot.rules ?? []) {
            const matcher = codeMatcher(code)
            if (!codes.some((one) => matcher.test(one))) named.set(code, [...(named.get(code) ?? []), slot.id])
        }
    return [...named].sort(([left], [right]) => Number(left > right) - Number(left < right)).map(([code, ids]) => {
        const by = ids.length === 1 ? `slot ${ids.join("")} names` : `slots ${ids.join(", ")} name`
        return gap("slot-code-unknown", code, `${by} ${code}, which modules/core/failure-codes.yaml of hfs does not hold: name a code it holds`)
    })
}

/** The gate of `starci check catalog` over the harness at `root`: every code a slot names is a finding code of hfs, and one capability has one owner. */
export const judgeCatalog = (root: string): readonly Gap[] => {
    const file = "packages/hfs/runtime/modules/core/failure-codes.yaml"
    const codes = validated(file, parse(readFileSync(join(root, file), "utf8")), codesSchema)
    const { slots } = validated("the slots of packages/hfs/catalog", readHfsSlots(root), slotsSchema)
    const capabilities = capabilityGaps(root, join(root, "cli", "data", "capabilities.yaml")).map((found) => gap(found.kind, found.subject, found.detail))
    return [...slotCodeGaps(slots, Object.keys(codes)), ...capabilities]
}
