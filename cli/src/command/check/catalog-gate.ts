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
    "enforcer-kind-unknown": "CATALOG_ENFORCER_KIND_UNKNOWN",
    "law-path-unresolved": "CATALOG_LAW_PATH_UNRESOLVED",
    "rule-covers-missing": "CATALOG_RULE_COVERS_MISSING",
    "rule-covers-duplicate": "CATALOG_RULE_COVERS_DUPLICATE",
    "rule-engine-mismatch": "CATALOG_RULE_ENGINE_MISMATCH",
    "code-two-rules": "CATALOG_CODE_TWO_RULES",
    "enforcer-two-rules": "CATALOG_ENFORCER_TWO_RULES",
    "capability-reimplemented": "CATALOG_CAPABILITY_REIMPLEMENTED",
    "capability-known-stale": "CATALOG_CAPABILITY_KNOWN_STALE",
    contract: "CATALOG_CONTRACT",
} as const
type GapKind = keyof typeof GAP_CODES

/** One gap between a slot, a rule, its enforcers and the data they read. */
export interface Gap {
    readonly code: (typeof GAP_CODES)[GapKind]
    readonly kind: GapKind
    readonly subject: string
    readonly detail: string
}

/** A rule judged only by enforcers marked `status: planned`: listed for information, never red; it is held by review until a check ships. */
export interface PlannedRule {
    readonly id: string
    readonly code: string
    readonly enforcers: readonly string[]
}

/** The gate's answer: the gaps that make it red, and the rules judged only by planned enforcers. */
export interface GateVerdict {
    readonly red: readonly Gap[]
    readonly planned: readonly PlannedRule[]
}

const catalogSchema = z.object({
    enforcerKinds: z.record(z.string(), z.string()),
    sharedEnforcers: z.record(z.string(), z.string()).optional(),
    rules: z.array(
        z.object({
            id: z.string(),
            code: z.string(),
            law: z.string().optional(),
            failureCodes: z.array(z.string()).optional(),
            covers: z.string().optional(),
            split: z.string().optional(),
            enforcers: z.array(z.object({ kind: z.string(), id: z.string(), status: z.literal("planned").optional() })).optional(),
        }),
    ),
})
type Catalog = z.infer<typeof catalogSchema>
type CatalogRule = Catalog["rules"][number]

const slotsSchema = z.object({ slots: z.array(z.object({ id: z.string(), rules: z.array(z.string()).optional() })) })

/** The engine of an enforcer kind: the lint engines judge code inside one file, hfs and the machine the repository, Sonar its gate. */
const engineOf = (kind: string): "code" | "repo" | "quality" => (/^(?:eslint-|stylelint$|grammar-lint$)/.test(kind) ? "code" : kind === "sonar" ? "quality" : "repo")

/** The engine a rule's enforcers make it: `review` with none, `split` when a lint engine and hfs or the machine both judge it. */
export const engineOfRule = (rule: Pick<CatalogRule, "enforcers">): string => {
    const engines = new Set((rule.enforcers ?? []).map((enforcer) => engineOf(enforcer.kind)))
    if (engines.size === 0) return "review"
    if (engines.has("code") && engines.has("repo")) return "split"
    return [...engines].sort((a, b) => a.localeCompare(b)).join("+")
}

const gap = (kind: GapKind, subject: string, detail: string): Gap => ({ code: GAP_CODES[kind], kind, subject, detail })

/**
 * The one-owner gaps of the catalog: every rule declares the condition it covers and the engine that owns it, no two rules cover one
 * condition or carry one failure code, a rule two engines judge says how they split it, and an enforcer serves one rule unless
 * `sharedEnforcers` says why it serves several.
 */
export const oneOwnerGaps = (catalog: Pick<Catalog, "rules" | "sharedEnforcers">): Gap[] => {
    const red: Gap[] = []
    const covers = new Map<string, string>()
    const codes = new Map<string, string>()
    const enforcers = new Map<string, string[]>()
    for (const rule of catalog.rules) {
        if (rule.covers === undefined || rule.covers.trim() === "") red.push(gap("rule-covers-missing", rule.id, `${rule.id} declares no covers: name the condition it owns as <engine>/<condition>`))
        else {
            const owner = covers.get(rule.covers)
            if (owner !== undefined) red.push(gap("rule-covers-duplicate", rule.id, `${rule.id} and ${owner} both cover ${rule.covers}: one condition has one rule; merge them and keep the better-placed check`))
            else covers.set(rule.covers, rule.id)
            const engine = engineOfRule(rule)
            const declared = rule.covers.split("/")[0]
            if (declared !== engine) red.push(gap("rule-engine-mismatch", rule.id, `${rule.id} covers ${rule.covers}, but its enforcers make it ${engine}: correct covers or move the check to the engine that owns the condition`))
            if (engine === "split" && (rule.split ?? "").trim() === "") red.push(gap("rule-engine-mismatch", rule.id, `${rule.id} is judged by a lint engine and by hfs or the machine and its split says nothing: say what each reads, or keep one`))
        }
        for (const code of new Set([rule.code, ...(rule.failureCodes ?? [])])) {
            const owner = codes.get(code)
            if (owner !== undefined && owner !== rule.id) red.push(gap("code-two-rules", code, `${code} is carried by ${owner} and ${rule.id}: a failure code belongs to one rule`))
            else codes.set(code, rule.id)
        }
        for (const enforcer of rule.enforcers ?? []) {
            const key = `${enforcer.kind}:${enforcer.id}`
            enforcers.set(key, [...(enforcers.get(key) ?? []), rule.id])
        }
    }
    for (const [key, rules] of enforcers) {
        const distinct = [...new Set(rules)]
        if (distinct.length > 1 && catalog.sharedEnforcers?.[key] === undefined) red.push(gap("enforcer-two-rules", key, `${key} is an enforcer of ${distinct.join(", ")}: one check judges one condition; keep it under one rule, or say in sharedEnforcers why one module reports several rules' codes`))
    }
    for (const key of Object.keys(catalog.sharedEnforcers ?? {})) {
        if ((enforcers.get(key)?.length ?? 0) < 2) red.push(gap("enforcer-two-rules", key, `sharedEnforcers names ${key}, which no longer serves two rules: delete the entry`))
    }
    return red
}

const validated = <T>(file: string, raw: unknown, schema: z.ZodType<T>): T => {
    const result = schema.safeParse(raw)
    if (!result.success) throw new Refusal("CATALOG_INVALID", `${file} is invalid: ${z.prettifyError(result.error)}`)
    return result.data
}

const codeMatcher = (code: string): RegExp => new RegExp(`^${code.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)).join(".*")}$`)

/** The rule codes slots name that no rule carries as its code or a failure code, each with the slots that name it. */
const slotRuleGaps = (slots: z.infer<typeof slotsSchema>["slots"], rules: readonly CatalogRule[]): Gap[] => {
    const carried = rules.flatMap((rule) => [rule.code, ...(rule.failureCodes ?? [])])
    const named = new Map<string, string[]>()
    for (const slot of slots)
        for (const code of slot.rules ?? []) {
            const matcher = codeMatcher(code)
            if (!carried.some((one) => matcher.test(one))) named.set(code, [...(named.get(code) ?? []), slot.id])
        }
    return [...named].sort(([left], [right]) => Number(left > right) - Number(left < right)).map(([code, ids]) => {
        const by = ids.length === 1 ? `slot ${ids.join("")} names` : `slots ${ids.join(", ")} name`
        return gap("slot-rule-unknown", code, `${by} ${code}, which no rule of the catalog carries as its code or a failure code: name a code that one carries, or add the rule`)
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
 * The gate of `starci check catalog` over the harness at `root`: every slot rule code resolves to a rule, every enforcer a rule names is
 * of a declared kind, every path its law cites resolves, one condition has one rule, one capability one owner, and the Grammar's contract
 * is in its form. A rule whose every enforcer is `status: planned` is listed in `planned`, never red.
 */
export const judgeCatalog = (root: string): GateVerdict => {
    const catalog = validated("the rules of packages/hfs/catalog", readHfsRules(root), catalogSchema)
    const { slots } = validated("the slots of packages/hfs/catalog", readHfsSlots(root), slotsSchema)
    const red = slotRuleGaps(slots, catalog.rules)
    const planned: PlannedRule[] = []
    for (const rule of catalog.rules) {
        const enforcers = rule.enforcers ?? []
        if (enforcers.length > 0 && enforcers.every((enforcer) => enforcer.status === "planned")) planned.push({ id: rule.id, code: rule.code, enforcers: enforcers.map((enforcer) => `${enforcer.kind} ${enforcer.id}`) })
        for (const enforcer of enforcers.filter((item) => !(item.kind in catalog.enforcerKinds))) {
            red.push(gap("enforcer-kind-unknown", rule.id, `${rule.id} names enforcer ${enforcer.id} of kind ${enforcer.kind}, which enforcerKinds does not declare`))
        }
        for (const cited of new Set([...(rule.law ?? "").matchAll(LAW_PATH)].map((match) => match[0]))) {
            const why = unresolvedPath(root, cited)
            if (why !== undefined) red.push(gap("law-path-unresolved", rule.id, `${rule.id}'s law cites ${cited}, which ${why}`))
        }
    }
    red.push(...oneOwnerGaps(catalog))
    red.push(...capabilityGaps(root, join(root, "cli", "data", "capabilities.yaml")).map((found) => gap(found.kind, found.subject, found.detail)))
    red.push(...contractGaps(root))
    return { red, planned }
}
