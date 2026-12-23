import { join } from "node:path"
import { runtimeRoot } from "../state/ledger.js"
import { sameFacts } from "./pick-facts.js"
import type { FactRule, Facts } from "./pick-facts.js"
import { BY_GRAMMAR, readPicks, rulesOf } from "./pick-files.js"
import type { PickChoice, PickRow, PickTree } from "./pick-files.js"

/** The answer one family gives to one situation: never the answers of two families together. */
export interface PickAnswer {
    /** What a record or a citation writes: `select.choose.role:words`. */
    readonly ref: string
    readonly choice: string
    readonly row: string
    readonly job: string
    readonly ask: string
    readonly when: string
    readonly say: readonly string[]
    readonly family: string
    /** One exported component of the family, or `none`. */
    readonly use: string
    readonly how: string
    /** The components wrongly taken in its place, each with why. */
    readonly not: Readonly<Record<string, string>>
    readonly check: string
    readonly code: string | undefined
    readonly why: string | undefined
    readonly story: string | undefined
    readonly file: string
}

/**
 * The pick files as the CLI and @starci/hfs ask them (`harness.pick` of runHfs: contexts/ ships with the CLI, never with @starci/hfs, so the
 * CLI hands the answers over as it hands its version).
 */
export interface PickBook {
    readonly families: readonly string[]
    /** Whether a choice id or a `<choice>:<row>` exists. */
    readonly has: (ref: string) => boolean
    /** The refs nearest to an unknown one. */
    readonly near: (ref: string) => readonly string[]
    readonly answer: (ref: string, family: string) => PickAnswer | undefined
    /** The rows of a choice in the file's order: the first that applies wins. */
    readonly rows: (choice: string, family: string) => readonly PickAnswer[]
    /** Every row a family answers. */
    readonly all: (family: string) => readonly PickAnswer[]
    /** The rows a component answers. */
    readonly using: (component: string, family: string) => readonly PickAnswer[]
    /** The row the counted facts lead to; undefined when none asks only for what is given. */
    readonly decide: (choice: string, facts: Facts, family: string) => PickAnswer | undefined
    /** The row the facts lead to where the component drawn is another one; undefined when there is nothing to say. */
    readonly suggest: (component: string, facts: Facts, family: string) => PickAnswer | undefined
}

const answerOf = (tree: PickTree, choice: PickChoice, row: PickRow, family: string): PickAnswer | undefined => {
    if (choice.family !== undefined && choice.family !== family) return undefined
    const ref = `${choice.id}:${row.row}`
    const own = tree.answers.get(family)?.get(ref)
    const said = own?.row ?? row
    if (said.use === undefined || said.use === BY_GRAMMAR) return undefined
    return {
        ref,
        choice: choice.id,
        row: row.row,
        job: choice.job,
        ask: choice.ask,
        when: row.when,
        say: row.say,
        family,
        use: said.use,
        how: said.how ?? row.how ?? "",
        not: said.not ?? (own === undefined ? (row.not ?? {}) : {}),
        check: said.check ?? row.check ?? "judgement",
        // the code, the story and the reason of another family's component are not this family's
        code: said.code,
        why: said.why,
        story: said.story,
        file: own?.file ?? choice.file,
    }
}

const NEAR_SHOWN = 5

/** The answers of the pick files read into `tree`. */
export const pickBook = (tree: PickTree): PickBook => {
    const byFamily = new Map(tree.families.map((family) => [family, tree.choices.flatMap((choice) => choice.rows.flatMap((row) => answerOf(tree, choice, row, family) ?? []))]))
    const all = (family: string): readonly PickAnswer[] => byFamily.get(family) ?? []
    const refs = new Set<string>(tree.choices.flatMap((choice) => [choice.id, ...choice.rows.map((row) => `${choice.id}:${row.row}`)]))
    const rules = new Map<string, readonly FactRule[]>(tree.choices.flatMap((choice) => choice.rows.map((row) => [`${choice.id}:${row.row}`, rulesOf(row)] as const)))
    const rows = (choice: string, family: string): readonly PickAnswer[] => all(family).filter((one) => one.choice === choice)
    const decide = (choice: string, facts: Facts, family: string): PickAnswer | undefined =>
        rows(choice, family).find((one) => rules.get(one.ref)?.some((rule) => sameFacts(rule, facts)))
    return {
        families: tree.families,
        has: (ref) => refs.has(ref),
        near: (ref) => {
            const [choice = "", row = ""] = ref.toLowerCase().split(":")
            const thing = choice.split(".")[0] ?? ""
            return [...refs].filter((one) => one.startsWith(`${choice}:`) || (thing !== "" && one.startsWith(`${thing}.`)) || (row !== "" && one.endsWith(`:${row}`))).slice(0, NEAR_SHOWN)
        },
        answer: (ref, family) => all(family).find((one) => one.ref === ref),
        rows,
        all,
        using: (component, family) => all(family).filter((one) => one.use === component),
        decide,
        suggest: (component, facts, family) => {
            // only where the component answers a counted row itself: a `Tabs` that swaps views cannot be told from one that sets a value by counting
            const choices = new Set(all(family).filter((one) => one.use === component && (rules.get(one.ref)?.length ?? 0) > 0).map((one) => one.choice))
            const led = [...choices].map((choice) => decide(choice, facts, family)).filter((one) => one !== undefined)
            // the component is right in one of its choices: nothing to say
            return led.some((one) => one.use === component) ? undefined : led[0]
        },
    }
}

const books = new Map<string, PickBook>()

/** The pick book of the harness tree at `root` (default the runtime root), read once per process. */
export const loadPickBook = (root: string = runtimeRoot()): PickBook => {
    const known = books.get(root)
    if (known !== undefined) return known
    const book = pickBook(readPicks(join(root, "contexts")))
    books.set(root, book)
    return book
}

/** The refs a row leads on to when it names no component itself (`see`). */
export const seenFrom = (tree: PickTree, ref: string): readonly string[] => {
    const row = tree.choices.flatMap((choice) => choice.rows.map((one) => ({ ref: `${choice.id}:${one.row}`, see: one.see }))).find((one) => one.ref === ref)
    return [row?.see ?? []].flat()
}

/** What a ref leads to in one family: the answer of a row, or the answers of every row of a choice. */
export const answersOf = (book: PickBook, ref: string, family: string): readonly PickAnswer[] => {
    const one = book.answer(ref, family)
    return one === undefined ? book.rows(ref, family) : [one]
}
