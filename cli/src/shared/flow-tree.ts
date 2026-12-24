import { join, posix, relative } from "node:path"
import { z } from "zod"
import type { FormFault } from "./yaml-form.js"
import { readForm, readText, wordList, words, yamlUnder } from "./yaml-form.js"

/**
 * The one reader of `flows/` and `hooks/`: how a job is done and in which order, the only place that brings the truths of contexts/ and the
 * commands of the CLI together. They say what must be known and where that is answered, never the answer.
 *
 *   flows/<job>.yaml    one kind of work: when, paths?, after?, guideline, creative?, steps
 *   hooks/<name>.yaml   what a stage opens and has to close, once however many flows it has: when, start, end, stopped, done
 *
 * The `when` of a hook decides that it runs. A stage that opens nothing has no hook: how its work is proven stands in the last steps of its flow.
 */

/** One thing to know, the smallest folder of contexts/ that answers it (`grammar/<family>/look` where the task picks which one), what a missing answer does (`stop` the job, or `leave` that part and say so), and the command that does or checks it. */
const need = z.strictObject({ know: words, where: words, missing: z.enum(["stop", "leave"]), cli: words.optional() })

/** A name the task fills in: `<family>`. */
const OPEN_NAME = /<[^<>/]+>/g
/** Whether a `where` leaves a name to the task, so the reader takes one of the folders it fits and not all. */
export const isOpen = (where: string): boolean => where.search(OPEN_NAME) >= 0
/** The folder of a `where` above the first name the task fills in; the whole of one without. */
export const fixedPart = (where: string): string => (isOpen(where) ? where.slice(0, where.search(OPEN_NAME)).replace(/\/[^/]*$/, "") : where)
/** Whether a truth lies where a `where` points; the last name the task fills in may be a truth itself. */
export const fits = (where: string, file: string): boolean => {
    const pattern = where.split(OPEN_NAME).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+")
    return new RegExp(`^${pattern}(?:/${where.endsWith(">") ? "|\\.yaml$" : ""})`).test(file)
}

/** One step: something to do, or a command with the flags that decide what it does. */
const step = z.union([z.strictObject({ do: words }), z.strictObject({ run: words })])
const steps = z.array(step).min(1)

const flow = z.strictObject({
    when: words,
    // the files that belong to the job, as globs from the root of the harness, or `<app>/...` for a file of an app
    paths: wordList.default([]),
    // the flows this one follows when a task needs both
    after: wordList.default([]),
    guideline: z.array(need).min(1),
    // the truths of creative/ this work may choose by
    creative: wordList.default([]),
    steps,
})
/** `stopped` is what is left behind when the work stops halfway, `done` what is true once the hook is through. */
const hook = z.strictObject({ when: words, start: steps, end: steps, stopped: words, done: words })

export type Step = z.infer<typeof step>

/** A file of flows/ or hooks/: its name, and its place from the root of the harness. */
interface Placed {
    readonly name: string
    readonly file: string
    readonly lines: number
}

export interface Flow extends z.infer<typeof flow>, Placed {}
export interface Hook extends z.infer<typeof hook>, Placed {}

export interface FlowTree {
    readonly flows: readonly Flow[]
    readonly hooks: readonly Hook[]
    readonly faults: readonly FormFault[]
}

/** Reads every file of `<root>/flows/` and `<root>/hooks/`. One that is not its form is a fault and is left out. */
export const readFlowTree = (root: string): FlowTree => {
    const flows: Flow[] = []
    const hooks: Hook[] = []
    const faults: FormFault[] = []
    const take = <T extends object>(path: string, file: string, schema: z.ZodType<T>, into: (T & Placed)[]): void => {
        const read = readForm(readText(path), schema)
        if ("fault" in read) faults.push({ file, detail: read.fault })
        else into.push({ ...read.data, name: posix.basename(file, ".yaml"), file, lines: read.lines })
    }
    for (const path of [...yamlUnder(join(root, "flows")), ...yamlUnder(join(root, "hooks"))]) {
        const file = relative(root, path).replaceAll("\\", "/")
        const folder = posix.dirname(file)
        if (folder === "flows") take(path, file, flow, flows)
        else if (folder === "hooks") take(path, file, hook, hooks)
        else faults.push({ file, detail: "lies in no place of a flow or a hook: they are flows/<job>.yaml and hooks/<name>.yaml" })
    }
    return { flows, hooks, faults }
}
