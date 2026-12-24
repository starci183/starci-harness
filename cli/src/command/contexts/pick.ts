import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { Refusal, UsageError } from "../../shared/errors.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { appRootOf } from "../../core/resources/memory-plan.js"
import { corpusRoot } from "../../core/contexts/anchors-verb.js"
import { NO_COMPONENT, readPicks } from "./pick-files.js"
import type { PickTree } from "./pick-files.js"
import { leadsTo, renderPickIndex } from "./pick-index.js"
import { familyChoices } from "./pick-choices.js"
import type { FamilyChoice, FamilyRow } from "./pick-choices.js"

/** The family a run answers for when nothing names one. */
const ASSUMED = "core"

const declared = z.object({ sides: z.object({ fe: z.object({ grammar: z.string().optional() }).optional() }).optional() })

/** The Grammar family the app at `cwd` declares (hfs.json `sides.fe.grammar`), undefined outside an app or when it declares none. */
const declaredFamily = (cwd: string): string | undefined => {
    const file = join(appRootOf(cwd), "hfs.json")
    if (!existsSync(file)) return undefined
    const read = declared.safeParse(JSON.parse(readFileSync(file, "utf8")))
    return read.success ? read.data.sides?.fe?.grammar : undefined
}

/** One line of the index, for a machine. */
interface IndexLine {
    readonly id: string
    readonly job: string
    readonly ask: string
    readonly leadsTo: readonly string[]
}

interface PickData {
    readonly grammar: string
    /** Where the family comes from: the flag, the app's hfs.json, or nothing named it. */
    readonly from: "flag" | "app" | "assumed"
    /** The index, with no id. */
    readonly choices?: readonly IndexLine[]
    /** The choice of an id, with the one row an `<id>:<row>` names. */
    readonly choice?: FamilyChoice
}

const drawnWith = (row: FamilyRow): string => {
    if (row.use === undefined) return "decided in another choice"
    return row.use === NO_COMPONENT ? "no component" : row.use
}

const rowLines = (row: FamilyRow): string[] => [
    `- ${row.row}: ${row.when}`,
    `  → ${drawnWith(row)}${row.how === undefined ? "" : `: ${row.how}`}`,
    ...Object.entries(row.not).map(([component, why]) => `  not ${component}: ${why}`),
    ...(row.why === undefined ? [] : [`  why: ${row.why}`]),
    ...(row.see.length === 0 ? [] : [`  see: ${row.see.join(", ")}`]),
    ...(row.story === undefined ? [] : [`  story: ${row.story}`]),
    ...(row.check === undefined ? [] : [`  check: ${row.check}`]),
]

const choiceLines = (choice: FamilyChoice, family: string): string[] => {
    const own = choice.rows.filter((row) => row.own)
    const shared = choice.rows.filter((row) => !row.own)
    return [
        choice.id,
        choice.ask,
        `Look at: ${choice.look.join(", ")}`,
        ...(choice.see.length === 0 ? [] : [`See: ${choice.see.join(", ")}`]),
        ...(own.length === 0 ? [] : ["", `Answered by ${family} itself:`, ...own.flatMap(rowLines)]),
        ...(shared.length === 0 ? [] : ["", ...(own.length === 0 ? [] : ["The same in every family:"]), ...shared.flatMap(rowLines)]),
        "",
        `from: ${choice.files.join(", ")}`,
    ]
}

const NEAR_SHOWN = 5

/** The choice an id names in one family, `<id>:<row>` keeping that row alone. An unknown id is refused with the ids that share its first part. */
const choiceOf = (tree: PickTree, family: string, ref: string): FamilyChoice => {
    const [id = "", row] = ref.trim().split(":")
    const choices = familyChoices(tree, family)
    const found = choices.find((choice) => choice.id === id)
    if (found === undefined) {
        const elsewhere = tree.choices.find((choice) => choice.id === id)?.family
        if (elsewhere !== undefined) throw new Refusal("PICK_UNKNOWN", `${id} is a choice of ${elsewhere} alone, not of ${family}; \`--grammar ${elsewhere}\` prints it`)
        const near = choices.filter((choice) => choice.id.split(".")[0] === id.split(".")[0]).map((choice) => choice.id)
        const hint = near.length === 0 ? "" : `; near: ${near.slice(0, NEAR_SHOWN).join(", ")}`
        throw new Refusal("PICK_UNKNOWN", `no choice "${id}" in ${family}${hint}; it takes a choice id, never the words of a request: \`starci contexts pick\` prints every choice with its question`)
    }
    if (row === undefined) return found
    const rows = found.rows.filter((one) => one.row === row)
    if (rows.length === 0) throw new Refusal("PICK_UNKNOWN", `${id} has no row "${row}"; its rows: ${found.rows.map((one) => one.row).join(", ")}`)
    return { ...found, rows }
}

/**
 * `starci contexts pick`: the index of every choice between components one Grammar family has (the app's, `--grammar`, or the one it says it
 * assumed), as `contexts/grammars/<family>/pick.md` holds it; `starci contexts pick <id>` prints one choice, the family's own answers first. It
 * never guesses a choice from the words of a request, and nothing refuses another component.
 */
export const contextsPickVerb = defineVerb({
    path: ["contexts", "pick"],
    summary: "the index of every choice between components in the app's Grammar family: its id, its question and what it can lead to; with an id, that one choice: when each answer is right and what not to take in its place",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/contexts-pick",
    flags: {
        id: { kind: "string", positional: true, summary: "a choice id of the index (select.choose.role), or one row of it (select.choose.role:words); none prints the index" },
        grammar: { kind: "string", summary: "the Grammar family to answer for (default: hfs.json sides.fe.grammar of the app you stand in, else core)" },
        cwd: { kind: "string", summary: "the harness tree to read the pick files of instead of the CLI's own" },
    },
    run: (context, flags): Promise<VerbResult<PickData>> => {
        const tree = readPicks(join(corpusRoot(context.cwd, flags.cwd), "contexts"))
        const app = flags.grammar === undefined ? declaredFamily(context.cwd) : undefined
        const grammar = flags.grammar ?? app ?? ASSUMED
        if (!tree.families.includes(grammar)) throw new UsageError(`${grammar} is no Grammar family; use ${tree.families.join(" or ")}`)
        const from = flags.grammar !== undefined ? "flag" : app !== undefined ? "app" : "assumed"
        const origin = `${grammar} (${{ flag: "--grammar", app: "hfs.json", assumed: "assumed: no app here names one; --grammar says another" }[from]})`
        if (flags.id === undefined || flags.id.trim() === "") {
            const choices = familyChoices(tree, grammar).map((choice): IndexLine => ({ id: choice.id, job: choice.job, ask: choice.ask, leadsTo: leadsTo(choice) }))
            return Promise.resolve({ data: { grammar, from, choices }, message: `${origin}\n\n${renderPickIndex(tree, grammar).trimEnd()}` })
        }
        const choice = choiceOf(tree, grammar, flags.id)
        return Promise.resolve({ data: { grammar, from, choice }, message: [origin, ...choiceLines(choice, grammar)].join("\n") })
    },
})
