import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { UsageError } from "../../shared/errors.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { appRootOf } from "../resources/memory-plan.js"
import { corpusRoot } from "./anchors-verb.js"
import { pickBook } from "./pick.js"
import type { PickAnswer } from "./pick.js"
import { NO_COMPONENT, readPicks } from "./pick-files.js"
import { pickRanker } from "./pick-rank.js"
import type { PickHit } from "./pick-rank.js"

const SHOWN = 3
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

interface PickData {
    readonly grammar: string
    /** Where the family comes from: the flag, the app's hfs.json, or nothing named it. */
    readonly from: "flag" | "app" | "assumed"
    readonly hits: readonly PickHit[]
}

/** The page of a component beside the choice's own file: `select.choose.role` has `components/select.md`. */
const pagesOf = (root: string, answer: PickAnswer): string[] =>
    [answer.file, `contexts/ui/components/${answer.choice.split(".")[0] ?? ""}.md`, `contexts/grammars/${answer.family}/look.md`].filter((page) => existsSync(join(root, page)))

const answerLines = (root: string, answer: PickAnswer): string[] => [
    ...(answer.how === "" ? [] : [`   how: ${answer.how}`]),
    ...Object.entries(answer.not).map(([component, why]) => `   not ${component}: ${why}`),
    ...(answer.why === undefined ? [] : [`   why: ${answer.why}`]),
    ...(answer.code === undefined ? [] : [`   code:`, ...answer.code.trimEnd().split("\n").map((line) => `     ${line}`)]),
    `   more: ${pagesOf(root, answer).join(", ")}`,
]

const named = (answer: PickAnswer): string => (answer.use === NO_COMPONENT ? "no component" : answer.use)

const hitLines = (root: string, hit: PickHit, at: number): string[] => {
    const [first, ...others] = hit.answers
    if (first === undefined) return []
    if (others.length === 0) return [`${String(at + 1)}. ${named(first)}  ${first.ref}`, `   when: ${first.when}`, ...answerLines(root, first)]
    return [`${String(at + 1)}. choose further in ${first.choice}: ${first.ask}`, ...hit.answers.map((answer) => `   ${answer.when} -> ${named(answer)} (${answer.row})`), `   more: ${pagesOf(root, first).join(", ")}`]
}

/**
 * `starci contexts pick "<request>"`: from the first words of a request for a screen to the component that answers each part of it, for one
 * Grammar family (the app's, `--grammar`, or the one it says it assumed). It suggests; nothing refuses another choice.
 */
export const contextsPickVerb = defineVerb({
    path: ["contexts", "pick"],
    summary: "from a request for a screen (in the words it was asked in, Vietnamese or English) to the component that answers each part of it, in the app's Grammar family; says so when nothing fits",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/contexts-pick",
    flags: {
        question: { kind: "string", positional: true, summary: "the request as it was asked, or what the reader does there" },
        grammar: { kind: "string", summary: "the Grammar family to answer for (default: hfs.json sides.fe.grammar of the app you stand in, else core)" },
        limit: { kind: "string", summary: `how many rows to print (default ${String(SHOWN)})` },
        cwd: { kind: "string", summary: "the harness tree to read the pick files of instead of the CLI's own" },
    },
    run: (context, flags) => {
        if (flags.question === undefined || flags.question.trim() === "") throw new UsageError('contexts pick needs the request: starci contexts pick "chọn một trong hai công cụ"')
        const limit = flags.limit === undefined ? SHOWN : Number(flags.limit)
        if (!Number.isInteger(limit) || limit < 1) throw new UsageError(`--limit ${String(flags.limit)} is not a positive integer`)
        const root = corpusRoot(context.cwd, flags.cwd)
        const tree = readPicks(join(root, "contexts"))
        const app = flags.grammar === undefined ? declaredFamily(context.cwd) : undefined
        const grammar = flags.grammar ?? app ?? ASSUMED
        if (!tree.families.includes(grammar)) throw new UsageError(`${grammar} is no Grammar family; use ${tree.families.join(" or ")}`)
        const from = flags.grammar !== undefined ? "flag" : app !== undefined ? "app" : "assumed"
        const hits = pickRanker(tree, pickBook(tree), grammar)(flags.question, limit)
        const origin = { flag: "--grammar", app: "hfs.json", assumed: "assumed: no app here names one; --grammar says another" }[from]
        const none = [
            "Nothing fits. Say what the reader does there, in one of these, and ask again with it or open its folder:",
            ...tree.jobs.map((job) => `  contexts/ui/pick/${job.job}/  the reader ${job.reader}`),
            "`starci contexts search <words>` looks through every page.",
        ]
        const data: PickData = { grammar, from, hits }
        return Promise.resolve({ data, message: [`${grammar} (${origin})`, ...(hits.length === 0 ? none : hits.flatMap((hit, at) => hitLines(root, hit, at)))].join("\n") })
    },
})
