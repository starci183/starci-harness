import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { choiceIds, isDottedId } from "./anchors-parse.js"
import { gapsOf, meet, sameFacts } from "./pick-facts.js"
import type { FactRule } from "./pick-facts.js"

/**
 * The pick files, which lead a request for a screen to the component that answers it: `contexts/ui/pick/<job>/<name>.yaml` owns one choice
 * (its question, its rows, each a situation), `<name>` being the choice id without `.choose`; `contexts/grammars/<family>/pick/<job>/<name>.yaml`
 * holds the rows one Grammar family answers itself (`answers: <choice id>`), or a whole choice only that family has (`id`). This module reads
 * them and says what is wrong with them; what they answer is pick.ts. They suggest, they never refuse app code: the check is of the harness's own files.
 */

const WHEN_CHARS = 140
const HOW_CHARS = 200
const CODE_LINES = 6

/** `use` of a row whose answer is no component (then `how` says what is done instead), and of one each family answers in its own file. */
export const NO_COMPONENT = "none"
export const BY_GRAMMAR = "by-grammar"

const words = z.string().trim().min(1)
const fact = z.union([z.number(), z.string(), z.boolean(), z.tuple([z.number().nullable(), z.number().nullable()])])
// What a row asks of the counted facts; a list where one of several counts is enough (four options, or a long name).
const factRule = z.record(z.string().regex(/^[a-z][a-zA-Z]*$/), fact)
const facts = z.record(z.string().regex(/^[a-z][a-zA-Z]*$/), z.union([z.number(), z.string(), z.boolean()]))
const code = z.string().refine((text) => text.trimEnd().split("\n").length <= CODE_LINES, { message: `code is longer than ${String(CODE_LINES)} lines` })

/** What one family draws a situation with. */
const answerFields = {
    use: z.string().regex(/^(?:none|by-grammar|[A-Z][A-Za-z0-9]*)$/, { message: "use is ONE exported component, `none` or `by-grammar`: the variant and the partner go in `how`" }),
    how: words.max(HOW_CHARS).optional(),
    not: z.record(z.string(), words).optional(),
    code: code.optional(),
    check: words.optional(),
    story: words.optional(),
    why: words.optional(),
}

const see = z.union([words, z.array(words).min(1)]).optional()

// A row that only leads on to another choice says `see` and no `use`.
const rowSchema = z.strictObject({
    row: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    when: words.max(WHEN_CHARS),
    if: z.union([factRule, z.array(factRule).min(1)]).optional(),
    say: z.array(words).min(2).max(4),
    ...answerFields,
    use: answerFields.use.optional(),
    see,
}).refine((row) => row.use !== undefined || row.see !== undefined, { message: "a row names its component (`use`), or the choice that answers it (`see`)" })

const caseSchema = z.strictObject({ say: words, facts: facts.optional(), is: words })

const choiceSchema = z.strictObject({
    id: words,
    ask: words,
    look: z.array(words).min(1),
    see,
    rows: z.array(rowSchema).min(1),
    cases: z.array(caseSchema).min(1),
})

const familySchema = z.strictObject({
    answers: words,
    rows: z.array(z.strictObject({ row: words, ...answerFields, use: answerFields.use.refine((use) => use !== BY_GRAMMAR, { message: "a family answers for itself" }) })).min(1),
})

const jobsSchema = z.object({ jobs: z.array(z.object({ job: words, reader: words })).min(1) })

export type PickRow = z.infer<typeof rowSchema>
export type PickCase = z.infer<typeof caseSchema>
type FamilyRow = z.infer<typeof familySchema>["rows"][number]

/** One choice as its file holds it: in every family (`family` undefined), or in the one family that has the situation. */
export interface PickChoice {
    readonly id: string
    readonly job: string
    readonly file: string
    readonly family: string | undefined
    readonly ask: string
    readonly look: readonly string[]
    readonly see?: string | readonly string[] | undefined
    readonly rows: readonly PickRow[]
    readonly cases: readonly PickCase[]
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
    readonly answers: ReadonlyMap<string, ReadonlyMap<string, { readonly file: string; readonly row: FamilyRow }>>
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
    const file = join(knowledge, "grammars", "contract.yaml")
    if (!existsSync(file)) return []
    return z.object({ grammars: z.array(z.string()) }).parse(parse(read(file))).grammars
}

const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

/** Reads every pick file under `knowledge` (the contexts folder). A file that is not its form is a fault and is left out; the rest still answers. */
export const readPicks = (knowledge: string): PickTree => {
    const faults: PickFault[] = []
    const choices: PickChoice[] = []
    const families = familiesOf(knowledge)
    const answers = new Map(families.map((family) => [family, new Map<string, { file: string; row: FamilyRow }>()]))
    const indexFile = join(knowledge, "ui", "pick", "index.yaml")
    const jobs = existsSync(indexFile) ? jobsSchema.parse(parse(read(indexFile))).jobs : []
    const parsed = <T>(name: string, schema: z.ZodType<T>, doc: unknown): T | undefined => {
        const result = schema.safeParse(doc)
        if (!result.success) faults.push({ file: name, detail: issues(result.error) })
        return result.success ? result.data : undefined
    }
    const load = (root: string, family: string | undefined): void => {
        for (const file of filesUnder(root, /\.ya?ml$/)) {
            if (file === indexFile) continue
            const name = `contexts/${relative(knowledge, file).replaceAll("\\", "/")}`
            const place = relative(root, file).replaceAll("\\", "/")
            const job = place.split("/")[0] ?? ""
            let doc: unknown
            try {
                doc = parse(read(file))
            } catch (error: unknown) {
                faults.push({ file: name, detail: `is not YAML: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)}` })
                continue
            }
            const shared = family !== undefined && typeof doc === "object" && doc !== null && "answers" in doc
            const id = shared ? parsed(name, familySchema, doc) : parsed(name, choiceSchema, doc)
            if (id === undefined) continue
            const own = "answers" in id ? id.answers : id.id
            if (!isDottedId(own) || !own.includes(".choose")) faults.push({ file: name, detail: `${own} is no choice id (<thing>.choose.<what>)` })
            if (place !== choicePath(job, own) || (jobs.length > 0 && !jobs.some((one) => one.job === job))) faults.push({ file: name, detail: `holds ${own}, so it is <job>/${own.replace(".choose", "")}.yaml, its folder a job of index.yaml` })
            if ("answers" in id) for (const row of id.rows) {
                const ref = `${own}:${row.row}`
                if (answers.get(family ?? "")?.has(ref) === true) faults.push({ file: name, detail: `answers ${ref} twice` })
                answers.get(family ?? "")?.set(ref, { file: name, row })
            }
            else choices.push({ ...id, job, file: name, family })
        }
    }
    load(join(knowledge, "ui", "pick"), undefined)
    for (const family of families) load(join(knowledge, "grammars", family, "pick"), family)
    return { jobs, families, choices, answers, faults }
}

/** Follows the export statements of a source entry; the components (capitalised, not types) it gives. `local` names what is declared, not re-exported. */
const exportsOf = (entry: string, seen = new Set<string>()): Set<string> => {
    const names = new Set<string>()
    const file = [entry, entry.replace(/\.js$/, ".ts"), entry.replace(/\.js$/, ".tsx")].find((one) => /\.tsx?$/.test(one) && existsSync(one))
    if (file === undefined || seen.has(file)) return names
    seen.add(file)
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
    const component = (name: string): boolean => /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(name)
    for (const match of text.matchAll(/export\s+\{([^}]*)\}/g))
        for (const item of (match[1] ?? "").split(",").map((one) => one.trim()).filter((one) => !one.startsWith("type "))) {
            const name = item.split(/\s+as\s+/).at(-1) ?? ""
            if (component(name)) names.add(name)
        }
    for (const match of text.matchAll(/export\s+(?:const|function|class)\s+(\w+)/g)) if (component(match[1] ?? "")) names.add(match[1] ?? "")
    for (const match of text.matchAll(/export\s+\*\s+from\s+["'](\.[^"']+)["']/g)) for (const name of exportsOf(join(file, "..", match[1] ?? ""), seen)) names.add(name)
    return names
}

/** The names the README of a family says it does not have: the left column of its table "Only here, and not here". */
const refusedByReadme = (knowledge: string, family: string): string[] => {
    const file = join(knowledge, "grammars", family, "README.md")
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

/** The counts a row asks for: none, one, or several of which one is enough. */
export const rulesOf = (row: PickRow): readonly FactRule[] => [row.if ?? []].flat()

const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i

/** What is wrong with the rows and cases of one choice, on its own. */
const choiceFaults = (choice: PickChoice): string[] => {
    const out: string[] = []
    const names = choice.rows.map((row) => row.row)
    for (const name of new Set(names.filter((one, at) => names.indexOf(one) !== at))) out.push(`has two rows ${name}`)
    for (const row of choice.rows) {
        if (!row.say.some((say) => VIETNAMESE.test(say)) || row.say.every((say) => VIETNAMESE.test(say))) out.push(`${row.row}: say needs one phrase in Vietnamese with its marks and one in English`)
        if (row.use === NO_COMPONENT && row.how === undefined && row.see === undefined) out.push(`${row.row}: no component, so \`how\` says what is done instead`)
        if (row.use !== undefined && row.use !== BY_GRAMMAR && row.check === undefined) out.push(`${row.row}: needs check, the lint, type or law that refuses the wrong one, or \`judgement\``)
        if (!choice.cases.some((one) => one.is === row.row)) out.push(`no case leads to ${row.row}`)
    }
    const counted = choice.rows.filter((row) => row.if !== undefined)
    for (const [at, left] of counted.entries()) for (const right of counted.slice(at + 1)) if (rulesOf(left).some((mine) => rulesOf(right).some((theirs) => meet(mine, theirs)))) out.push(`${left.row} and ${right.row} both match one set of facts`)
    out.push(...gapsOf(counted.flatMap(rulesOf)))
    for (const one of choice.cases) {
        if (!names.includes(one.is)) out.push(`the case "${one.say}" leads to ${one.is}, which is no row`)
        else if (one.facts !== undefined) {
            const given = one.facts
            const led = counted.filter((row) => rulesOf(row).some((rule) => sameFacts(rule, given))).map((row) => row.row)
            if (led[0] !== one.is) out.push(`the facts of the case "${one.say}" lead to ${led[0] ?? "no row"}, not to ${one.is}`)
        }
    }
    return out
}

/** Every fault of the pick files: their form, their ids, that each family answers every row once with a component it has, their references and their counted rows. */
export const pickFaults = (knowledge: string): PickFault[] => {
    const tree = readPicks(knowledge)
    const faults = [...tree.faults]
    const components = familyComponents(knowledge, tree.families)
    const files = new Map<string, string>()
    // a `see` may also name a choice inside one component, which its page owns
    const inner = new Set(filesUnder(knowledge, /\.md$/).flatMap((file) => choiceIds(read(file))))
    const refs = new Set<string>()
    for (const choice of tree.choices) {
        const other = files.get(choice.id)
        if (other !== undefined) faults.push({ file: choice.file, detail: `${choice.id} is already owned by ${other}` })
        files.set(choice.id, choice.file)
        for (const ref of [choice.id, ...choice.rows.map((row) => `${choice.id}:${row.row}`)]) refs.add(ref)
    }
    const allowed = (family: string, use: string | undefined): boolean => use === undefined || use === NO_COMPONENT || components === undefined || components.get(family)?.has(use) === true
    for (const choice of tree.choices) {
        for (const detail of choiceFaults(choice)) faults.push({ file: choice.file, detail })
        for (const row of choice.rows) {
            const ref = `${choice.id}:${row.row}`
            for (const see of [row.see ?? [], choice.see ?? []].flat()) if (!refs.has(see) && !inner.has(see)) faults.push({ file: choice.file, detail: `${row.row}: see names ${see}, which no pick file and no page has` })
            if (choice.family !== undefined && row.use === BY_GRAMMAR) faults.push({ file: choice.file, detail: `${row.row}: a family's own situation names its component` })
            for (const family of choice.family === undefined ? tree.families : [choice.family]) {
                const own = tree.answers.get(family)?.get(ref)
                if (row.use === undefined && own === undefined) continue
                const use = own?.row.use ?? (row.use === BY_GRAMMAR ? undefined : row.use)
                if (use === undefined) faults.push({ file: choice.file, detail: `${ref} has no answer in ${family}: write it in contexts/grammars/${family}/pick/${choicePath(choice.job, choice.id)}` })
                else if (!allowed(family, use)) faults.push({ file: own?.file ?? choice.file, detail: `${ref} uses ${use}, which ${family} does not have: name one of its exported components, or write \`use: ${BY_GRAMMAR}\` and answer it in each family's file` })
                if (own !== undefined && row.use !== undefined && row.use !== BY_GRAMMAR && allowed(family, row.use) && own.row.why === undefined) faults.push({ file: own.file, detail: `${ref} answers otherwise than the shared row, which ${family} could follow: say why` })
                if (own !== undefined && row.use === BY_GRAMMAR && own.row.check === undefined) faults.push({ file: own.file, detail: `${ref} needs check` })
            }
        }
    }
    for (const answers of tree.answers.values()) for (const [ref, own] of answers) if (!refs.has(ref)) faults.push({ file: own.file, detail: `answers ${ref}, which no pick file of contexts/ui has` })
    return faults
}
