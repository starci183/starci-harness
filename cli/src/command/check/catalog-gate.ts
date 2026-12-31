import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { slugOf } from "../../shared/contributing.js"
import { Refusal } from "../../shared/errors.js"
import { readHfsRules, readHfsSlots } from "../../shared/hfs-source.js"
import { contractDir, readContractTree } from "../../shared/contract-tree.js"
import { capabilityGaps } from "./capability-owners.js"
import { unknownRoles } from "./dna-rules.js"

/** The finding code of each gap. */
export const GAP_CODES = {
    "slot-rule-unknown": "CATALOG_SLOT_RULE_UNKNOWN",
    "law-path-unresolved": "CATALOG_LAW_PATH_UNRESOLVED",
    "code-two-rules": "CATALOG_CODE_TWO_RULES",
    "capability-reimplemented": "CATALOG_CAPABILITY_REIMPLEMENTED",
    "capability-known-stale": "CATALOG_CAPABILITY_KNOWN_STALE",
    contract: "CATALOG_CONTRACT",
} as const
type GapKind = keyof typeof GAP_CODES

/** One gap between a slot, a rule and the data they read. */
export interface Gap {
    readonly code: (typeof GAP_CODES)[GapKind]
    readonly kind: GapKind
    readonly subject: string
    readonly detail: string
}

const rulesSchema = z.array(z.object({ id: z.string(), law: z.string(), codes: z.array(z.string()) }))
type CatalogRule = z.infer<typeof rulesSchema>[number]

const slotsSchema = z.object({ slots: z.array(z.object({ id: z.string(), rules: z.array(z.string()).optional() })) })

const gap = (kind: GapKind, subject: string, detail: string): Gap => ({ code: GAP_CODES[kind], kind, subject, detail })

/** The codes two rules name: a failure code belongs to one rule. */
export const oneOwnerGaps = (rules: readonly Pick<CatalogRule, "id" | "codes">[]): Gap[] => {
    const owners = new Map<string, string>()
    return rules.flatMap((rule) => rule.codes.flatMap((code) => {
        const owner = owners.get(code)
        owners.set(code, owner ?? rule.id)
        return owner === undefined ? [] : [gap("code-two-rules", code, `${code} is carried by ${owner} and ${rule.id}: a failure code belongs to one rule`)]
    }))
}

const validated = <T>(file: string, raw: unknown, schema: z.ZodType<T>): T => {
    const result = schema.safeParse(raw)
    if (!result.success) throw new Refusal("CATALOG_INVALID", `${file} is invalid: ${z.prettifyError(result.error)}`)
    return result.data
}

const codeMatcher = (code: string): RegExp => new RegExp(`^${code.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)).join(".*")}$`)

/** The rule codes slots name that no rule carries, each with the slots that name it. */
const slotRuleGaps = (slots: z.infer<typeof slotsSchema>["slots"], rules: readonly CatalogRule[]): Gap[] => {
    const carried = rules.flatMap((rule) => rule.codes)
    const named = new Map<string, string[]>()
    for (const slot of slots)
        for (const code of slot.rules ?? []) {
            const matcher = codeMatcher(code)
            if (!carried.some((one) => matcher.test(one))) named.set(code, [...(named.get(code) ?? []), slot.id])
        }
    return [...named].sort(([left], [right]) => Number(left > right) - Number(left < right)).map(([code, ids]) => {
        const by = ids.length === 1 ? `slot ${ids.join("")} names` : `slots ${ids.join(", ")} name`
        return gap("slot-rule-unknown", code, `${by} ${code}, which no rule of the catalog carries: name a code that one carries, or add the rule`)
    })
}

// A path a law cites: a page or a file of the harness, with an optional `#anchor`.
const LAW_PATH = /\b((?:contexts|cli|packages|infra)\/[\w./-]*[\w/])(#[\w-]+)?/g

/** Why a cited path does not resolve, or undefined when it does; an anchor names a top-level key of a yaml file or a heading of a page. */
const unresolvedPath = (root: string, cited: string): string | undefined => {
    const [path = "", anchor] = cited.split("#")
    const file = join(root, path)
    if (!existsSync(file)) return "does not exist"
    if (anchor === undefined) return undefined
    const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n")
    if (/\.ya?ml$/.test(path)) {
        const doc: unknown = parse(text)
        return typeof doc === "object" && doc !== null && anchor in doc ? undefined : `has no top-level key ${anchor}`
    }
    const headings = text.split("\n").flatMap((line) => /^#{1,6}\s(.*)$/.exec(line)?.[1] ?? [])
    return headings.some((heading) => slugOf(heading) === anchor) ? undefined : `has no heading #${anchor}`
}

/** What is wrong with the Grammar's contract of the harness at `root`: a file that is not its form, and a law that names a role the contract lacks. */
const contractGaps = (root: string): Gap[] => {
    const { entries, faults } = readContractTree(contractDir(root))
    const found = [...faults.map((fault) => ({ file: fault.file, detail: fault.detail })), ...unknownRoles(entries).map(({ file, role }) => ({ file, detail: `names the role ${role}, and role/ has no such file` }))]
    return found.map(({ file, detail }) => gap("contract", `packages/grammar/contract/${file}`, `packages/grammar/contract/${file}: ${detail}`))
}

/**
 * The gate of `starci check catalog` over the harness at `root`: every code a slot names resolves to a rule, every path a law cites
 * resolves, one code has one rule, one capability one owner, and the Grammar's contract is in its form.
 */
export const judgeCatalog = (root: string): readonly Gap[] => {
    const rules = validated("the rules of packages/hfs/catalog", readHfsRules(root), rulesSchema)
    const { slots } = validated("the slots of packages/hfs/catalog", readHfsSlots(root), slotsSchema)
    const cited = rules.flatMap((rule) => [...new Set([...rule.law.matchAll(LAW_PATH)].map((match) => match[0]))].flatMap((path) => {
        const why = unresolvedPath(root, path)
        return why === undefined ? [] : [gap("law-path-unresolved", rule.id, `${rule.id}'s law cites ${path}, which ${why}`)]
    }))
    const capabilities = capabilityGaps(root, join(root, "cli", "data", "capabilities.yaml")).map((found) => gap(found.kind, found.subject, found.detail))
    return [...slotRuleGaps(slots, rules), ...cited, ...oneOwnerGaps(rules), ...capabilities, ...contractGaps(root)]
}
