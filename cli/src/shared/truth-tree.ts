import { existsSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { z } from "zod"
import type { FormFault } from "./yaml-form.js"
import { issues, readForm, readText, wordList, words, yamlUnder } from "./yaml-form.js"

/**
 * The one reader of the truths of `contexts/`: a truth is one yaml file that answers one question, and its name is its path without
 * `contexts/` and `.yaml` (`code/be/error/catch`). Who shows the truths (command/contexts/truth-index.ts), who judges them
 * (command/contexts/truth-gate.ts), the DNA gate, the corpus and the edit hook read them here.
 *
 *   <domain>/about.yaml              what the domain is about and what not; a folder below it may have one with its line for the index
 *   <domain>/<folders>/<name>.yaml   one truth: a question, and `answer`, `rows`, `do` or `data`
 *   grammar/                         rule/<topic>/  role/  law/<DNA-ID>  token/  vendor/  <family>/dna.yaml and <family>/{why,look,models,part,creative,taste,kit}/, whose `data` code reads
 *   <any>/pick/                      the choices between components, in the form of shared/pick-files.ts
 */

/** The folders of contexts/ that answer something; index/ answers nothing. */
export const DOMAINS = ["every-task", "creative", "ui", "grammar", "code", "project", "hfs", "media", "lane", "package", "release", "machine", "harness", "update"] as const
export type Domain = (typeof DOMAINS)[number]

/** The folders of grammar/ every family shares, and the folders one family holds: each is the kind of its truths. Beside its folders a family has its `dna.yaml`, of the kind `dna`. */
const SHARED_KINDS = ["rule", "role", "law", "token", "vendor"] as const
const FAMILY_KINDS = ["why", "look", "models", "part", "creative", "taste", "kit"] as const
/** A `moment` is a truth that says what to do, a `choice` a file of a pick/ folder; a `rule` is any other truth outside the Grammar. */
export type TruthKind = (typeof SHARED_KINDS)[number] | (typeof FAMILY_KINDS)[number] | "dna" | "moment" | "choice"

/** The role a law names for what every grammar mounts. */
export const ROOT_ROLE = "root"

/**
 * What kind of thing a folder holds, in the order the index shows them: a `law` binds and goes into `strict`, a `model` is an example to begin from,
 * `creative` says how to make what is left free and goes into `zone`.
 */
export const FOLDER_TYPES = ["law", "model", "creative"] as const
export type FolderType = (typeof FOLDER_TYPES)[number]

/** The steps of a procedure: a list, or a list for each part of it. */
const steps = z.array(z.union([words, z.strictObject({ part: words, steps: wordList })])).min(1)

/** One row as code holds it: `outcome` is what the file calls `then`; `row` is the key it is cited by from outside (`<name>:<row>`). */
const heldRow = z.strictObject({ row: words.optional(), when: words, outcome: words })

// A row says `then` in the file alone: an object of code with that key could be taken for a promise (command/check/dna.ts does the same).
const row = z.preprocess((input, context) => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return input
    if ("outcome" in input) {
        context.addIssue({ code: "unrecognized_keys", keys: ["outcome"] })
        return z.NEVER
    }
    const { then: outcome, ...said } = input as Readonly<Record<string, unknown>>
    const read = words.safeParse(outcome)
    if (!read.success) {
        context.addIssue({ code: "custom", path: ["then"], message: read.error.issues.map((issue) => issue.message).join("; ") })
        return z.NEVER
    }
    return { ...said, outcome: read.data }
}, heldRow)

/** The form of every truth: `answer` may stand before `rows`, `do` or `data`, and `never` closes any of them. The gate holds what a schema cannot say: one question, one way to answer. */
const truth = z.strictObject({
    ask: words,
    answer: words.optional(),
    rows: z.array(row).min(1).optional(),
    do: steps.optional(),
    never: wordList.optional(),
    data: z.unknown().optional(),
    why: words.optional(),
    held: wordList.optional(),
    see: wordList.optional(),
    // the files a change to which has to know this truth, as globs from the root; `edits`: words of which one stands in the edited text
    paths: wordList.optional(),
    edits: wordList.optional(),
})
/** What a truth says; only a family's answers to a shared choice ask nothing. */
export type TruthDoc = Omit<z.infer<typeof truth>, "ask"> & { readonly ask?: string | undefined }

/** A choice of a pick/ folder, as far as an index shows it; pick-files.ts holds its form. A family's answers to a shared choice ask nothing. */
const choice = z.looseObject({ ask: words.optional(), see: z.union([wordList, words.transform((one) => [one])]).optional() })

const override = z.strictObject({ kind: z.enum(["slot", "style", "default", "role"]), target: words, reason: words, rule: words.optional(), status: z.literal("proposed").optional() })
const wrapper = z.strictObject({ file: words, wraps: z.array(words), delegates: z.record(z.string(), wordList).optional(), overrides: z.array(override).min(1).optional() })
const picture = z.union([z.strictObject({ says: words.optional(), file: words }), z.strictObject({ says: words.optional(), "390": words, "1440": words })])

/** What code reads of a truth of the Grammar, by its kind. */
const DATA = {
    role: z.strictObject({
        title: words,
        renderers: wordList,
        variants: z.record(z.string(), z.strictObject({ chosenBy: words })).optional(),
        states: wordList.optional(),
        grammarMayChange: wordList.optional(),
    }),
    // the measure is the DNA gate's (command/check/dna-rules.ts), which reads its fields
    law: z.strictObject({ role: z.union([words, wordList]), measure: z.record(z.string(), z.unknown()), owner: words, followUp: words.optional() }),
    token: z.strictObject({ setBy: z.enum(["app", "family", "common"]).optional(), tokens: wordList }),
    vendor: z.strictObject({ component: words.optional(), ships: words.optional(), keep: wordList.optional(), mayChange: wordList.optional(), wrappers: z.array(wrapper).min(1).optional() }),
    models: z.strictObject({
        title: words.optional(),
        job: words.optional(),
        screen: words.optional(),
        pictures: z.array(picture).min(1).optional(),
        code: wordList.optional(),
        regions: z.array(z.strictObject({ region: words, place: words, why: words })).min(1).optional(),
    }),
    // one picture the owner spoke of (grammar/<family>/taste): what was said, and why
    taste: z.strictObject({ picture: words, verdict: z.enum(["yes", "no"]), words, reason: words }),
} as const

/** The kinds code cannot do without: a page, a token or a vendor truth may also say something in words. */
const MUST_HAVE_DATA: ReadonlySet<TruthKind> = new Set(["role", "law", "taste"])

export type RoleData = z.infer<(typeof DATA)["role"]>
export type LawData = z.infer<(typeof DATA)["law"]>
export type TokenData = z.infer<(typeof DATA)["token"]>
export type VendorData = z.infer<(typeof DATA)["vendor"]>

/**
 * The head of a folder: `holds` is its line in the index, `not` what a reader looks for here and finds elsewhere. `slots` and `files` tie a
 * topic of code/ to hfs/slot/; `families` names the families of the Grammar, each a folder of it. `type` is one of `FOLDER_TYPES`, which the folders
 * below inherit; the truth gate judges its value.
 */
const about = z.strictObject({
    holds: words,
    type: words.optional(),
    not: words.optional(),
    slots: wordList.optional(),
    files: z.array(z.looseObject({ slot: words.optional() })).optional(),
    families: wordList.optional(),
})
export type About = z.infer<typeof about>

/** One truth: its name, its file, and what the file says. */
export interface Truth {
    readonly domain: Domain
    readonly kind: TruthKind
    /** The grammar family that owns it; undefined for a truth of every grammar and outside the Grammar. */
    readonly family: string | undefined
    /** Its path from contexts/ without `.yaml`: what a truth, a skill or a message names it by. */
    readonly name: string
    /** Its file name without `.yaml`: what a lint or a measurement prints for a law, a rule of hfs or a choice. */
    readonly short: string
    /** Its file, relative to contexts/. */
    readonly file: string
    readonly lines: number
    readonly doc: TruthDoc
}

/** The truths of every domain, the heads of their folders, and what is wrong with their files. */
export interface TruthTree {
    readonly families: readonly string[]
    /** The head of each folder that has one, by its path from contexts/. */
    readonly abouts: ReadonlyMap<string, About>
    readonly truths: readonly Truth[]
    readonly faults: readonly FormFault[]
}

/** The type of a folder of contexts/: its own, else that of the nearest folder above that says one. */
export const typeOf = (abouts: TruthTree["abouts"], folder: string): string | undefined => {
    for (let at = folder; at !== "."; at = posix.dirname(at)) {
        const type = abouts.get(at)?.type
        if (type !== undefined) return type
    }
    return undefined
}

/** The families of the Grammar, as `<grammar>/about.yaml` names them; none where there is no such file. */
export const grammarFamilies = (grammar: string): readonly string[] => {
    const file = join(grammar, "about.yaml")
    if (!existsSync(file)) return []
    const read = readForm(readText(file), about)
    return "fault" in read ? [] : (read.data.families ?? [])
}

/** Every file of contexts/ that is yaml and no truth, since code reads it whole and it holds many. */
const MACHINE_DATA: ReadonlySet<string> = new Set(["package/stack/pins.yaml"])

/** Where a truth of the Grammar stands: its kind, or its family and kind. */
const GRAMMAR_FILE = new RegExp(`^grammar/(?:(?:(${SHARED_KINDS.join("|")})|([^/]+)/(${FAMILY_KINDS.join("|")}))/(?:[^/]+/)?[^/]+|([^/]+)/(dna))\\.yaml$`)

const isPick = (file: string): boolean => /^(?:ui|grammar\/[^/]+)\/pick\//.test(file)

/** Whether a reader needs this file, by its path and its text; parsing is what costs, so who needs few says which. */
export type Wants = (file: string, text: string) => boolean

/** What the readers of the folders fill in together. */
interface Gathered {
    readonly knowledge: string
    readonly wants: Wants
    families: readonly string[]
    readonly abouts: Map<string, About>
    readonly truths: Truth[]
    readonly faults: FormFault[]
}

/** Reads one file and hands on what it says, or keeps its fault. */
const take = <T>(into: Gathered, file: string, schema: z.ZodType<T>, use: (data: T, lines: number) => void): void => {
    const text = readText(join(into.knowledge, file))
    if (!into.wants(file, text)) return
    const read = readForm(text, schema)
    if ("fault" in read) into.faults.push({ file, detail: read.fault })
    else use(read.data, read.lines)
}

/** What a truth is by its place alone; undefined for a file of the Grammar in no folder of it. */
const placeOf = (file: string, domain: Domain, families: readonly string[]): { readonly kind: TruthKind; readonly family: string | undefined } | undefined => {
    if (isPick(file)) return { kind: "choice", family: domain === "grammar" ? file.split("/")[1] : undefined }
    if (domain !== "grammar") return { kind: "rule", family: undefined }
    const [whole, shared, held, own, thinking, dna] = GRAMMAR_FILE.exec(file) ?? []
    const family = held ?? thinking
    if (whole === undefined || (family !== undefined && !families.includes(family))) return undefined
    return { kind: (shared ?? own ?? dna) as TruthKind, family }
}

const hasData = (kind: TruthKind): kind is keyof typeof DATA => kind in DATA

/** Reads one yaml file of a domain by its place. */
const takeFile = (into: Gathered, domain: Domain, file: string): void => {
    if (MACHINE_DATA.has(file)) return
    if (posix.basename(file) === "about.yaml") {
        take(into, file, about, (head) => void into.abouts.set(posix.dirname(file), head))
        return
    }
    const place = placeOf(file, domain, into.families)
    if (place === undefined) {
        into.faults.push({ file, detail: `lies in no folder of the Grammar: it holds ${SHARED_KINDS.join("/, ")}/ and <family>/dna.yaml and <family>/{${FAMILY_KINDS.join(",")},pick}/` })
        return
    }
    const name = file.replace(/\.yaml$/, "")
    take(into, file, place.kind === "choice" ? (choice as z.ZodType<TruthDoc>) : truth, (doc, lines) => {
        const wanted = hasData(place.kind) && (doc.data !== undefined || MUST_HAVE_DATA.has(place.kind))
        const data = wanted && hasData(place.kind) ? DATA[place.kind].safeParse(doc.data) : undefined
        if (data?.success === false) into.faults.push({ file, detail: `data: ${issues(data.error)}` })
        else into.truths.push({ domain, ...place, kind: doc.do === undefined ? place.kind : "moment", name, short: posix.basename(name), file, lines, doc })
    })
}

/** Reads every truth of `knowledge` (contexts/) that `wants` takes, else all of them. A file that is not its form is a fault and is left out. */
export const readTruthTree = (knowledge: string, wants: Wants = () => true): TruthTree => {
    const into: Gathered = { knowledge, wants, families: grammarFamilies(join(knowledge, "grammar")), abouts: new Map(), truths: [], faults: [] }
    const filesOf = (folder: string): string[] => yamlUnder(join(knowledge, folder)).map((path) => relative(knowledge, path).replaceAll("\\", "/"))
    for (const domain of DOMAINS) for (const file of filesOf(domain)) takeFile(into, domain, file)
    return into
}

/** The file names a lint, a measurement or an app names alone: a measured law or a choice (`select.choose.role`). */
const PRINTED = /^(?:DNA-.+|[\w-]+\.choose\.[\w.-]+)$/

/** Every name a truth answers to: its path and its file name where that is named alone. A family's answer to a shared choice leaves the name to the choice. */
export const namesOf = (truth: Truth): readonly string[] => {
    const alone = PRINTED.test(truth.short) && truth.doc.ask !== undefined
    return [truth.name, ...(alone ? [truth.short] : [])]
}

/** The rows of a truth that can be cited from outside, each by its key. */
export const rowKeys = (truth: Truth): readonly string[] => (truth.doc.rows ?? []).flatMap(({ row }) => (row === undefined ? [] : [row]))
