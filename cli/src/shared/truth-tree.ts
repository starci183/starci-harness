import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { parse } from "yaml"
import { z } from "zod"

/**
 * The one reader of the truths of `contexts/`: a truth is one yaml file that answers one question, and its name is its path without
 * `contexts/` and `.yaml` (`code/be/error/catch`). Who shows the truths (command/contexts/truth-index.ts), who judges them
 * (command/contexts/truth-gate.ts), the DNA gate, the corpus and the edit hook read them here.
 *
 *   <domain>/about.yaml              what the domain is about and what not; a folder below it may have one with its line for the index
 *   <domain>/<folders>/<name>.yaml   one truth: a question, and `answer`, `rows`, `free`, `do` or `data`
 *   constraints/<job>.yaml           what must be known before anything of one job is made
 *   grammar/                         rule/<topic>/  role/  law/<DNA-ID>  token/  vendor/  <family>/{why,look,page,part}/, whose `data` code reads
 *   <any>/pick/                      the choices between components, in the form of command/contexts/pick-files.ts
 */

/** The folders of contexts/ that answer something; index/ and constraints/ answer nothing. */
export const DOMAINS = ["every-task", "ui", "grammar", "code", "project", "hfs", "media", "lane", "package", "release", "machine", "harness", "update"] as const
export type Domain = (typeof DOMAINS)[number]

/** The folders of grammar/ every family shares, and the folders one family holds: each is the kind of its truths. */
const SHARED_KINDS = ["rule", "role", "law", "token", "vendor"] as const
const FAMILY_KINDS = ["why", "look", "page", "part"] as const
/** A `moment` is a truth that says what to do, a `choice` a file of a pick/ folder; a `rule` is any other truth outside the Grammar. */
export type TruthKind = (typeof SHARED_KINDS)[number] | (typeof FAMILY_KINDS)[number] | "moment" | "choice"

/** The role a law names for what every grammar mounts. */
export const ROOT_ROLE = "root"

const words = z.string().trim().min(1)
const wordList = z.array(words).min(1)

/** What the maker of a thing chooses, and the bounds of the choice. */
const freedom = z.strictObject({ choose: words, within: z.union([words, wordList]) })

/** The steps of a procedure: a list, or a list for each part of it. */
const steps = z.array(z.union([words, z.strictObject({ part: words, steps: wordList })])).min(1)

/** The form of every truth: `answer` may stand before `rows`, `do` or `data`, and `never` closes any of them. The gate holds what a schema cannot say: one question, one way to answer. */
const truth = z.strictObject({
    ask: words,
    answer: words.optional(),
    // `row` is the key a row is cited by from outside (`<name>:<row>`)
    rows: z.array(z.strictObject({ row: words.optional(), when: words, then: words })).min(1).optional(),
    free: freedom.optional(),
    do: steps.optional(),
    never: wordList.optional(),
    data: z.unknown().optional(),
    why: words.optional(),
    held: wordList.optional(),
    see: wordList.optional(),
    // the files a change to which has to know this truth, as globs from the root; `edits`: words of which one stands in the edited text
    paths: wordList.optional(),
    edits: wordList.optional(),
    // the ids code and packages still cite it by
    code: z.union([words, wordList]).optional(),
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
    // the measure is the DNA gate's (core/quality/dna.ts), which reads its fields
    law: z.strictObject({ role: z.union([words, wordList]), measure: z.record(z.string(), z.unknown()), owner: words, followUp: words.optional() }),
    token: z.strictObject({ setBy: z.enum(["app", "family", "common"]).optional(), tokens: wordList }),
    vendor: z.strictObject({ component: words.optional(), ships: words.optional(), keep: wordList.optional(), mayChange: wordList.optional(), wrappers: z.array(wrapper).min(1).optional() }),
    page: z.strictObject({
        title: words.optional(),
        job: words.optional(),
        screen: words.optional(),
        pictures: z.array(picture).min(1).optional(),
        code: wordList.optional(),
        regions: z.array(z.strictObject({ region: words, place: words, why: words })).min(1).optional(),
    }),
} as const

/** The kinds code cannot do without: a page, a token or a vendor truth may also say something in words. */
const MUST_HAVE_DATA: ReadonlySet<TruthKind> = new Set(["role", "law"])

export type RoleData = z.infer<(typeof DATA)["role"]>
export type LawData = z.infer<(typeof DATA)["law"]>
export type TokenData = z.infer<(typeof DATA)["token"]>
export type VendorData = z.infer<(typeof DATA)["vendor"]>

/** What a job needs to know, where that is found (a domain or a folder of one), and what a missing answer does to the job. */
const constraint = z.strictObject({
    when: words,
    paths: wordList.optional(),
    needs: z.array(z.strictObject({ know: words, where: words, missing: z.enum(["stop", "leave"]) })).min(1),
})

/**
 * The head of a folder: `holds` is its line in the index, `not` what a reader looks for here and finds elsewhere. `slots` and `files` tie a
 * topic of code/ to hfs/slots.yaml; `families` names the families of the Grammar, each a folder of it.
 */
const about = z.strictObject({
    holds: words,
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

/** One file of constraints/: the job's name and what it needs. */
export interface Constraint extends z.infer<typeof constraint> {
    readonly job: string
    readonly file: string
    readonly lines: number
}

/** One fault of the tree: where, and what to write instead. */
export interface TruthFault {
    readonly file: string
    readonly detail: string
}

/** The truths of every domain, the heads of their folders, the constraints, and what is wrong with their files. */
export interface TruthTree {
    readonly families: readonly string[]
    /** The head of each folder that has one, by its path from contexts/. */
    readonly abouts: ReadonlyMap<string, About>
    readonly constraints: readonly Constraint[]
    readonly truths: readonly Truth[]
    readonly faults: readonly TruthFault[]
}

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")

/** The families of the Grammar, as `<grammar>/about.yaml` names them; none where there is no such file. */
export const grammarFamilies = (grammar: string): readonly string[] => {
    const file = join(grammar, "about.yaml")
    if (!existsSync(file)) return []
    const parsed = about.safeParse(parse(read(file)))
    return parsed.success ? (parsed.data.families ?? []) : []
}

/** Every file of contexts/ that is yaml and no truth, since code reads it whole and it holds many. */
const MACHINE_DATA: ReadonlySet<string> = new Set(["hfs/rules.yaml", "hfs/slots.yaml", "hfs/harness.yaml", "package/stack/pins.yaml"])

/** Where a truth of the Grammar stands: its kind, or its family and kind. */
const GRAMMAR_FILE = new RegExp(`^grammar/(?:(${SHARED_KINDS.join("|")})|([^/]+)/(${FAMILY_KINDS.join("|")}))/(?:[^/]+/)?[^/]+\\.yaml$`)

const isPick = (file: string): boolean => /^(?:ui|grammar\/[^/]+)\/pick\//.test(file)

const yamlUnder = (dir: string): string[] =>
    existsSync(dir)
        ? readdirSync(dir, { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
              .map((entry) => join(entry.parentPath, entry.name))
              .sort((left, right) => left.localeCompare(right, "en"))
        : []

const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

const firstLine = (error: unknown): string => (error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error))

/** Whether a reader needs this file, by its path and its text; parsing is what costs, so who needs few says which. */
export type Wants = (file: string, text: string) => boolean

/** What the readers of the folders fill in together. */
interface Gathered {
    readonly knowledge: string
    readonly wants: Wants
    families: readonly string[]
    readonly abouts: Map<string, About>
    readonly constraints: Constraint[]
    readonly truths: Truth[]
    readonly faults: TruthFault[]
}

/** Reads one file and hands on what it says, or keeps its fault. */
const take = <T>(into: Gathered, file: string, schema: z.ZodType<T>, use: (data: T, lines: number) => void): void => {
    const text = read(join(into.knowledge, file))
    if (!into.wants(file, text)) return
    let raw: unknown
    try {
        raw = parse(text)
    } catch (error: unknown) {
        into.faults.push({ file, detail: `is not YAML: ${firstLine(error)}` })
        return
    }
    const parsed = schema.safeParse(raw)
    if (parsed.success) use(parsed.data, text.trimEnd().split("\n").length)
    else into.faults.push({ file, detail: issues(parsed.error) })
}

/** What a truth is by its place alone; undefined for a file of the Grammar in no folder of it. */
const placeOf = (file: string, domain: Domain, families: readonly string[]): { readonly kind: TruthKind; readonly family: string | undefined } | undefined => {
    if (isPick(file)) return { kind: "choice", family: domain === "grammar" ? file.split("/")[1] : undefined }
    if (domain !== "grammar") return { kind: "rule", family: undefined }
    const [whole, shared, family, own] = GRAMMAR_FILE.exec(file) ?? []
    if (whole === undefined || (family !== undefined && !families.includes(family))) return undefined
    return { kind: (shared ?? own) as TruthKind, family }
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
        into.faults.push({ file, detail: `lies in no folder of the Grammar: it holds ${SHARED_KINDS.join("/, ")}/ and <family>/{${FAMILY_KINDS.join(",")},pick}/` })
        return
    }
    const name = file.replace(/\.yaml$/, "")
    take(into, file, place.kind === "choice" ? (choice as unknown as z.ZodType<TruthDoc>) : truth, (doc, lines) => {
        const wanted = hasData(place.kind) && (doc.data !== undefined || MUST_HAVE_DATA.has(place.kind))
        const data = wanted && hasData(place.kind) ? DATA[place.kind].safeParse(doc.data) : undefined
        if (data?.success === false) into.faults.push({ file, detail: `data: ${issues(data.error)}` })
        else into.truths.push({ domain, ...place, kind: doc.do === undefined ? place.kind : "moment", name, short: posix.basename(name), file, lines, doc })
    })
}

/** Reads every truth of `knowledge` (contexts/) that `wants` takes, else all of them. A file that is not its form is a fault and is left out. */
export const readTruthTree = (knowledge: string, wants: Wants = () => true): TruthTree => {
    const into: Gathered = { knowledge, wants, families: grammarFamilies(join(knowledge, "grammar")), abouts: new Map(), constraints: [], truths: [], faults: [] }
    const filesOf = (folder: string): string[] => yamlUnder(join(knowledge, folder)).map((path) => relative(knowledge, path).replaceAll("\\", "/"))
    for (const domain of DOMAINS) for (const file of filesOf(domain)) takeFile(into, domain, file)
    for (const file of filesOf("constraints")) take(into, file, constraint, (data, lines) => void into.constraints.push({ ...data, job: posix.basename(file, ".yaml"), file, lines }))
    return into
}

/** The file names a lint, a measurement or an app names alone: a measured law, a rule of hfs, a choice (`select.choose.role`). */
const PRINTED = /^(?:DNA-.+|R\d+|[\w-]+\.choose\.[\w.-]+)$/

/** Every name a truth answers to: its path, its file name where that is named alone, and the code it still carries. A family's answer to a shared choice leaves the name to the choice. */
export const namesOf = (truth: Truth): readonly string[] => {
    const alone = PRINTED.test(truth.short) && truth.doc.ask !== undefined
    return [truth.name, ...(alone ? [truth.short] : []), ...[truth.doc.code ?? []].flat()]
}

/** The rows of a truth that can be cited from outside, each by its key. */
export const rowKeys = (truth: Truth): readonly string[] => (truth.doc.rows ?? []).flatMap(({ row }) => (row === undefined ? [] : [row]))
