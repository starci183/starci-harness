import { BY_GRAMMAR } from "./pick-files.js"
import type { PickChoice, PickTree } from "./pick-files.js"

/** One situation of a choice as one Grammar family answers it. */
export interface FamilyRow {
    /** What a record or a citation writes: `select.choose.role:words`. */
    readonly ref: string
    readonly row: string
    readonly when: string
    /** Whether the family answers the row in its own file; else the shared row's answer is its answer. */
    readonly own: boolean
    /** One exported component of the family, `none`, or undefined where the row only leads on (`see`). */
    readonly use: string | undefined
    readonly how: string | undefined
    /** The components wrongly taken in its place, each with why. */
    readonly not: Readonly<Record<string, string>>
    readonly why: string | undefined
    readonly story: string | undefined
    readonly check: string | undefined
    /** The choices to go on with. */
    readonly see: readonly string[]
}

/** One choice with the answers of one Grammar family: never the answers of two families together. */
export interface FamilyChoice {
    readonly id: string
    readonly job: string
    readonly ask: string
    readonly look: readonly string[]
    readonly see: readonly string[]
    /** The files it is written in: the choice's own, and the family's answers where it has some. */
    readonly files: readonly string[]
    /** The rows the family answers itself, then the shared ones, each in its file's order. */
    readonly rows: readonly FamilyRow[]
}

const familyChoice = (tree: PickTree, choice: PickChoice, family: string): FamilyChoice => {
    const answers = tree.answers.get(family)
    const files = new Set([choice.file])
    const rows = choice.rows.map((row): FamilyRow => {
        const ref = `${choice.id}:${row.row}`
        const own = answers?.get(ref)
        if (own !== undefined) files.add(own.file)
        const said = own?.row ?? row
        return {
            ref,
            row: row.row,
            when: row.when,
            own: own !== undefined,
            use: said.use === BY_GRAMMAR ? undefined : said.use,
            how: said.how ?? row.how,
            // the reasons and the story of another component are not this one's
            not: said.not ?? {},
            why: said.why,
            story: said.story,
            check: said.check ?? row.check,
            see: [row.see ?? []].flat(),
        }
    })
    return { id: choice.id, job: choice.job, ask: choice.ask, look: choice.look, see: [choice.see ?? []].flat(), files: [...files], rows: [...rows.filter((row) => row.own), ...rows.filter((row) => !row.own)] }
}

/** Every choice one family has, the shared ones with its own answers in them and those only it has, in the order of the jobs. */
export const familyChoices = (tree: PickTree, family: string): readonly FamilyChoice[] => {
    const mine = tree.choices.filter((choice) => choice.family === undefined || choice.family === family)
    const jobs = new Set([...tree.jobs.map((job) => job.job), ...mine.map((choice) => choice.job)])
    return [...jobs].flatMap((job) => mine.filter((choice) => choice.job === job).map((choice) => familyChoice(tree, choice, family)))
}
