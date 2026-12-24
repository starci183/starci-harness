import { existsSync } from "node:fs"
import { join, posix } from "node:path"
import { SHARED_KINDS } from "../../shared/truth-tree.js"
import type { Truth, TruthTree } from "../../shared/truth-tree.js"
import type { TruthFinding } from "./truth-gate.js"
import { PageText, VIEW_MARKER, table } from "./truth-views.js"

/**
 * The way to a truth without reading everything: contexts/BRIEF.md says what to read before each task (contexts/brief/<task>.yaml) and at
 * each moment of a change (contexts/update/<part>/<moment>.yaml), and leads to one index for each folder of truths, a line a truth: its
 * question and its file. All of them are generated.
 */

/** The most lines BRIEF.md may have: an agent reads it whole at every start. */
const MAX_BRIEF_LINES = 120
const LAW_CHARS = 160

/** The moments of each part of update/, as BRIEF.md heads them. */
const MOMENT_GROUPS: Readonly<Record<string, string>> = { harness: "Changing the harness", grammar: "Changing the Grammar", app: "Taking a new version in an app" }

const LAST = 1000

interface IndexPage {
    /** Relative to contexts/. */
    readonly file: string
    readonly title: string
    readonly truths: readonly Truth[]
}

/** The index a truth stands in, relative to contexts/; undefined for a moment and a task, which BRIEF.md names itself. */
const indexOf = (truth: Truth): string | undefined => {
    if (truth.kind === "moment" || truth.kind === "task") return undefined
    if (truth.area === "update") return "update/index.md"
    return `grammar/${truth.family ?? truth.kind}/index.md`
}

const TITLES: Readonly<Record<(typeof SHARED_KINDS)[number], string>> = {
    rule: "Rules of every grammar",
    role: "Roles of a grammar",
    law: "Measured laws",
    token: "Theme tokens",
    vendor: "HeroUI components",
}

const titleOf = (file: string): string => {
    const folder = file.split("/")[1] ?? ""
    if (file === "update/index.md") return "Rules of a change"
    const shared = SHARED_KINDS.find((kind) => kind === folder)
    return shared === undefined ? `Truths of ${folder}` : TITLES[shared]
}

const indexPages = (tree: TruthTree): IndexPage[] => {
    const pages = new Map<string, Truth[]>()
    for (const truth of tree.truths) {
        const file = indexOf(truth)
        if (file !== undefined) pages.set(file, [...(pages.get(file) ?? []), truth])
    }
    return [...pages].map(([file, truths]) => ({ file, title: titleOf(file), truths }))
}

const cut = (text: string): string => {
    if (text.length <= LAW_CHARS) return text
    const head = text.slice(0, LAW_CHARS)
    return `${head.slice(0, head.lastIndexOf(" "))} ...`
}

/** What a line says of a truth: its question; a role is its name and components, a law its sentence. */
const lineOf = (truth: Truth): string => {
    const { ask, title, renderers, law } = truth.doc
    if (truth.kind === "role") return `${String(title)}: ${(renderers as readonly string[]).join(", ")}`
    if (ask !== undefined) return ask
    return cut(typeof law === "string" ? law.replace(/\s+/g, " ") : truth.id)
}

/** The folder a truth lies in under its index: the topic of a rule, the kind of a family's truth. */
const groupOf = (page: IndexPage, truth: Truth): string => posix.relative(posix.dirname(page.file), posix.dirname(truth.file))

const renderIndex = (page: IndexPage): string => {
    const groups = [...new Set(page.truths.map((truth) => groupOf(page, truth)))].sort((left, right) => left.localeCompare(right, "en"))
    const blocks = groups.flatMap((group) => {
        const lines = page.truths.filter((truth) => groupOf(page, truth) === group).map((truth) => `- ${lineOf(truth)} [${truth.id}](${posix.relative(posix.dirname(page.file), truth.file)})`)
        return [...(group === "" ? [] : [`## ${group}`]), lines.join("\n")]
    })
    return `${[`# ${page.title}`, VIEW_MARKER, "One line a truth: its question, then its file. Open the file of the question you have.", ...blocks].join("\n\n")}\n`
}

interface Reading {
    readonly open: string
    readonly for?: string | undefined
}

interface Row {
    readonly group: string
    readonly order: number
    readonly when: string
    readonly read: string
}

const readingsOf = (truth: Truth): readonly Reading[] => (truth.kind === "task" ? (truth.doc.read as readonly Reading[]) : [])

/** Whether a reading lies in the app at work, where this repository cannot look. */
const isOfApp = (open: string): boolean => open.startsWith("<app>/")

const taskRow = (truth: Truth, text: PageText): Row => {
    const { doc } = truth
    const read = readingsOf(truth).map((one) => {
        const target = isOfApp(one.open) ? `\`${one.open}\`` : text.opening(one.open)
        return one.for === undefined ? target : `${target} (${text.cell(one.for)})`
    })
    return { group: String(doc.group), order: Number(doc.order), when: text.cell(String(doc.when)), read: `${read.join(", ")}${typeof doc.then === "string" ? `. ${text.cell(doc.then)}` : ""}` }
}

const momentRow = (truth: Truth, text: PageText, at: number): Row => {
    const place = [truth.doc.view ?? {}].flat()[0]
    const part = truth.file.split("/")[1] ?? ""
    return { group: MOMENT_GROUPS[part] ?? part, order: LAST * (at + 1) + (place?.order ?? LAST - 1), when: text.cell(String(truth.doc.when)), read: text.opening(truth.id) }
}

const renderBrief = (tree: TruthTree): readonly { readonly file: string; readonly text: string }[] =>
    tree.pages
        .filter((page) => page.area === "brief")
        .map((page) => {
            const text = new PageText(page.file, tree, () => undefined)
            const parts = Object.keys(MOMENT_GROUPS)
            const rows = [
                ...tree.truths.filter((truth) => truth.kind === "task").map((truth) => taskRow(truth, text)),
                ...tree.truths.filter((truth) => truth.kind === "moment").map((truth) => momentRow(truth, text, parts.indexOf(truth.file.split("/")[1] ?? ""))),
            ].sort((left, right) => left.order - right.order)
            const groups = [...new Set(rows.map((row) => row.group))]
            const blocks = groups.flatMap((group) => [`## ${group}`, table(["When", "Read"], rows.filter((row) => row.group === group).map((row) => [row.when, row.read]))])
            return { file: page.file, text: `${[`# ${page.title}`, VIEW_MARKER, ...(page.intro === undefined ? [] : [text.prose(page.intro)]), ...blocks].join("\n\n")}\n` }
        })

/** BRIEF.md and the indexes, each relative to contexts/. */
export const briefPages = (tree: TruthTree): { readonly file: string; readonly text: string }[] => [...renderBrief(tree), ...indexPages(tree).map((page) => ({ file: page.file, text: renderIndex(page) }))]

/** What is wrong with the way in: an index no task leads to, a reading that is not there, a brief too long to read at every start. */
export const judgeBrief = (knowledge: string, tree: TruthTree, resolves: (anchor: string) => boolean): TruthFinding[] => {
    const briefs = renderBrief(tree)
    if (briefs.length === 0) return []
    const tasks = tree.truths.filter((truth) => truth.kind === "task")
    const ids = new Set(tree.truths.map((truth) => truth.id))
    const written = new Set(briefPages(tree).map((page) => `contexts/${page.file}`))
    const opened = new Set(tasks.flatMap((truth) => readingsOf(truth).map((one) => one.open.split("#")[0] ?? "")))
    const isThere = (open: string): boolean => {
        const [file = "", anchor] = open.split("#")
        if (ids.has(open) || written.has(file)) return true
        return existsSync(join(knowledge, "..", file)) && (anchor === undefined || resolves(open))
    }
    return [
        ...tasks.flatMap((truth) =>
            readingsOf(truth)
                .filter((one) => !isOfApp(one.open) && !isThere(one.open))
                .map((one): TruthFinding => ({ kind: "brief", file: truth.file, detail: `reads ${one.open}, which is no truth, no file from the root of the harness and no anchor` })),
        ),
        ...indexPages(tree)
            .filter((page) => !opened.has(`contexts/${page.file}`))
            .map((page): TruthFinding => ({ kind: "brief", file: page.file, detail: `is an index no task of contexts/brief reads, so nobody finds its ${String(page.truths.length)} truth(s): name it under \`read\` of the task that needs it` })),
        ...briefs
            .filter((page) => page.text.trimEnd().split("\n").length > MAX_BRIEF_LINES)
            .map((page): TruthFinding => ({ kind: "brief", file: page.file, detail: `has ${String(page.text.trimEnd().split("\n").length)} lines and may have ${String(MAX_BRIEF_LINES)}: an agent reads it whole at every start, so join tasks or drop one` })),
    ]
}
