import { existsSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { EVERY_GRAMMAR, MOMENT_AREAS, SHARED_KINDS, TRUTH_AREAS, truthIdOf } from "../../shared/truth-tree.js"
import type { TruthTree, Truth, TruthFault } from "../../shared/truth-tree.js"
import { placesOf } from "./truth-views.js"

/**
 * Judges the truths of contexts/grammar and contexts/update: one file holds one truth, and nobody writes it a second time. A page of those folders that the
 * generator does not write, a file that is not its form, a question asked or answered twice, a file too long for one truth and a
 * reference that names nothing are each one finding. Pure over the disk.
 */

/** What is wrong, by kind; anatomy-gate.ts gives each its code. */
export interface TruthFinding extends TruthFault {
    readonly kind: "truth-form" | "truth-twice" | "truth-long" | "truth-see" | "page-by-hand" | "look-pair"
}

/** The most lines of one truth; a role, a vendor component and a model page hold a table of data. */
const MAX_LINES = 40
/** A moment is a list of steps. */
const MOMENT_LINES = 60
const LONG_KINDS: ReadonlySet<string> = new Set(["role", "vendor", "page"])
/** Two answers that share this part of the shorter one's word runs say the same. */
const SAME_SHARE = 0.6
const RUN = 5
const MIN_RUNS = 8

const finding = (kind: TruthFinding["kind"], file: string, detail: string): TruthFinding => ({ kind, file, detail })

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) ?? []

/** Who a truth holds for: every grammar, or one family (a law or a family folder names it). */
const scopeOf = (truth: Truth, families: readonly string[]): string => {
    if (truth.family !== undefined) return truth.family
    const said = truth.doc.scope
    return said !== undefined && families.includes(said) ? said : EVERY_GRAMMAR
}

/** Whether two truths can say one thing twice: both hold in one grammar. */
const meet = (left: string, right: string): boolean => left === right || left === EVERY_GRAMMAR || right === EVERY_GRAMMAR

const answerOf = (truth: Truth): string => [truth.doc.answer, ...(truth.doc.rows ?? []).flatMap((row) => [row.when, row.then]), truth.doc.law].filter((text) => typeof text === "string").join(" ")

const runsOf = (text: string): ReadonlySet<string> => {
    const words = wordsOf(text)
    return new Set(words.slice(0, Math.max(0, words.length - RUN + 1)).map((_, at) => words.slice(at, at + RUN).join(" ")))
}

const formFindings = (tree: TruthTree): TruthFinding[] =>
    tree.truths.flatMap((truth) => {
        const { doc, file, kind } = truth
        const out: TruthFinding[] = []
        const say = (detail: string): void => void out.push(finding("truth-form", file, detail))
        if (doc.ask === undefined && kind !== "role" && kind !== "law") say("has no `ask`: a truth answers one question, so write it")
        if (doc.ask !== undefined && (doc.ask.match(/\?/g)?.length !== 1 || !doc.ask.trim().endsWith("?"))) say(`asks "${doc.ask}": one question with one question mark at its end; a second question is a second file`)
        const answers = kind === "rule" || kind === "why" || kind === "look" || kind === "part"
        if (answers && doc.answer === undefined && doc.rows === undefined) say("answers nothing: write `answer`, `rows` or both")
        if (truth.family !== undefined && doc.scope !== truth.family) say(`says scope ${doc.scope ?? "nothing"}; it lies in the folder of ${truth.family}`)
        if (kind === "rule" && truth.area === "grammar" && doc.scope !== EVERY_GRAMMAR && !tree.families.includes(doc.scope ?? "")) say(`says scope ${doc.scope ?? "nothing"}: write "${EVERY_GRAMMAR}" or one of ${tree.families.join(", ")}`)
        if (kind === "law" && doc.scope !== "common" && !tree.families.includes(doc.scope ?? "")) say(`says scope ${doc.scope ?? "nothing"}: write common or one of ${tree.families.join(", ")}`)
        if (/\]\([^)]*\)/.test(JSON.stringify(doc))) say("holds a Markdown link: name a truth by its id in backticks, any other page under `see`")
        for (const place of placesOf(truth, tree)) {
            if (typeof place === "string") say(place)
            else if (place.under === place.heading) say(`stands under its own heading ${place.heading}`)
        }
        return out
    })

/** The pages truths stand on that no index names, so nobody ever sees them. */
const unwrittenPages = (tree: TruthTree): TruthFinding[] => {
    const known = new Set(tree.pages.map((page) => page.file))
    const lost = new Map<string, Truth[]>()
    for (const truth of tree.truths) for (const place of placesOf(truth, tree)) if (typeof place !== "string" && !known.has(place.page)) lost.set(place.page, [...(lost.get(place.page) ?? []), truth])
    return [...lost].map(([page, truths]) => {
        const area = truths[0]?.area ?? "grammar"
        return finding("truth-form", `${area}/index.yaml`, `names no page ${page.slice(area.length + 1)} under \`views\`, on which ${String(truths.length)} truth(s) stand (${truths.slice(0, 3).map((truth) => truth.id).join(", ")}): add { page, title, intro } once its hand-written text is gone, or correct their \`view\``)
    })
}

const capOf = (truth: Truth): number => (truth.kind === "moment" ? MOMENT_LINES : MAX_LINES)

const longFindings = (tree: TruthTree): TruthFinding[] =>
    tree.truths
        .filter((truth) => !LONG_KINDS.has(truth.kind) && truth.lines > capOf(truth))
        .map((truth) => finding("truth-long", truth.file, `has ${String(truth.lines)} lines and a ${truth.kind} has at most ${String(capOf(truth))}: it answers more than one question, so split it`))

/** A question asked twice, and an answer given twice, inside what one grammar reads. The pair of look files two families hold is one question by design. */
const twiceFindings = (tree: TruthTree): TruthFinding[] => {
    const seen = tree.truths.map((truth) => ({ truth, scope: scopeOf(truth, tree.families), ask: truth.doc.ask === undefined ? "" : wordsOf(truth.doc.ask).join(" "), runs: runsOf(answerOf(truth)) }))
    return seen.flatMap((own, at) =>
        seen.slice(0, at).flatMap((other) => {
            if (!meet(own.scope, other.scope)) return []
            if (own.ask !== "" && own.ask === other.ask) return [finding("truth-twice", own.truth.file, `asks what ${other.truth.file} asks: keep one file and name its id, ${other.truth.id}`)]
            const least = Math.min(own.runs.size, other.runs.size)
            if (least < MIN_RUNS) return []
            const [small, large] = own.runs.size <= other.runs.size ? [own.runs, other.runs] : [other.runs, own.runs]
            const shared = [...small].filter((run) => large.has(run)).length
            return shared / least < SAME_SHARE ? [] : [finding("truth-twice", own.truth.file, `answers in the words of ${other.truth.file}: say it once and name its id, ${other.truth.id}`)]
        }),
    )
}

const DNA_ID = /^DNA-[A-Z0-9-]+$/

/** `see` names a truth or an anchor of the tree; `held` names a law only when that law exists. */
const seeFindings = (tree: TruthTree, resolves: (anchor: string) => boolean): TruthFinding[] => {
    const ids = new Set(tree.truths.map((truth) => truth.id))
    return tree.truths.flatMap((truth) => {
        const lost = (truth.doc.see ?? []).filter((id) => !ids.has(id) && !resolves(id))
        const laws = (truth.doc.held ?? []).filter((id) => DNA_ID.test(id) && !ids.has(id))
        return [
            ...lost.map((id) => finding("truth-see", truth.file, `see names ${id}, which is no truth and no anchor \`starci contexts anchor\` knows`)),
            ...laws.map((id) => finding("truth-see", truth.file, `held names ${id}, and law/ has no such file`)),
            ...((truth.doc.see ?? []).includes(truth.id) ? [finding("truth-see", truth.file, "see names itself")] : []),
        ]
    })
}

/** The look files of the first family and of each other: the same names, each with the same question under the same heading. */
const lookFindings = (tree: TruthTree): TruthFinding[] => {
    const [first, ...others] = tree.families.map((family) => ({ family, looks: new Map(tree.truths.filter((truth) => truth.family === family && truth.kind === "look").map((truth) => [truth.id.slice(`${family}.look.`.length), truth])) }))
    if (first === undefined) return []
    const headingOf = (truth: Truth): string => placesOf(truth, tree).map((place) => (typeof place === "string" ? "" : place.heading)).join(", ")
    return others.flatMap(({ family, looks }) => [
        ...[...first.looks].filter(([name]) => !looks.has(name)).map(([name, truth]) => finding("look-pair", truth.file, `has no pair grammar/${family}/look/${name}.yaml: every family says how it draws each thing`)),
        ...[...looks].filter(([name]) => !first.looks.has(name)).map(([name, truth]) => finding("look-pair", truth.file, `has no pair grammar/${first.family}/look/${name}.yaml: every family says how it draws each thing`)),
        ...[...looks].flatMap(([name, truth]) => {
            const pair = first.looks.get(name)
            if (pair === undefined || (pair.doc.ask === truth.doc.ask && headingOf(pair) === headingOf(truth))) return []
            return [finding("look-pair", truth.file, `asks or stands otherwise than ${pair.file}: the pair keeps one \`ask\` and one heading, only the answer differs`)]
        }),
    ])
}

/** The files of a tree that are neither a truth, a choice nor a page of the generator. */
const strayFindings = (knowledge: string, area: (typeof TRUTH_AREAS)[number], tree: TruthTree, generated: ReadonlySet<string>): TruthFinding[] => {
    if (!existsSync(join(knowledge, area, "index.yaml"))) return []
    const files = readdirSync(join(knowledge, area), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.(?:md|ya?ml)$/.test(entry.name))
        .map((entry) => relative(knowledge, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    const folders = new Set<string>(area === "grammar" ? [...SHARED_KINDS, ...tree.families] : ["rule", ...MOMENT_AREAS])
    return files.flatMap((file) => {
        if (file === `${area}/index.yaml` || generated.has(file) || tree.families.some((family) => file.startsWith(`grammar/${family}/pick/`))) return []
        if (file.endsWith(".md")) return [finding("page-by-hand", file, `is written by hand: a page of contexts/${area} is a view of its truths, so write each truth as a yaml file, name the page under \`views\` of ${area}/index.yaml, then run \`starci contexts anatomy --execute\``)]
        // a file in the folder of a kind but too deep is a fault of the reader already
        return folders.has(file.split("/")[1] ?? "") && (truthIdOf(file) !== undefined || tree.faults.some((fault) => fault.file === file)) ? [] : [finding("truth-form", file, "lies in no folder of a truth, so nobody reads it")]
    })
}

/** Everything wrong with the truths under `knowledge` (contexts/). `generated` names the files the generator writes, relative to it; `resolves` says whether an anchor exists. */
export const judgeTruths = (knowledge: string, tree: TruthTree, generated: ReadonlySet<string>, resolves: (anchor: string) => boolean): TruthFinding[] => {
    return [
        ...tree.faults.map((fault) => finding("truth-form", fault.file, fault.detail)),
        ...formFindings(tree),
        ...unwrittenPages(tree),
        ...longFindings(tree),
        ...twiceFindings(tree),
        ...seeFindings(tree, resolves),
        ...lookFindings(tree),
        ...TRUTH_AREAS.flatMap((area) => strayFindings(knowledge, area, tree, generated)),
    ]
}
