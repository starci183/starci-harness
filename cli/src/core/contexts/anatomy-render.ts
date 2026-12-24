import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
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
/** One slot of hfs/slots.yaml, as far as the anatomy and the rule pages of a path read it. */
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

interface Node {
    label: string
    readonly children: Map<string, Node>
    readonly slots: Slot[]
}

/** The slots of hfs/slots.yaml with the app kinds of each side, and the pattern topics that declare them. */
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

const parseYaml = (file: string, text: string): unknown => {
    try {
        return parse(text)
    } catch (error: unknown) {
        throw new Refusal("KNOWLEDGE_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
}

const readYaml = (file: string): unknown => parseYaml(file, readFileSync(file, "utf8"))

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

/** The slot catalog of the knowledge tree at `knowledge`: hfs/slots.yaml and the about.yaml of the topics of contexts/code/{be,fe}. */
export const readSlotCatalog = (knowledge: string): SlotCatalog => {
    const slotsFile = join(knowledge, "hfs", "slots.yaml")
    const manifest = parsed(slotsFile, readYaml(slotsFile), z.object({ slots: z.array(slotSchema), appKinds: z.record(z.string(), z.array(z.string())).optional() }))
    return { slots: manifest.slots, appKinds: manifest.appKinds ?? {}, patterns: readPatterns(knowledge) }
}

const readSources = (knowledge: string): Sources => {
    const rulesFile = join(knowledge, "hfs", "rules.yaml")
    return { ...readSlotCatalog(knowledge), rules: parsed(rulesFile, readYaml(rulesFile), z.object({ rules: z.array(ruleSchema) })).rules }
}

/** The presence of a slot on one side: its `sidePresence` for that side, else its own. */
export const presenceIn = (slot: Slot, side: Side): Presence => slot.sidePresence?.[side] ?? slot.presence

/** Splits a slot path on `/` outside braces; each directory segment keeps its trailing `/`. */
const segmentsOf = (path: string): string[] => {
    const segments: string[] = []
    let depth = 0
    let current = ""
    for (const char of path) {
        if (char === "{") depth += 1
        if (char === "}") depth -= 1
        current += char
        if (char === "/" && depth === 0) {
            segments.push(current)
            current = ""
        }
    }
    if (current !== "") segments.push(current)
    return segments
}

const newNode = (label: string): Node => ({ label, children: new Map(), slots: [] })

const buildTree = (slots: readonly Slot[]): Node => {
    const root = newNode("")
    for (const slot of slots) {
        let node = root
        for (const segment of segmentsOf(slot.path)) {
            const next = node.children.get(segment) ?? newNode(segment)
            node.children.set(segment, next)
            node = next
        }
        node.slots.push(slot)
    }
    return root
}

/** Folds a chain of directories that hold no slot into one label (`apps/<app>/src/`). */
const collapse = (node: Node): Node => {
    for (const [key, child] of node.children) node.children.set(key, collapse(child))
    const only = node.children.size === 1 ? [...node.children.values()][0] : undefined
    if (only !== undefined && node.slots.length === 0 && node.label !== "") {
        return { label: node.label + only.label, children: only.children, slots: only.slots }
    }
    return node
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

const patternsOf = (slot: Slot, side: Side, sources: Sources): string[] => {
    const ofSide = topicsOfSlot(slot, side, sources)
    ofSide.sort(byCodeUnit)
    return ofSide.map((topic) => `[${topic}](../code/${topic})`)
}

const renderSlot = (slot: Slot, presence: Presence, side: Side, sources: Sources, dangling: Set<string>): string => {
    const parts = [`**${slot.id}** ${presence}`]
    const patterns = patternsOf(slot, side, sources)
    if (patterns.length > 0) parts.push(patterns.join(", "))
    const rules = rulesOf(slot, sources.rules, dangling).map((rule) => rule.id)
    const unresolved = (slot.rules ?? []).filter((code) => dangling.has(code)).map((code) => `${code} (no rule)`)
    if (rules.length + unresolved.length > 0) parts.push([...rules, ...unresolved].join(", "))
    return parts.join(" · ")
}

const renderNode = (node: Node, depth: number, context: { readonly lines: string[]; readonly line: (slot: Slot) => string }): void => {
    const indent = "  ".repeat(depth)
    const [first, ...rest] = node.slots
    const head = `${indent}- \`${node.label}\``
    context.lines.push(first !== undefined && rest.length === 0 ? `${head} — ${context.line(first)}` : head)
    if (rest.length > 0) for (const slot of node.slots) context.lines.push(`${indent}  - ${context.line(slot)}`)
    for (const child of node.children.values()) renderNode(child, depth + 1, context)
}

const renderTree = (side: Side, sources: Sources, dangling: Set<string>): string[] => {
    const present = sources.slots.flatMap((slot) => {
        const presence = slot.profiles.includes(side) ? presenceIn(slot, side) : undefined
        return presence === undefined ? [] : [{ slot, presence }]
    })
    const shown = present.filter((entry) => entry.presence !== "forbidden" && entry.slot.tracked === "tracked")
    const presenceOf = new Map(shown.map((entry) => [entry.slot.id, entry.presence]))
    const where = side === "app" ? "app root" : side + "/"
    const lines = [`### ${where}`, ""]
    const root = collapse(buildTree(shown.map((entry) => entry.slot)))
    const line = (slot: Slot): string => renderSlot(slot, presenceOf.get(slot.id) ?? slot.presence, side, sources, dangling)
    for (const child of root.children.values()) renderNode(child, 0, { lines, line })
    const listed = (ids: readonly string[]): string => ids.map((id) => `\`${id}\``).join(", ")
    const ignored = present.filter((entry) => entry.presence !== "forbidden" && entry.slot.tracked === "ignored").map((entry) => entry.slot.id)
    const refused = present.filter((entry) => entry.presence === "forbidden" || entry.slot.tracked === "external").map((entry) => entry.slot.id)
    lines.push("")
    if (ignored.length > 0) lines.push(`Git-ignored: ${listed(ignored)}.`)
    if (refused.length > 0) lines.push(`Refused (forbidden or external): ${listed(refused)}.`)
    lines.push("")
    return lines
}

/**
 * The rule codes slots name that resolve to no rule of hfs/rules.yaml, each with the slots naming it, over every slot of
 * slots.yaml (whether a tree shows it or not): the gaps the anatomy gate judges.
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

/** The sides a slice is cut for: a slice holds the app root and that side. */
export const SLICE_SIDES: readonly string[] = ["be", "fe"]

/** The file of one slice, beside anatomy.md so its links resolve the same: `anatomy-<side>.md`. */
export const sliceFile = (side: string): string => `anatomy-${side}.md`

/** The marker a generated slice carries in place of the anatomy's markers: the whole file is generated. */
export const SLICE_MARKER = "<!-- generated by `starci contexts anatomy --execute` from hfs/slots.yaml; do not edit -->"

/**
 * One slice of the anatomy: the app root and one side, the tree a task of that side reads, its rules named by id alone.
 * The whole file is generated; anatomy.md says why the tree has this shape.
 */
export const renderSlice = (knowledge: string, side: string): string => {
    const chosenSide = SIDES.find((item) => item === side && item !== "app")
    if (chosenSide === undefined) {
        throw new Refusal("ANATOMY_SLICE_UNKNOWN", `no slice ${side}; sides: ${SLICE_SIDES.join(", ")}`)
    }
    const sources = readSources(knowledge)
    const dangling = new Set<string>()
    const lines = [
        `# Project anatomy: app root and ${chosenSide}/`,
        "",
        SLICE_MARKER,
        "",
        `The slots of an app at its root and under \`${chosenSide}/\`, cut from contexts/hfs/slots.yaml. contexts/project/anatomy/ says why the tree`,
        "has this shape and how a line reads: path, slot, presence, the topics that teach it, the ids of the rules that judge it. Which",
        "lint rule or gate enforces a rule is in [hfs/rules.yaml](../hfs/rules.yaml) and in the page that names its id (search contexts/ for it).",
        "",
        ...renderTree("app", sources, dangling),
        ...renderTree(chosenSide, sources, dangling),
    ]
    return `${lines.join("\n").trimEnd()}\n`
}
