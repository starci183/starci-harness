import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { choiceIds, isDottedId } from "../../core/contexts/anchors-parse.js"

/**
 * The pick files, which lead a request for a screen to the component that answers it: `contexts/ui/pick/<job>/<name>.yaml` owns one choice
 * (its question, its rows, each a situation), `<name>` being the choice id without `.choose`; `contexts/grammar/<family>/pick/<job>/<name>.yaml`
 * holds the rows one Grammar family answers itself (`answers: <choice id>`), or a whole choice only that family has (`id`). This module reads
 * them and says what is wrong with them; one family's view of them is pick.ts, its index pick-index.ts. They suggest, they never refuse app code: the
 * check is of the harness's own files.
 */

const WHEN_CHARS = 140
const HOW_CHARS = 200

/** `use` of a row whose answer is no component (then `how` says what is done instead), and of one each family answers in its own file. */
export const NO_COMPONENT = "none"
export const BY_GRAMMAR = "by-grammar"

const words = z.string().trim().min(1)

/** What one family draws a situation with. */
const answerFields = {
    use: z.string().regex(/^(?:none|by-grammar|[A-Z][A-Za-z0-9]*)$/, { message: "use is ONE exported component, `none` or `by-grammar`: the variant and the partner go in `how`" }),
    how: words.max(HOW_CHARS).optional(),
    not: z.record(z.string(), words).optional(),
    // the lint, type or law that refuses the wrong one; a row without it is judgement
    check: words.optional(),
    story: words.optional(),
    why: words.optional(),
}

const VIETNAMESE_MARK = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i

const see = z.union([words, z.array(words).min(1)]).optional()

// A row that only leads on to another choice says `see` and no `use`.
const rowSchema = z.strictObject({
    row: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    when: words.max(WHEN_CHARS),
    ...answerFields,
    use: answerFields.use.optional(),
    see,
}).refine((row) => row.use !== undefined || row.see !== undefined, { message: "a row names its component (`use`), or the choice that answers it (`see`)" })

const choiceSchema = z.strictObject({
    id: words,
    ask: words,
    // the choice in the words a Vietnamese request uses: the tree is English, and this is all a Vietnamese search finds it by
    vi: words.optional(),
    look: z.array(words).min(1),
    see,
    rows: z.array(rowSchema).min(1),
})

const familySchema = z.strictObject({
    answers: words,
    rows: z.array(z.strictObject({ row: words, ...answerFields, use: answerFields.use.refine((use) => use !== BY_GRAMMAR, { message: "a family answers for itself" }) })).min(1),
})

const jobsSchema = z.object({ jobs: z.array(z.object({ job: words, reader: words })).min(1) })

type PickRow = z.infer<typeof rowSchema>
type OwnRow = z.infer<typeof familySchema>["rows"][number]

/** One choice as its file holds it: in every family (`family` undefined), or in the one family that has the situation. */
export interface PickChoice {
    readonly id: string
    readonly job: string
    readonly file: string
    readonly family: string | undefined
    readonly ask: string
    readonly vi?: string | undefined
    readonly look: readonly string[]
    readonly see?: string | readonly string[] | undefined
    readonly rows: readonly PickRow[]
}

/** One fault of the pick files: where, and what to write instead. */
export interface PickFault {
    readonly file: string
    readonly detail: string
}

/** All pick files of a tree: the choices, what each family answers itself (by `<choice id>:<row>`), and the faults met on the way. */
export interface PickTree {
    readonly jobs: readonly { readonly job: string; readonly reader: string }[]
    readonly families: readonly string[]
    readonly choices: readonly PickChoice[]
    readonly answers: ReadonlyMap<string, ReadonlyMap<string, { readonly file: string; readonly row: OwnRow }>>
    readonly faults: readonly PickFault[]
}

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")

const filesUnder = (dir: string, name: RegExp): string[] =>
    existsSync(dir)
        ? readdirSync(dir, { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile() && name.test(entry.name))
              .map((entry) => join(entry.parentPath, entry.name))
              .sort((left, right) => left.localeCompare(right, "en"))
        : []

/** The place of a choice under a pick folder: `select.choose.role` of the job `choose` is `choose/select.role.yaml`. */
export const choicePath = (job: string, id: string): string => `${job}/${id.replace(".choose", "")}.yaml`

const familiesOf = (knowledge: string): string[] => {
    const file = join(knowledge, "grammar", "contract.yaml")
    if (!existsSync(file)) return []
    return z.object({ grammars: z.array(z.string()) }).parse(parse(read(file))).grammars
}

const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

/** What reading the pick files fills, and the jobs their folders are named after. */
interface PickSink {
    readonly jobs: PickTree["jobs"]
    readonly faults: PickFault[]
    readonly choices: PickChoice[]
    readonly answers: ReadonlyMap<string, Map<string, { file: string; row: OwnRow }>>
}

/** A pick file on disk: its name in a fault, its place under the folder read, and the family that folder is of. */
interface PickFile {
    readonly name: string
    readonly place: string
    readonly job: string
    readonly family: string | undefined
}

/** The parsed YAML of a file, or undefined with its fault when it is not YAML. */
const docOf = (path: string, name: string, faults: PickFault[]): { readonly doc: unknown } | undefined => {
    try {
        return { doc: parse(read(path)) }
    } catch (error: unknown) {
        faults.push({ file: name, detail: `is not YAML: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)}` })
        return undefined
    }
}

/** `doc` in the form of `schema`, or undefined with its fault. */
const formOf = <T>(schema: z.ZodType<T>, doc: unknown, name: string, faults: PickFault[]): T | undefined => {
    const result = schema.safeParse(doc)
    if (result.success) return result.data
    faults.push({ file: name, detail: issues(result.error) })
    return undefined
}

/** What is wrong with the id of a choice and with the place of its file. */
const placeFaults = (own: string, file: PickFile, jobs: PickTree["jobs"]): PickFault[] => {
    const out: PickFault[] = []
    if (!isDottedId(own) || !own.includes(".choose")) out.push({ file: file.name, detail: `${own} is no choice id (<thing>.choose.<what>)` })
    const known = jobs.length === 0 || jobs.some((one) => one.job === file.job)
    if (file.place !== choicePath(file.job, own) || !known) out.push({ file: file.name, detail: `holds ${own}, so it is <job>/${own.replace(".choose", "")}.yaml, its folder a job of index.yaml` })
    return out
}

/** Takes the rows a family answers itself; a row answered twice is a fault. */
const takeAnswers = (sink: PickSink, file: PickFile, answered: z.infer<typeof familySchema>): void => {
    const own = sink.answers.get(file.family ?? "")
    for (const row of answered.rows) {
        const ref = `${answered.answers}:${row.row}`
        if (own?.has(ref) === true) sink.faults.push({ file: file.name, detail: `answers ${ref} twice` })
        own?.set(ref, { file: file.name, row })
    }
}

/** Takes one pick file: the answers of a family (a file with `answers`), or a choice. */
const takeFile = (sink: PickSink, file: PickFile, doc: unknown): void => {
    if (file.family !== undefined && typeof doc === "object" && doc !== null && "answers" in doc) {
        const answered = formOf(familySchema, doc, file.name, sink.faults)
        if (answered === undefined) return
        sink.faults.push(...placeFaults(answered.answers, file, sink.jobs))
        takeAnswers(sink, file, answered)
        return
    }
    const choice = formOf(choiceSchema, doc, file.name, sink.faults)
    if (choice === undefined) return
    sink.faults.push(...placeFaults(choice.id, file, sink.jobs))
    sink.choices.push({ ...choice, job: file.job, file: file.name, family: file.family })
}

/** Reads every pick file under `knowledge` (the contexts folder). A file that is not its form is a fault and is left out; the rest still answers. */
export const readPicks = (knowledge: string): PickTree => {
    const families = familiesOf(knowledge)
    const indexFile = join(knowledge, "ui", "pick", "index.yaml")
    const jobs = existsSync(indexFile) ? jobsSchema.parse(parse(read(indexFile))).jobs : []
    const sink: PickSink = { jobs, faults: [], choices: [], answers: new Map(families.map((family) => [family, new Map<string, { file: string; row: OwnRow }>()])) }
    const load = (root: string, family: string | undefined): void => {
        for (const path of filesUnder(root, /\.ya?ml$/).filter((one) => one !== indexFile)) {
            const place = relative(root, path).replaceAll("\\", "/")
            const file: PickFile = { name: `contexts/${relative(knowledge, path).replaceAll("\\", "/")}`, place, job: place.split("/")[0] ?? "", family }
            const held = docOf(path, file.name, sink.faults)
            if (held !== undefined) takeFile(sink, file, held.doc)
        }
    }
    load(join(knowledge, "ui", "pick"), undefined)
    for (const family of families) load(join(knowledge, "grammar", family, "pick"), family)
    return { jobs, families, choices: sink.choices, answers: sink.answers, faults: sink.faults }
}

/** Follows the export statements of a source entry; the components (capitalised, not types) it gives. `local` names what is declared, not re-exported. */
const exportsOf = (entry: string, seen = new Set<string>()): Set<string> => {
    const names = new Set<string>()
    const file = [entry, entry.replace(/\.js$/, ".ts"), entry.replace(/\.js$/, ".tsx")].find((one) => /\.tsx?$/.test(one) && existsSync(one))
    if (file === undefined || seen.has(file)) return names
    seen.add(file)
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
    const component = (name: string): boolean => /^[A-Z][A-Za-z0-9]*$/.test(name) && /[a-z]/.test(name)
    for (const match of text.matchAll(/export\s+\{([^}]*)\}/g))
        for (const item of (match[1] ?? "").split(",").map((one) => one.trim()).filter((one) => !one.startsWith("type "))) {
            const name = item.split(" as ").at(-1)?.trim() ?? ""
            if (component(name)) names.add(name)
        }
    for (const match of text.matchAll(/export\s+(?:const|function|class)\s+(\w+)/g)) if (component(match[1] ?? "")) names.add(match[1] ?? "")
    for (const match of text.matchAll(/export\s+\*\s+from\s+["'](\.[^"']+)["']/g)) for (const name of exportsOf(join(file, "..", match[1] ?? ""), seen)) names.add(name)
    return names
}

/** The names the README of a family says it does not have: the left column of its table "Only here, and not here". */
const refusedByReadme = (knowledge: string, family: string): string[] => {
    const file = join(knowledge, "grammar", family, "README.md")
    if (!existsSync(file)) return []
    const section = read(file).split(/^## /m).find((part) => part.startsWith("Only here, and not here")) ?? ""
    return section.split("\n").filter((line) => line.startsWith("| `")).flatMap((line) => [...(line.split("|")[1] ?? "").matchAll(/`(\w+)`/g)].map((match) => match[1] ?? ""))
}

/** The components each family may answer with, read from the Grammar's source beside `contexts/`; undefined where there is none (an installed CLI). */
export const familyComponents = (knowledge: string, families: readonly string[]): ReadonlyMap<string, ReadonlySet<string>> | undefined => {
    const src = join(knowledge, "..", "packages", "grammar", "src")
    if (!existsSync(src)) return undefined
    const ext = join(src, "core", "ext")
    const entries = existsSync(ext) ? readdirSync(ext, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && /^index\.tsx?$/.test(entry.name)).map((entry) => join(entry.parentPath, entry.name)) : []
    const shared = [join(src, "common", "index.js"), join(src, "common", "index.ts"), ...entries].flatMap((entry) => [...exportsOf(entry)])
    return new Map(
        families.map((family) => {
            const names = new Set([...shared, ...exportsOf(join(src, family, "index.js"))])
            const absent = join(src, family, "absent.ts")
            const gone = existsSync(absent) ? [...read(absent).matchAll(/export const (\w+) = notHere/g)].map((match) => match[1] ?? "") : []
            for (const name of [...gone, ...refusedByReadme(knowledge, family)]) names.delete(name)
            return [family, names]
        }),
    )
}

/** What is wrong with the rows of one choice, on its own. */
const choiceFaults = (choice: PickChoice): string[] => {
    const out: string[] = []
    const names = choice.rows.map((row) => row.row)
    if (choice.vi === undefined || !VIETNAMESE_MARK.test(choice.vi)) out.push("needs `vi`: one line of what a person asks for here, in Vietnamese with its marks")
    for (const name of new Set(names.filter((one, at) => names.indexOf(one) !== at))) out.push(`has two rows ${name}`)
    for (const row of choice.rows) {
        if (row.use === NO_COMPONENT && row.how === undefined && row.see === undefined) out.push(`${row.row}: no component, so \`how\` says what is done instead`)
    }
    return out
}

/** What the references and the components of a pick tree are judged against. */
interface PickJudge {
    readonly tree: PickTree
    /** Whether a `see` names a choice, a row or a choice inside one component. */
    readonly known: (see: string) => boolean
    /** Whether a family has the component a row uses. */
    readonly allowed: (family: string, use: string) => boolean
}

/** What is wrong with the answer of one family to one row of a choice. */
const answerFaults = (judge: PickJudge, choice: PickChoice, row: PickRow, family: string): PickFault[] => {
    const ref = `${choice.id}:${row.row}`
    const own = judge.tree.answers.get(family)?.get(ref)
    if (row.use === undefined && own === undefined) return []
    const shared = row.use === BY_GRAMMAR ? undefined : row.use
    const use = own?.row.use ?? shared
    if (use === undefined) return [{ file: choice.file, detail: `${ref} has no answer in ${family}: write it in contexts/grammar/${family}/pick/${choicePath(choice.job, choice.id)}` }]
    const out: PickFault[] = []
    if (!judge.allowed(family, use)) out.push({ file: own?.file ?? choice.file, detail: `${ref} uses ${use}, which ${family} does not have: name one of its exported components, or write \`use: ${BY_GRAMMAR}\` and answer it in each family's file` })
    if (own !== undefined && own.row.why === undefined && shared !== undefined && judge.allowed(family, shared)) out.push({ file: own.file, detail: `${ref} answers otherwise than the shared row, which ${family} could follow: say why` })
    return out
}

/** What is wrong with one row of a choice: its references, and the answer of every family it is for. */
const rowFaults = (judge: PickJudge, choice: PickChoice, row: PickRow): PickFault[] => {
    const lost = [row.see ?? [], choice.see ?? []].flat().filter((see) => !judge.known(see))
    const out = lost.map((see): PickFault => ({ file: choice.file, detail: `${row.row}: see names ${see}, which no pick file and no page has` }))
    if (choice.family !== undefined && row.use === BY_GRAMMAR) out.push({ file: choice.file, detail: `${row.row}: a family's own situation names its component` })
    const families = choice.family === undefined ? judge.tree.families : [choice.family]
    return [...out, ...families.flatMap((family) => answerFaults(judge, choice, row, family))]
}

/** The choices two files own. */
const doubleFaults = (choices: readonly PickChoice[]): PickFault[] => {
    const files = new Map<string, string>()
    return choices.flatMap((choice) => {
        const other = files.get(choice.id)
        files.set(choice.id, choice.file)
        return other === undefined ? [] : [{ file: choice.file, detail: `${choice.id} is already owned by ${other}` }]
    })
}

/** Every fault of the pick files: their form, their ids, that each family answers every row once with a component it has, and their references. */
export const pickFaults = (knowledge: string): PickFault[] => {
    const tree = readPicks(knowledge)
    const components = familyComponents(knowledge, tree.families)
    // a `see` may also name a choice inside one component, which its page owns
    const inner = new Set(filesUnder(knowledge, /\.md$/).flatMap((file) => choiceIds(read(file))))
    const refs = new Set(tree.choices.flatMap((choice) => [choice.id, ...choice.rows.map((row) => `${choice.id}:${row.row}`)]))
    const judge: PickJudge = {
        tree,
        known: (see) => refs.has(see) || inner.has(see),
        allowed: (family, use) => use === NO_COMPONENT || components === undefined || components.get(family)?.has(use) === true,
    }
    const ofChoices = tree.choices.flatMap((choice) => [...choiceFaults(choice).map((detail): PickFault => ({ file: choice.file, detail })), ...choice.rows.flatMap((row) => rowFaults(judge, choice, row))])
    const unasked = [...tree.answers.values()].flatMap((answers) => [...answers].filter(([ref]) => !refs.has(ref)).map(([ref, own]): PickFault => ({ file: own.file, detail: `answers ${ref}, which no pick file of contexts/ui has` })))
    return [...tree.faults, ...doubleFaults(tree.choices), ...ofChoices, ...unasked]
}
