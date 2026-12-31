import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { recordOf, SHAPE_FILE } from "@starci/hfs/runtime/scripts/hfs/shape-yaml.mjs"
import { Refusal } from "../../shared/errors.js"
import { captureGit, changedFiles, refExists, repositoryRoot } from "../../shared/git.js"
import { componentsOf, findGrammar } from "../../shared/grammar-components.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/**
 * `starci check shape-pick`, run in an app: every part drawn by a shape record (contexts/media/shape/parts.yaml) names its component, one
 * the app's Grammar family exports, and may say why in plain words. A record the branch adds is written in English
 * (contexts/media/shape/language.yaml). A record is read, never a render.
 */

/** The records stand beside their components under the front end (contexts/media/shape/record.yaml). */
const FRONT = "fe"
const TRUNK = "origin/dev"
/** The samples beside a record (contexts/media/shape/data.yaml). */
const DATA_FILE = "shape.json"
/** Folders that hold no record of the app. */
const SKIPPED: ReadonlySet<string> = new Set(["node_modules", "dist", ".next"])
/** A part that is not drawn by its record. */
const NOT_DRAWN: ReadonlySet<unknown> = new Set(["omitted", "page"])
/** How many of its foreign strings a finding quotes; the rest are counted. */
const QUOTED = 3
/** One part that is wrong: the record, the part, and what is wrong with what is expected. */
export interface ShapePickFinding {
    readonly file: string
    readonly part: string
    readonly says: string
}

/** What a run judged and found; `base` is null when every record was judged. A notice is said and turns nothing red. */
export interface ShapePickReport {
    readonly base: string | null
    readonly judged: number
    readonly findings: readonly ShapePickFinding[]
    readonly notices: readonly string[]
}

const map = z.record(z.string(), z.unknown())
const filled = z.string().trim().min(1)

const mapOf = (value: unknown): Readonly<Record<string, unknown>> | undefined => map.safeParse(value).data

const isFilled = (value: unknown): value is string => filled.safeParse(value).success

/** What is wrong with a part that is drawn; `exported` is undefined where no Grammar is installed to say. */
const partFaults = (part: Readonly<Record<string, unknown>>, exported: ReadonlySet<string> | undefined, family: string): string[] => {
    const component = part.component
    if (!isFilled(component)) return ["has no component: write the one Grammar component that draws it (contexts/media/shape/parts.yaml)"]
    return exported === undefined || exported.has(component) ? [] : [`is drawn with ${component}, which @starci/grammar/${family} does not export: \`starci contexts components\` lists what it does`]
}

/** The parts of one record: its own, and those of each view under the view's name. Undefined when the record holds neither. */
const partsOf = (record: Readonly<Record<string, unknown>> | undefined): readonly (readonly [string, unknown])[] | undefined => {
    const own = mapOf(record?.parts)
    const views = Object.entries(mapOf(record?.views) ?? {})
    if (own === undefined && views.length === 0) return undefined
    return [...Object.entries(own ?? {}), ...views.flatMap(([view, held]) => Object.entries(mapOf(mapOf(held)?.parts) ?? {}).map(([part, value]) => [`${view}/${part}`, value] as const))]
}

/** One drawn part of the records read: what is wrong with it, and whether it still carries a `pick`. */
const recordFaults = (file: string, text: string, exported: ReadonlySet<string> | undefined, family: string): { readonly findings: readonly ShapePickFinding[]; readonly picks: number } => {
    const parts = partsOf(mapOf(recordOf(text)))
    if (parts === undefined) return { findings: [{ file, part: "-", says: "is not a record with a map of parts (contexts/media/shape/record.yaml)" }], picks: 0 }
    let picks = 0
    const findings = parts.flatMap(([part, value]) => {
        const held = mapOf(value)
        if (held === undefined) return [{ file, part, says: "is not a map" }]
        if (NOT_DRAWN.has(held.place)) return []
        if (held.pick !== undefined) picks += 1
        return partFaults(held, exported, family).map((says) => ({ file, part, says }))
    })
    return { findings, picks }
}

/** Every text of a record, the names of its parts and shapes included; a comment is none. */
const textsOf = (value: unknown): string[] => {
    if (typeof value === "string") return [value]
    if (Array.isArray(value)) return value.flatMap(textsOf)
    return Object.entries(mapOf(value) ?? {}).flatMap(([key, held]) => [key, ...textsOf(held)])
}

/** Whether a text holds a letter no English word is written with. */
const isForeign = (text: string): boolean => /[^\p{ASCII}]/u.test(text.replace(/\P{L}/gu, ""))

/** The one finding of a file of a new record, its samples being one, that is not in English. */
const languageFaults = (file: string, held: unknown): ShapePickFinding[] => {
    const foreign = textsOf(held).filter(isForeign)
    if (foreign.length === 0) return []
    const more = foreign.length > QUOTED ? ` and ${String(foreign.length - QUOTED)} more` : ""
    const quoted = foreign.slice(0, QUOTED).map((one) => `"${one}"`).join(", ")
    return [{ file, part: "-", says: `is new and not in English: ${quoted}${more}. Write every text of it in English, and name a control by what it does; the app's own labels come from its message catalog (contexts/media/shape/language.yaml)` }]
}

/** What the samples beside a record hold; nothing when there are none, or when they are no JSON, which the form check says. */
const samplesOf = (path: string): unknown => {
    if (!existsSync(path)) return undefined
    try {
        return JSON.parse(readFileSync(path, "utf8"))
    } catch {
        return undefined
    }
}

/** What is not in English in a new record and in its samples. */
const newRecordFaults = (root: string, file: string, text: string): ShapePickFinding[] => {
    const samples = file.slice(0, -SHAPE_FILE.length) + DATA_FILE
    return [...languageFaults(file, recordOf(text)), ...languageFaults(samples, samplesOf(join(root, samples)))]
}

const declaration = z.object({ sides: z.object({ fe: z.object({ grammar: filled }) }) })

/** The Grammar family the app declares; a record cannot be judged without it. */
const familyOf = (root: string): string => {
    const file = join(root, "hfs.json")
    const held = existsSync(file) ? declaration.safeParse(JSON.parse(readFileSync(file, "utf8"))).data : undefined
    if (held === undefined) throw new Refusal("SHAPE_PICK_NO_FAMILY", `${file} names no sides.fe.grammar, the family the parts are drawn in: run it in the app that holds the records`)
    return held.sides.fe.grammar
}

/** Every record under `dir` of `root`, installed packages and build output left out. */
const recordsUnder = (root: string, dir: string): string[] => {
    const at = join(root, dir)
    if (!existsSync(at)) return []
    return readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : recordsUnder(root, `${dir}/${entry.name}`)
        return entry.name === SHAPE_FILE ? [`${dir}/${entry.name}`] : []
    })
}

const allRecords = (root: string): string[] => recordsUnder(root, FRONT).sort((left, right) => left.localeCompare(right, "en"))

/** The records the branch changed since it forked from origin/dev, uncommitted and untracked ones included, and the commit they are compared with. */
const changedRecords = async (root: string): Promise<{ readonly base: string; readonly files: string[] }> => {
    const fork = (await refExists(root, TRUNK)) ? await captureGit(["merge-base", "HEAD", TRUNK], root) : undefined
    if (fork?.exitCode !== 0) throw new Refusal("SHAPE_PICK_NO_BASE", `${root} has no ${TRUNK} to compare with: fetch it, or judge every record with --all`)
    const base = fork.stdout.trim()
    const files = (await changedFiles(root, base)).filter((file) => file.startsWith(`${FRONT}/`) && file.endsWith(`/${SHAPE_FILE}`) && existsSync(join(root, file)))
    return { base, files }
}

/** The title of a record, or undefined. */
const titleOf = (text: string): string | undefined => {
    const title = mapOf(recordOf(text))?.title
    return isFilled(title) ? title : undefined
}

/**
 * The records of `files` the base does not have: none stands at the path there, and none of its title anywhere, since a record that only
 * moved to another folder is an old one.
 */
const newRecords = async (root: string, base: string, files: readonly string[]): Promise<ReadonlySet<string>> => {
    // git grep exits 1 when nothing matches: a base without a record has no title.
    const held = await captureGit(["grep", "-E", "^title:", base, "--", `*${SHAPE_FILE}`], root)
    if (held.exitCode !== 0 && held.exitCode !== 1) throw new Refusal("SHAPE_PICK_NO_BASE", `the records of ${base} cannot be read: ${held.stderr.trim()}`)
    const paths = new Set<string>()
    const titles = new Set<string>()
    for (const line of held.stdout.split(/\r?\n/u)) {
        const match = /^[^:]+:(.+?):(title:.*)$/u.exec(line)
        if (match === null) continue
        paths.add(match[1] ?? "")
        const title = titleOf(match[2] ?? "")
        if (title !== undefined) titles.add(title)
    }
    return new Set(files.filter((file) => {
        const title = titleOf(readFileSync(join(root, file), "utf8"))
        return !paths.has(file) && (title === undefined || !titles.has(title))
    }))
}

/** What the app's Grammar family exports, or undefined where no Grammar is installed. */
const exportedBy = (root: string, family: string): ReadonlySet<string> | undefined => {
    const place = findGrammar(root)
    return place === undefined ? undefined : new Set(componentsOf(place, family).map((one) => one.name))
}

/** Judges the records of the app at `root`: the changed ones, or all of them. */
export const judgeShapePicks = async (root: string, all: boolean): Promise<ShapePickReport> => {
    const { base, files } = all ? { base: null, files: allRecords(root) } : await changedRecords(root)
    if (files.length === 0) return { base, judged: 0, findings: [], notices: [] }
    const family = familyOf(root)
    const exported = exportedBy(root, family)
    const fresh = base === null ? new Set<string>() : await newRecords(root, base, files)
    const read = files.map((file) => {
        const text = readFileSync(join(root, file), "utf8")
        const parts = recordFaults(file, text, exported, family)
        return { picks: parts.picks, findings: [...(fresh.has(file) ? newRecordFaults(root, file, text) : []), ...parts.findings] }
    })
    const picks = read.reduce((sum, one) => sum + one.picks, 0)
    const notices = [
        ...(picks === 0 ? [] : [`${String(picks)} part(s) still carry \`pick\`, which nothing reads: the component's own line says when to use it, and \`why\` says it in plain words`]),
        ...(exported === undefined ? ["no @starci/grammar is installed here, so no component name was checked"] : []),
    ]
    return { base, judged: files.length, findings: read.flatMap((one) => one.findings), notices }
}

/** `starci check shape-pick [--all]`, in an app. */
export const checkShapePickVerb = defineVerb({
    path: ["check", "shape-pick"],
    summary: "in an app: judge every part drawn by the records fe/**/shape.yaml the branch changed against origin/dev: it names its component, one the app's Grammar exports; a record the branch adds is in English, its samples too",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-shape-pick",
    flags: { all: { kind: "boolean", summary: "judge every record, not only the ones the branch changed" } },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        const report = await judgeShapePicks(root, flags.all)
        const verdict = report.findings.length === 0 ? "green" : "red"
        const scope = report.base === null ? "every record" : `the records changed against ${TRUNK}`
        const none = report.judged === 0 && report.base !== null ? "; --all judges every record" : ""
        const message = [...report.findings.map((finding) => `${finding.file}: parts.${finding.part} ${finding.says}`), ...report.notices.map((notice) => `notice: ${notice}`), `${String(report.judged)} record(s) judged, ${scope}${none}`, `verdict: ${verdict}`].join("\n")
        return { data: { ...report, verdict }, message, exitCode: verdict === "green" ? 0 : 1 }
    },
})
