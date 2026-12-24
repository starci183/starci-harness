import { join } from "node:path"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { readHfsRules, readHfsSlots } from "../../shared/hfs-source.js"
import { readTruthTree } from "../../shared/truth-tree.js"

const presenceSchema = z.enum(["required", "optional", "opt-in", "forbidden"])
type Presence = z.infer<typeof presenceSchema>

const slotSchema = z.object({
    id: z.string(),
    profiles: z.array(z.enum(["app", "be", "fe"])),
    path: z.string(),
    appKind: z.string().optional(),
    presence: presenceSchema,
    sidePresence: z.record(z.string(), presenceSchema).optional(),
    tracked: z.enum(["tracked", "ignored", "external"]),
    rules: z.array(z.string()).optional(),
})
/** One slot of hfs/slot/, as far as the anatomy and the rule pages of a path read it. */
export type Slot = z.infer<typeof slotSchema>

const ruleSchema = z.object({
    id: z.string(),
    code: z.string(),
    failureCodes: z.array(z.string()).optional(),
})
type Rule = z.infer<typeof ruleSchema>

/** The sides the anatomy is rendered for, in this order. */
const SIDES = ["app", "be", "fe"] as const
export type Side = (typeof SIDES)[number]

/** The slots of hfs/slot/ with the app kinds of each side, and the pattern topics that declare them. */
export interface SlotCatalog {
    readonly slots: readonly Slot[]
    readonly appKinds: Readonly<Record<string, readonly string[]>>
    readonly patterns: Topics
}

interface Sources extends SlotCatalog {
    readonly rules: readonly Rule[]
}

/** Pattern topics per slot id: `declared` from `slots` of its about.yaml, `files` from the slot of each `files` entry. */
interface Topics {
    readonly declared: ReadonlyMap<string, readonly string[]>
    readonly files: ReadonlyMap<string, readonly string[]>
}

const addTo = (map: Map<string, string[]>, id: string, topic: string): void => {
    const list = map.get(id) ?? []
    if (!list.includes(topic)) map.set(id, [...list, topic])
}

const parsed = <T>(file: string, value: unknown, schema: z.ZodType<T>): T => {
    const result = schema.safeParse(value)
    if (!result.success) throw new Refusal("KNOWLEDGE_INVALID", `${file} is invalid: ${z.prettifyError(result.error)}`)
    return result.data
}

/** Code-unit order, so a generated block does not depend on the locale of the machine that renders it. */
const byCodeUnit = (left: string, right: string): number => Number(left > right) - Number(left < right)

/** The slot ids (or family prefixes) each topic of contexts/code/{be,fe} declares in its about.yaml, and the slots its files land in. */
const readPatterns = (knowledge: string): Topics => {
    const declared = new Map<string, string[]>()
    const files = new Map<string, string[]>()
    const topics = [...readTruthTree(knowledge).abouts].filter(([folder]) => /^code\/(?:be|fe)\//.test(folder)).sort(([left], [right]) => byCodeUnit(left, right))
    for (const [folder, head] of topics) {
        const topic = folder.slice("code/".length)
        for (const id of head.slots ?? []) addTo(declared, id, topic)
        for (const { slot } of head.files ?? []) if (slot !== undefined) addTo(files, slot, topic)
    }
    return { declared, files }
}

/** The slot catalog of the knowledge tree at `knowledge`: hfs/slot/ and the about.yaml of the topics of contexts/code/{be,fe}. */
export const readSlotCatalog = (knowledge: string): SlotCatalog => {
    const manifest = parsed(join(knowledge, "hfs", "slot"), readHfsSlots(knowledge), z.object({ slots: z.array(slotSchema), appKinds: z.record(z.string(), z.array(z.string())).optional() }))
    return { slots: manifest.slots, appKinds: manifest.appKinds ?? {}, patterns: readPatterns(knowledge) }
}

const readSources = (knowledge: string): Sources => {
    return { ...readSlotCatalog(knowledge), rules: parsed(join(knowledge, "hfs", "rule"), readHfsRules(knowledge), z.object({ rules: z.array(ruleSchema) })).rules }
}

const escapeRegex = (part: string): string => part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)

const codeMatcher = (code: string): RegExp => {
    const body = code.split("*").map(escapeRegex).join(".*")
    return new RegExp("^" + body + "$")
}

const rulesOf = (slot: Slot, rules: readonly Rule[], dangling: Set<string>): Rule[] => {
    const found: Rule[] = []
    for (const code of slot.rules ?? []) {
        const matcher = codeMatcher(code)
        const matches = rules.filter((rule) => matcher.test(rule.code) || (rule.failureCodes ?? []).some((failure) => matcher.test(failure)))
        if (matches.length === 0) dangling.add(code)
        for (const rule of matches) if (!found.includes(rule)) found.push(rule)
    }
    return found
}

/**
 * The topics of a slot (`be/cli`, relative to contexts/code/): those declaring its id or a family prefix that is no slot
 * itself (`be.app` for `be.app.api`); a slot no topic declares falls back to the topics whose `files` land in it. On `side`
 * (be or fe) only the topics of that side count; on the app root every one does.
 */
export const topicsOfSlot = (slot: Slot, side: string, catalog: SlotCatalog): string[] => {
    const files: string[] = []
    for (const [prefix, owners] of catalog.patterns.declared) {
        const family = !catalog.slots.some((other) => other.id === prefix) && slot.id.startsWith(`${prefix}.`)
        if (slot.id !== prefix && !family) continue
        for (const owner of owners) if (!files.includes(owner)) files.push(owner)
    }
    if (files.length === 0) files.push(...(catalog.patterns.files.get(slot.id) ?? []))
    return side === "app" ? files : files.filter((file) => file.startsWith(`${side}/`))
}

/**
 * The rule codes slots name that resolve to no rule of hfs/rule/, each with the slots naming it, over every slot of
 * the manifest (whether a tree shows it or not): the gaps the anatomy gate judges.
 */
export const slotRuleGaps = (knowledge: string): ReadonlyMap<string, readonly string[]> => {
    const sources = readSources(knowledge)
    const gaps = new Map<string, string[]>()
    for (const slot of sources.slots) {
        const dangling = new Set<string>()
        rulesOf(slot, sources.rules, dangling)
        for (const code of dangling) addTo(gaps, code, slot.id)
    }
    return new Map([...gaps].sort(([left], [right]) => byCodeUnit(left, right)))
}

