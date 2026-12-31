import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { recordOf, SHAPE_FILE } from "@starci/hfs/runtime/scripts/hfs/shape-yaml.mjs"
import { Refusal } from "../../shared/errors.js"
import { captureGit, changedFiles, refExists, repositoryRoot } from "../../shared/git.js"
import { BY_GRAMMAR, NO_COMPONENT, readPicks } from "../../shared/pick-files.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { readTruthTree, rowKeys } from "../../shared/truth-tree.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/**
 * `starci check shape-pick`, run in an app: every part drawn by a shape record (contexts/media/shape/parts.yaml) names its component and the
 * choice and row it was made by, and both are read against the choices this CLI ships. A record the branch adds is written in English
 * (contexts/media/shape/language.yaml). Each shape of a block or a page names the part that leads, and a page the one thing only it has
 * (contexts/ui/think/leads.yaml, only-here.yaml). A record is read, never a render.
 */

/** The records stand beside their components under the front end (contexts/media/shape/record.yaml). */
const FRONT = "fe"
const TRUNK = "origin/dev"
/** The samples beside a record (contexts/media/shape/data.yaml). */
const DATA_FILE = "shape.json"
/** The `pick` of a part no row fits. */
const NO_ROW = "none"
/** Folders that hold no record of the app. */
const SKIPPED: ReadonlySet<string> = new Set(["node_modules", "dist", ".next"])
/** A part that is not drawn by its record. */
const NOT_DRAWN: ReadonlySet<unknown> = new Set(["omitted", "page"])
/** The shelves whose shapes name what leads; the first of them also names what only it has. */
const PAGE_SHELF = "/features/pages/"
const BLOCK_SHELF = "/components/blocks/"
/** How many of its foreign strings a finding quotes; the rest are counted. */
const QUOTED = 3
const PICK = /^([a-z0-9-]+\.choose\.[a-z0-9.-]+):([a-z0-9-]+)$/

/** A choice as a record may cite it: its rows, the one family that has it (none when every family does), and what a row draws in a family. */
interface Choice {
    readonly rows: readonly string[]
    readonly only: string | undefined
    readonly draws: (row: string, family: string) => string | undefined
}

/** Every choice of `knowledge`: the pick files, then the `*.choose.*` truths of ui/ and of a family, which name no component. */
const catalogOf = (knowledge: string): ReadonlyMap<string, Choice> => {
    const picks = readPicks(knowledge)
    const catalog = new Map<string, Choice>()
    for (const truth of readTruthTree(knowledge).truths) {
        if (!truth.short.includes(".choose.") || (truth.domain !== "ui" && truth.family === undefined)) continue
        catalog.set(truth.short, { rows: rowKeys(truth), only: truth.family, draws: () => undefined })
    }
    for (const choice of picks.choices) {
        const draws = (row: string, family: string): string | undefined => {
            const shared = choice.rows.find((one) => one.row === row)?.use
            const use = picks.answers.get(family)?.get(`${choice.id}:${row}`)?.row.use ?? shared
            return use === NO_COMPONENT || use === BY_GRAMMAR ? undefined : use
        }
        catalog.set(choice.id, { rows: choice.rows.map((row) => row.row), only: choice.family, draws })
    }
    return catalog
}

/** One part that is wrong: the record, the part, and what is wrong with what is expected. */
export interface ShapePickFinding {
    readonly file: string
    readonly part: string
    readonly says: string
}

/** What a run judged and found; `base` is null when every record was judged. */
export interface ShapePickReport {
    readonly base: string | null
    readonly judged: number
    readonly findings: readonly ShapePickFinding[]
}

const map = z.record(z.string(), z.unknown())
const filled = z.string().trim().min(1)

const mapOf = (value: unknown): Readonly<Record<string, unknown>> | undefined => map.safeParse(value).data

const isFilled = (value: unknown): value is string => filled.safeParse(value).success

/** What is wrong with one `pick` of a part, or undefined; its choice and row come back when both exist. */
const readPick = (one: unknown, catalog: ReadonlyMap<string, Choice>, family: string): { readonly says: string } | { readonly choice: Choice; readonly id: string; readonly row: string } => {
    const match = typeof one === "string" ? PICK.exec(one) : null
    if (match === null) return { says: `${String(one)} is not a choice and its row, such as tabs.choose.level:region` }
    const [, id = "", row = ""] = match
    const choice = catalog.get(id)
    if (choice === undefined) return { says: `${id} is no choice of contexts/: write the file name of its truth (contexts/ui/think/cite-choice.yaml)` }
    if (choice.only !== undefined && choice.only !== family) return { says: `${id} is a choice of ${choice.only} alone, and this app is ${family}: cite a choice ${family} has` }
    return choice.rows.includes(row) ? { choice, id, row } : { says: `${id} has no row ${row}; its rows: ${choice.rows.join(", ")}` }
}

/** What is wrong with a part that is drawn. */
const partFaults = (part: Readonly<Record<string, unknown>>, catalog: ReadonlyMap<string, Choice>, family: string): string[] => {
    const out: string[] = []
    const component = part.component
    if (!isFilled(component)) out.push("has no component: write the one Grammar component that draws it (contexts/media/shape/parts.yaml)")
    const pick = part.pick
    if (pick === undefined) return [...out, `has no pick: write the choice and row it was made by, or \`pick: ${NO_ROW}\` with a \`why\` (contexts/ui/think/cite-choice.yaml)`]
    if (pick === NO_ROW) return isFilled(part.why) ? out : [...out, `pick is ${NO_ROW} with no why: say why no row fits`]
    const picks: readonly unknown[] = Array.isArray(pick) ? pick : [pick]
    const read = picks.map((one) => readPick(one, catalog, family))
    out.push(...read.flatMap((one) => ("says" in one ? [one.says] : [])))
    const [only] = read
    if (read.length !== 1 || only === undefined || "says" in only || !isFilled(component) || isFilled(part.why)) return out
    const use = only.choice.draws(only.row, family)
    return use === undefined || use === component ? out : [...out, `is drawn with ${component}, and ${only.id}:${only.row} draws ${use}: say why, or draw it with ${use}`]
}

/** The parts of one record: its own, and those of each view under the view's name. Undefined when the record holds neither. */
const partsOf = (record: Readonly<Record<string, unknown>> | undefined): readonly (readonly [string, unknown])[] | undefined => {
    const own = mapOf(record?.parts)
    const views = Object.entries(mapOf(record?.views) ?? {})
    if (own === undefined && views.length === 0) return undefined
    return [...Object.entries(own ?? {}), ...views.flatMap(([view, held]) => Object.entries(mapOf(mapOf(held)?.parts) ?? {}).map(([part, value]) => [`${view}/${part}`, value] as const))]
}

/** The shapes of a record and of its views that do not say what leads, or name a part they do not have. */
const leadFaults = (record: Readonly<Record<string, unknown>> | undefined): (readonly [string, string])[] => {
    const held = [["", record] as const, ...Object.entries(mapOf(record?.views) ?? {}).map(([view, value]) => [`${view}/`, mapOf(value)] as const)]
    return held.flatMap(([under, one]) => Object.entries(mapOf(one?.shapes) ?? {}).flatMap(([id, value]): (readonly [string, string])[] => {
        const shape = mapOf(value)
        const has: readonly unknown[] = Array.isArray(shape?.has) ? shape.has : []
        if (!isFilled(shape?.leads)) return [[`${under}${id}`, "is a shape with no leads: name the part the reader must have after three seconds (contexts/ui/think/leads.yaml)"]]
        return has.includes(shape.leads) ? [] : [[`${under}${id}`, `is led by ${shape.leads}, which it does not have; its parts: ${has.join(", ")}`]]
    }))
}

/** What a page or a block does not say about the whole: what leads, and on a page what only it has. */
const wholeFaults = (file: string, record: Readonly<Record<string, unknown>> | undefined): ShapePickFinding[] => {
    const isPage = file.includes(PAGE_SHELF)
    if (!isPage && !file.includes(BLOCK_SHELF)) return []
    const own = isPage && !isFilled(record?.own) ? [["-", "is a page with no own: name the one thing no other page has, in a sentence (contexts/ui/think/only-here.yaml)"] as const] : []
    return [...own, ...leadFaults(record)].map(([part, says]) => ({ file, part, says }))
}

const recordFaults = (file: string, text: string, catalog: ReadonlyMap<string, Choice>, family: string): ShapePickFinding[] => {
    const record = mapOf(recordOf(text))
    const parts = partsOf(record)
    if (parts === undefined) return [{ file, part: "-", says: "is not a record with a map of parts (contexts/media/shape/record.yaml)" }]
    const drawn = parts.flatMap(([part, value]) => {
        const held = mapOf(value)
        if (held === undefined) return [{ file, part, says: "is not a map" }]
        return NOT_DRAWN.has(held.place) ? [] : partFaults(held, catalog, family).map((says) => ({ file, part, says }))
    })
    return [...drawn, ...wholeFaults(file, record)]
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

/** Judges the records of the app at `root` against the choices of `knowledge` (a contexts/ folder): the changed ones, or all of them. */
export const judgeShapePicks = async (root: string, knowledge: string, all: boolean): Promise<ShapePickReport> => {
    const { base, files } = all ? { base: null, files: allRecords(root) } : await changedRecords(root)
    if (files.length === 0) return { base, judged: 0, findings: [] }
    const family = familyOf(root)
    const catalog = catalogOf(knowledge)
    const fresh = base === null ? new Set<string>() : await newRecords(root, base, files)
    const findings = files.flatMap((file) => {
        const text = readFileSync(join(root, file), "utf8")
        return [...(fresh.has(file) ? newRecordFaults(root, file, text) : []), ...recordFaults(file, text, catalog, family)]
    })
    return { base, judged: files.length, findings }
}

/** `starci check shape-pick [--all]`, in an app. */
export const checkShapePickVerb = defineVerb({
    path: ["check", "shape-pick"],
    summary: "in an app: judge every part drawn by the records fe/**/shape.yaml the branch changed against origin/dev: it names its component and a choice and row that exist in contexts/, and another component than the row's says why; each shape of a block or a page names the part that leads, and a page the one thing only it has; a record the branch adds is in English, its samples too",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-shape-pick",
    flags: { all: { kind: "boolean", summary: "judge every record, not only the ones the branch changed" } },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        const report = await judgeShapePicks(root, join(runtimeRoot(), "contexts"), flags.all)
        const verdict = report.findings.length === 0 ? "green" : "red"
        const scope = report.base === null ? "every record" : `the records changed against ${TRUNK}`
        const none = report.judged === 0 && report.base !== null ? "; --all judges every record" : ""
        const message = [...report.findings.map((finding) => `${finding.file}: parts.${finding.part} ${finding.says}`), `${String(report.judged)} record(s) judged, ${scope}${none}`, `verdict: ${verdict}`].join("\n")
        return { data: { ...report, verdict }, message, exitCode: verdict === "green" ? 0 : 1 }
    },
})
