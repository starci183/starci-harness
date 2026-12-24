import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { parse } from "yaml"
import { z } from "zod"

/**
 * The one reader of the truths of `contexts/`: a truth is one yaml file that answers one question, and its folder says of which kind it
 * is. The `index.yaml` of a tree holds what stands once in it (its pages; for the Grammar the families and the package). Who shows the
 * truths (command/contexts/truth-views.ts), who judges them (command/contexts/truth-gate.ts), the DNA gate and the corpus read them here.
 *
 *   grammar/  rule/<topic>/<question>.yaml   role/<role>.yaml   law/<DNA-ID>.yaml   token/<group>.yaml   vendor/<component>.yaml
 *             <family>/{why,look,page,part}/<name>.yaml
 *   update/   rule/<question>.yaml   <harness|grammar|app>/<moment>.yaml   what to do at one moment of a change
 *   brief/    part/<domain>.yaml   what to read of one domain        job/<job>.yaml   the domains one job needs
 */

/** The folders of contexts/ that hold truths, each with an index.yaml. */
export const TRUTH_AREAS = ["grammar", "update", "brief"] as const
export type TruthArea = (typeof TRUTH_AREAS)[number]

/** The kinds of truth every grammar shares, and the kinds one family holds: each is the name of its folder. */
export const SHARED_KINDS = ["rule", "role", "law", "token", "vendor"] as const
export const FAMILY_KINDS = ["why", "look", "page", "part"] as const
/** The parts of update/, each a folder of moments. */
export const MOMENT_AREAS = ["harness", "grammar", "app"] as const
export type TruthKind = (typeof SHARED_KINDS)[number] | (typeof FAMILY_KINDS)[number] | "moment" | "domain" | "job"

/** The scope of a truth that no family owns. */
export const EVERY_GRAMMAR = "every grammar"

const words = z.string().trim().min(1)
const wordList = z.array(words).min(1)

const placeSchema = z.strictObject({ page: words.optional(), heading: words.optional(), order: z.number().optional(), under: words.optional() })
/** Where a truth is shown: a page of its tree (a page that starts with `update/` is one of update/, whatever tree the truth is of), a heading on it, its place under that heading, and the heading this one stands below. */
export type ViewPlace = z.infer<typeof placeSchema>

const common = {
    id: words,
    ask: words.optional(),
    scope: words.optional(),
    answer: words.optional(),
    rows: z.array(z.strictObject({ when: words, then: words })).min(1).optional(),
    why: words.optional(),
    held: wordList.optional(),
    see: wordList.optional(),
    // the files a change to which has to know this truth, as globs from the root
    paths: wordList.optional(),
    // what may be chosen freely and within which bounds; without it the answer is closed
    free: words.optional(),
    view: z.union([placeSchema, z.array(placeSchema).min(1)]).optional(),
}

const override = z.strictObject({ kind: z.enum(["slot", "style", "default", "role"]), target: words, reason: words, rule: words.optional(), status: z.literal("proposed").optional() })
const wrapper = z.strictObject({ file: words, wraps: z.array(words), delegates: z.record(z.string(), wordList).optional(), overrides: z.array(override).min(1).optional() })

/** What to open: the id of a truth, or a file from the root of the harness with an optional `#anchor`; `<app>/...` lies in the app's own repository. */
const readingSchema = z.strictObject({ open: words, for: words.optional(), under: words.optional() })
export type Reading = z.infer<typeof readingSchema>

const plain = z.strictObject(common)
const SCHEMAS = {
    rule: plain,
    why: plain,
    look: plain,
    part: plain,
    role: z.strictObject({
        ...common,
        title: words,
        ui: words.optional(),
        renderers: wordList,
        variants: z.record(z.string(), z.strictObject({ chosenBy: words })).optional(),
        states: wordList.optional(),
        grammarMayChange: wordList.optional(),
        dna: z.array(words).optional(),
        lint: z.array(words).optional(),
    }),
    // the measure is the DNA gate's (core/quality/dna.ts), which reads its fields
    law: z.strictObject({ ...common, role: z.union([words, wordList]), law: words, measure: z.record(z.string(), z.unknown()), owner: words, followUp: words.optional() }),
    token: z.looseObject({ ...common, setBy: z.enum(["app", "family", "common"]).optional(), tokens: wordList.optional() }),
    vendor: z.strictObject({ ...common, component: words.optional(), ships: words.optional(), keep: wordList.optional(), mayChange: wordList.optional(), wrappers: z.array(wrapper).min(1).optional() }),
    page: z.strictObject({
        ...common,
        title: words.optional(),
        job: words.optional(),
        screen: words.optional(),
        pictures: z.array(z.union([z.strictObject({ says: words.optional(), file: words }), z.strictObject({ says: words.optional(), "390": words, "1440": words })])).min(1).optional(),
        code: wordList.optional(),
        regions: z.array(z.strictObject({ region: words, place: words, why: words })).min(1).optional(),
    }),
    moment: z.strictObject({
        ...common,
        title: words,
        when: words,
        do: z.array(z.union([words, z.strictObject({ part: words, steps: wordList })])).min(1),
        never: wordList.optional(),
        // words of which one stands in the edited text before `paths` names this moment
        edits: wordList.optional(),
    }),
    // a domain of the brief: what an agent opens for one part of the work
    domain: z.strictObject({
        id: words,
        title: words,
        covers: words,
        not: words,
        read: z.array(readingSchema).min(1),
        moments: z.enum(MOMENT_AREAS).optional(),
        order: z.number(),
    }),
    // a job names the domains it needs, in reading order
    job: z.strictObject({ id: words, when: words, parts: z.array(words).min(1).max(3), order: z.number() }),
} as const

/** The content of a truth's file: what every kind has, and the fields of its own kind. */
export type TruthDoc = z.infer<typeof plain> & Readonly<Record<string, unknown>>

/** One truth: its full id (unique in the tree), its file, and what the file says. */
export interface Truth {
    readonly area: TruthArea
    readonly kind: TruthKind
    /** The family that owns it; undefined for a truth of every grammar. */
    readonly family: string | undefined
    /** The id everybody else names it by: `tone.by-ground`, `role.card`, `DNA-COMMON-...`, `core.look.button`. */
    readonly id: string
    /** Its file, relative to contexts/. */
    readonly file: string
    readonly lines: number
    readonly doc: TruthDoc
}

/** One fault of the tree: where, and what to write instead. */
export interface TruthFault {
    readonly file: string
    readonly detail: string
}

/** A page the generator writes: its path from contexts/, its title and the sentence under it. */
export interface ViewPage {
    readonly area: TruthArea
    readonly file: string
    readonly title: string
    readonly intro: string | undefined
}

const indexSchema = z.looseObject({
    schema: z.enum(["starci/grammar", "starci/update", "starci/brief"]),
    title: words.optional(),
    intro: words.optional(),
    grammars: wordList.optional(),
    kinds: z.record(z.string(), words).default({}),
    views: z.array(z.strictObject({ page: words, title: words, intro: words.optional() })).default([]),
})

/** The first page of the brief: its title and the sentence under it. */
export interface BriefHead {
    readonly title: string
    readonly intro: string | undefined
}

/** The truths of every tree: the Grammar's families, the pages, the truths and what is wrong with their files. */
export interface TruthTree {
    readonly families: readonly string[]
    /** What each folder of grammar/ holds, in the words of its index.yaml. */
    readonly kinds: Readonly<Record<string, string>>
    readonly pages: readonly ViewPage[]
    /** The head of contexts/brief/main.md; undefined where there is no brief. */
    readonly brief: BriefHead | undefined
    readonly truths: readonly Truth[]
    readonly faults: readonly TruthFault[]
}

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")

/** The families `index.yaml` of a grammar folder names; none where there is no such file. */
export const grammarFamilies = (grammar: string): readonly string[] => {
    const file = join(grammar, "index.yaml")
    if (!existsSync(file)) return []
    const parsed = indexSchema.safeParse(parse(read(file)))
    return parsed.success ? (parsed.data.grammars ?? []) : []
}

/** Where a file of update/ stands: a rule of the whole tree, or a moment of one part. */
const MOMENT_FILE = /^(?:contexts\/)?update\/(?:rule|(harness|grammar|app))\/([^/]+)\.yaml$/

/** Where a file of brief/ stands. */
const BRIEF_FILE = /^(?:contexts\/)?brief\/(part|job)\/([^/]+)\.yaml$/

/** Where a file of contexts/grammar stands: its kind, its family and its name. */
const TRUTH_FILE = /^(?:contexts\/)?grammar\/(?:(rule)\/[^/]+|(role|law|token|vendor)|([^/]+)\/(why|look|page|part))\/([^/]+)\.yaml$/

/** The full id the path of a truth gives it, `file` relative to contexts/ or to the harness root; undefined for a file that is no truth. */
export const truthIdOf = (file: string): string | undefined => {
    const moment = MOMENT_FILE.exec(file)
    if (moment !== null) return ["update", moment[1], moment[2]].filter((part) => part !== undefined).join(".")
    const brief = BRIEF_FILE.exec(file)
    if (brief !== null) return `brief.${brief[1] === "job" ? "job." : ""}${brief[2] ?? ""}`
    const match = TRUTH_FILE.exec(file)
    if (match === null) return undefined
    const [, rule, shared, family, kind, name = ""] = match
    if (rule !== undefined || shared === "law") return name
    if (shared !== undefined) return `${shared}.${name}`
    // a law of a family that the code cites keeps its short id
    return /^[A-Z][A-Z0-9]*-\d+$/.test(name) ? name : `${family ?? ""}.${kind ?? ""}.${name}`
}

/** The kinds whose files write their bare name as `id`: the folder says the rest. */
const BARE: ReadonlySet<TruthKind> = new Set<TruthKind>(["role", "token", "vendor"])

/** The id a file writes for itself. */
const writtenId = (kind: TruthKind, id: string): string => (BARE.has(kind) ? id.slice(id.indexOf(".") + 1) : id)

const yamlUnder = (dir: string): string[] =>
    existsSync(dir)
        ? readdirSync(dir, { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
              .map((entry) => join(entry.parentPath, entry.name))
              .sort((left, right) => left.localeCompare(right, "en"))
        : []

const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

const firstLine = (error: unknown): string => (error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error))

/** Reads one file as the truth its place says it is, or gives its fault. */
const readTruth = (path: string, place: Pick<Truth, "area" | "kind" | "family" | "file">): Truth | TruthFault => {
    const { file, kind } = place
    const id = truthIdOf(file)
    if (id === undefined) return { file, detail: "lies in no folder of a truth: grammar/ holds rule/<topic>/, role/, law/, token/, vendor/ and <family>/{why,look,page,part}/, update/ holds rule/, harness/, grammar/ and app/, brief/ holds part/ and job/, each one level deep" }
    const text = read(path)
    let raw: unknown
    try {
        raw = parse(text)
    } catch (error: unknown) {
        return { file, detail: `is not YAML: ${firstLine(error)}` }
    }
    const result = SCHEMAS[kind].safeParse(raw)
    if (!result.success) return { file, detail: issues(result.error) }
    const doc: TruthDoc = result.data
    if (doc.id !== writtenId(kind, id)) return { file, detail: `says id ${doc.id}; its folder and name say ${writtenId(kind, id)}` }
    return { ...place, id, lines: text.trimEnd().split("\n").length, doc }
}

/** The index of a tree, its fault, or undefined where the tree is not there. */
const readIndex = (knowledge: string, area: TruthArea): z.infer<typeof indexSchema> | TruthFault | undefined => {
    const file = join(knowledge, area, "index.yaml")
    if (!existsSync(file)) return undefined
    const index = indexSchema.safeParse(parse(read(file)))
    if (index.success && index.data.schema === `starci/${area}`) return index.data
    return { file: `${area}/index.yaml`, detail: index.success ? `schema must be starci/${area}` : issues(index.error) }
}

/** One folder of a tree and the kind of truth it holds. */
interface TruthFolder {
    readonly dir: string
    readonly kind: TruthKind
    readonly family?: string
}

const foldersOf = (area: TruthArea, families: readonly string[]): readonly TruthFolder[] => {
    if (area === "brief") return [{ dir: "part", kind: "domain" }, { dir: "job", kind: "job" }]
    if (area === "update") return [{ dir: "rule", kind: "rule" }, ...MOMENT_AREAS.map((dir) => ({ dir, kind: "moment" as const }))]
    return [...SHARED_KINDS.map((kind) => ({ dir: kind, kind })), ...families.flatMap((family) => FAMILY_KINDS.map((kind) => ({ dir: `${family}/${kind}`, kind, family })))]
}

/** Reads every truth of `knowledge` (contexts/). A file that is not its form is a fault and is left out. */
export const readTruthTree = (knowledge: string): TruthTree => {
    const truths: Truth[] = []
    const faults: TruthFault[] = []
    const pages: ViewPage[] = []
    let families: readonly string[] = []
    let kinds: Readonly<Record<string, string>> = {}
    let brief: BriefHead | undefined
    for (const area of TRUTH_AREAS) {
        const index = readIndex(knowledge, area)
        if (index === undefined) continue
        if ("detail" in index && typeof index.detail === "string") {
            faults.push({ file: `${area}/index.yaml`, detail: index.detail })
            continue
        }
        const held = index as z.infer<typeof indexSchema>
        if (area === "grammar") {
            families = held.grammars ?? []
            kinds = held.kinds
        }
        if (area === "brief") brief = { title: held.title ?? "Where to read", intro: held.intro }
        pages.push(...held.views.map(({ page, title, intro }) => ({ area, file: posix.join(area, page), title, intro })))
        for (const { dir, kind, family } of foldersOf(area, held.grammars ?? []))
            for (const path of yamlUnder(join(knowledge, area, dir))) {
                const found = readTruth(path, { area, kind, family, file: relative(knowledge, path).replaceAll("\\", "/") })
                if ("detail" in found) faults.push(found)
                else truths.push(found)
            }
    }
    return { families, kinds, pages, brief, truths, faults }
}
