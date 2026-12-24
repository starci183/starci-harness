import { existsSync } from "node:fs"
import { join, posix } from "node:path"
import { SHARED_KINDS } from "../../shared/truth-tree.js"
import type { Reading, Truth, TruthTree } from "../../shared/truth-tree.js"
import type { TruthFinding } from "./truth-gate.js"
import { PageText, VIEW_MARKER, placesOf } from "./truth-views.js"

/**
 * The way to a truth without reading everything, in three opens: contexts/brief/main.md names the parts a job needs, a part
 * (brief/part/<domain>.md) names what to read of one domain, an index (index.md beside the truths) has their questions, and there is the
 * file. All of it is generated, from contexts/brief and from the truths themselves.
 */

/** The most lines of each page, since an agent reads it whole. */
const MAX_LINES = { main: 40, part: 60, index: 80 } as const

const MAIN = "brief/main.md"
const MOMENT_HEADING = "When you change it"

interface Page {
    /** Relative to contexts/. */
    readonly file: string
    readonly text: string
}

const kindOf = (tree: TruthTree, kind: Truth["kind"]): Truth[] => tree.truths.filter((truth) => truth.kind === kind)
const text = (truth: Truth, key: string): string => (typeof truth.doc[key] === "string" ? truth.doc[key] : "")
const byOrder = (left: Truth, right: Truth): number => Number(left.doc.order ?? 0) - Number(right.doc.order ?? 0) || left.id.localeCompare(right.id, "en")
const partFile = (domain: string): string => `brief/part/${domain}.md`

/** Whether a truth stands in an index: a moment and the brief itself do not, the parts name them. */
const isIndexed = (truth: Truth): boolean => truth.kind !== "moment" && truth.area !== "brief"

/** The index of a truth, relative to contexts/: index.md beside its file. */
const indexOf = (truth: Truth): string => `${posix.dirname(truth.file)}/index.md`

const TITLES: Readonly<Record<string, string>> = { rule: "Rules", role: "Roles of a grammar", law: "Measured laws", token: "Theme tokens", vendor: "HeroUI components", why: "Why", look: "Look", page: "Pages", part: "Own parts" }

const titleOf = (file: string): string => {
    const [area = "", first = "", second] = posix.dirname(file).split("/")
    if (area === "update") return "Rules of a change"
    if (first === "rule") return `Rules of every grammar: ${second ?? ""}`
    return (SHARED_KINDS as readonly string[]).includes(first) ? (TITLES[first] ?? first) : `${TITLES[second ?? ""] ?? ""} of ${first}`
}

const link = (from: string, truth: Truth, name: string): string => `[${name}](${posix.relative(posix.dirname(from), truth.file)})`

/** One line a truth: its question; a role is its name and components. What may be chosen freely stands with it. */
const lineOf = (file: string, truth: Truth): string => {
    const said = truth.kind === "role" ? `${text(truth, "title")}: ${(truth.doc.renderers as readonly string[]).join(", ")}` : (truth.doc.ask ?? truth.id)
    return `- ${said} ${link(file, truth, truth.id)}${truth.doc.free === undefined ? "" : ` Free: ${truth.doc.free}`}`
}

/** The kinds whose files all ask one thing of many subjects, so a line is one group and each file its name: the laws of a role, the looks under one heading. */
const groupOf = (tree: TruthTree, truth: Truth): string | undefined => {
    if (truth.kind !== "law" && truth.kind !== "look") return undefined
    const place = placesOf(truth, tree)[0]
    return typeof place === "string" ? place : place?.heading
}

const shortName = (truth: Truth): string => (truth.kind === "look" ? (truth.id.split(".look.")[1] ?? truth.id) : truth.id.replace(/^DNA-(?:COMMON-)?/, ""))

const renderIndex = (tree: TruthTree, file: string, truths: readonly Truth[]): Page => {
    const groups = new Map<string, Truth[]>()
    for (const truth of truths) {
        const group = groupOf(tree, truth)
        if (group !== undefined) groups.set(group, [...(groups.get(group) ?? []), truth])
    }
    const grouped = [...groups].map(([group, held]) => `- ${group}: ${held.map((truth) => link(file, truth, shortName(truth))).join(", ")}`)
    const single = truths.filter((truth) => groupOf(tree, truth) === undefined).map((truth) => lineOf(file, truth))
    return { file, text: `# ${titleOf(file)}\n\n${VIEW_MARKER}\n\n${[...grouped, ...single].join("\n")}\n` }
}

const indexPages = (tree: TruthTree): Page[] => {
    const held = new Map<string, Truth[]>()
    for (const truth of tree.truths.filter(isIndexed)) held.set(indexOf(truth), [...(held.get(indexOf(truth)) ?? []), truth])
    return [...held].map(([file, truths]) => renderIndex(tree, file, truths))
}

const readingsOf = (part: Truth): readonly Reading[] => part.doc.read as readonly Reading[]

/** Whether a reading lies in the app at work, where this repository cannot look. */
const isOfApp = (open: string): boolean => open.startsWith("<app>/")

/** The indexes a reading opens: one by its path, or every index under a folder, whose path ends in `/`; a new folder of truths then appears by itself. */
const indexesOpened = (open: string, indexes: readonly string[]): string[] => indexes.map((file) => `contexts/${file}`).filter((file) => (open.endsWith("/") ? file.startsWith(open) : file === open))

/** The moments of a part of update/, which the part of the brief lists whole. */
const momentsOf = (tree: TruthTree, part: Truth): Truth[] =>
    kindOf(tree, "moment")
        .filter((moment) => moment.file.startsWith(`update/${text(part, "moments")}/`))
        .sort((left, right) => orderOf(left) - orderOf(right) || left.id.localeCompare(right.id, "en"))

const orderOf = (moment: Truth): number => [moment.doc.view ?? {}].flat()[0]?.order ?? Number.MAX_SAFE_INTEGER

const renderPart = (tree: TruthTree, part: Truth, name: string): Page => {
    const page = new PageText(partFile(name), tree, () => undefined)
    const known = new Map(tree.truths.map((truth) => [truth.id, truth]))
    const indexes = indexPages(tree).map((index) => index.file)
    const folderLine = (reading: Reading): string => {
        const links = indexesOpened(reading.open, indexes).map((file) => {
            const folder = posix.dirname(file.slice("contexts/".length)).split("/").slice(1).join("/")
            const holds = tree.kinds[folder]
            return `[${posix.basename(folder)}](${page.path(file)})${holds === undefined ? "" : ` (${holds})`}`
        })
        return `- ${reading.for === undefined ? "" : `${page.prose(reading.for)}: `}${links.join(", ")}`
    }
    const lineFor = (reading: Reading): string => {
        if (reading.open.endsWith("/") && !isOfApp(reading.open)) return folderLine(reading)
        const truth = known.get(reading.open)
        const said = reading.for ?? (truth === undefined ? undefined : text(truth, "when") || truth.doc.ask)
        return `- ${isOfApp(reading.open) ? `\`${reading.open}\`` : page.opening(reading.open)}${said === undefined ? "" : `: ${page.prose(said)}`}`
    }
    const moments = part.doc.moments === undefined ? [] : momentsOf(tree, part).map((moment) => `- When ${text(moment, "when")}: ${page.opening(moment.id)}`)
    const headings = [undefined, ...new Set([...readingsOf(part).flatMap((one) => one.under ?? []), ...(moments.length === 0 ? [] : [MOMENT_HEADING])])]
    const blocks = headings.flatMap((heading) => {
        const lines = [...readingsOf(part).filter((one) => one.under === heading).map(lineFor), ...(heading === MOMENT_HEADING ? moments : [])]
        return lines.length === 0 ? [] : [...(heading === undefined ? [] : [`## ${heading}`]), lines.join("\n")]
    })
    return { file: partFile(name), text: `${[`# ${text(part, "title")}`, VIEW_MARKER, `Holds ${text(part, "covers")}.`, `Not here: ${text(part, "not")}.`, ...blocks].join("\n\n")}\n` }
}

const nameOf = (truth: Truth): string => posix.basename(truth.file, ".yaml")

const renderMain = (tree: TruthTree, head: NonNullable<TruthTree["brief"]>): Page => {
    const page = new PageText(MAIN, tree, () => undefined)
    const parts = new Map(kindOf(tree, "domain").sort(byOrder).map((part) => [nameOf(part), part]))
    const linked = (name: string): string => `[${text(parts.get(name) ?? { doc: { title: name } } as unknown as Truth, "title")}](part/${name}.md)`
    const jobs = kindOf(tree, "job").sort(byOrder).map((job) => `- When ${text(job, "when")}: ${(job.doc.parts as readonly string[]).map(linked).join(", ")}`)
    const domains = [...parts].map(([name, part]) => `- ${linked(name)}: ${text(part, "covers")}. Not: ${text(part, "not")}.`)
    const intro = head.intro === undefined ? [] : [page.prose(head.intro)]
    return { file: MAIN, text: `${[`# ${head.title}`, VIEW_MARKER, ...intro, "## By job", jobs.join("\n"), "## By domain", domains.join("\n")].join("\n\n")}\n` }
}

const partPages = (tree: TruthTree): Page[] => kindOf(tree, "domain").map((part) => renderPart(tree, part, nameOf(part)))

/** The pages of the brief and every index, each relative to contexts/. */
export const briefPages = (tree: TruthTree): Page[] => [...(tree.brief === undefined ? [] : [renderMain(tree, tree.brief), ...partPages(tree)]), ...indexPages(tree)]

const finding = (file: string, detail: string): TruthFinding => ({ kind: "brief", file, detail })

const tooLong = (pages: readonly Page[], most: number): TruthFinding[] =>
    pages.flatMap((page) => {
        const lines = page.text.trimEnd().split("\n").length
        return lines <= most ? [] : [finding(page.file, `has ${String(lines)} lines and may have ${String(most)}: an agent reads it whole, so split what it lists`)]
    })

/** The parts that lead to each index, truth and file: what they open, the truths of an index they open, the moments they list. */
const leads = (tree: TruthTree): ReadonlyMap<string, ReadonlySet<string>> => {
    const out = new Map<string, Set<string>>()
    const indexes = indexPages(tree).map((page) => page.file)
    const add = (target: string, part: string): void => void out.set(target, (out.get(target) ?? new Set()).add(part))
    for (const part of kindOf(tree, "domain")) {
        for (const { open } of readingsOf(part)) {
            const opened = indexesOpened(open, indexes)
            for (const target of opened.length === 0 ? [open] : opened) add(target, part.file)
            for (const truth of tree.truths) if (isIndexed(truth) && opened.includes(`contexts/${indexOf(truth)}`)) add(truth.id, part.file)
        }
        for (const moment of part.doc.moments === undefined ? [] : momentsOf(tree, part)) add(moment.id, part.file)
    }
    return out
}

/** What is wrong with the readings of the parts: one that is not there, one two parts open, a page of another part. */
const readingFindings = (knowledge: string, tree: TruthTree, resolves: (anchor: string) => boolean): TruthFinding[] => {
    const ids = new Set(tree.truths.map((truth) => truth.id))
    const indexes = indexPages(tree).map((page) => page.file)
    const written = new Set(briefPages(tree).map((page) => `contexts/${page.file}`))
    const isThere = (open: string): boolean => {
        if (open.endsWith("/")) return indexesOpened(open, indexes).length > 0
        const [file = "", anchor] = open.split("#")
        return ids.has(open) || written.has(file) || (existsSync(join(knowledge, "..", file)) && (anchor === undefined || resolves(open)))
    }
    return kindOf(tree, "domain").flatMap((part) =>
        readingsOf(part).flatMap(({ open }) => {
            if (open.startsWith("contexts/brief/") || open.startsWith("brief.")) return [finding(part.file, `opens ${open}, a page of the brief: a part opens indexes and files, a job names the parts it needs`)]
            return isOfApp(open) || isThere(open) ? [] : [finding(part.file, `opens ${open}, which is no truth, no file from the root of the harness and no anchor`)]
        }),
    )
}

/** What the brief does not lead to, and what two parts lead to. */
const reachFindings = (tree: TruthTree): TruthFinding[] => {
    const led = leads(tree)
    const indexed = indexPages(tree).map((page) => ({ target: `contexts/${page.file}`, file: page.file }))
    const lostIndexes = indexed.filter(({ target }) => !led.has(target)).map(({ file }) => finding(file, "is opened by no part of contexts/brief/part, so nobody finds it: name it under `read` of the domain it belongs to"))
    const lostMoments = kindOf(tree, "moment").filter((moment) => !led.has(moment.id)).map((moment) => finding(moment.file, "is listed by no part of contexts/brief/part: give the domain it belongs to `moments`, or open it there"))
    const twice = [...led].filter(([, parts]) => parts.size > 1).map(([target, parts]) => finding([...parts][1] ?? "", `leads to ${target}, and so does ${[...parts][0] ?? ""}: one domain owns it`))
    return [...lostIndexes, ...lostMoments, ...twice]
}

const jobFindings = (tree: TruthTree): TruthFinding[] => {
    const jobs = kindOf(tree, "job")
    const parts = new Map(kindOf(tree, "domain").map((part) => [nameOf(part), part]))
    const named = new Set(jobs.flatMap((job) => job.doc.parts as readonly string[]))
    return [
        ...jobs.flatMap((job) => (job.doc.parts as readonly string[]).filter((name) => !parts.has(name)).map((name) => finding(job.file, `names the part ${name}, and brief/part/ has no ${name}.yaml`))),
        ...[...parts].filter(([name]) => !named.has(name)).map(([, part]) => finding(part.file, "is named by no job of contexts/brief/job, so no reader comes to it")),
    ]
}

/** What is wrong with the way in; nothing where the tree has no brief. */
export const judgeBrief = (knowledge: string, tree: TruthTree, resolves: (anchor: string) => boolean): TruthFinding[] => {
    if (tree.brief === undefined) return []
    return [
        ...tooLong([renderMain(tree, tree.brief)], MAX_LINES.main),
        ...tooLong(partPages(tree), MAX_LINES.part),
        ...tooLong(indexPages(tree), MAX_LINES.index),
        ...readingFindings(knowledge, tree, resolves),
        ...reachFindings(tree),
        ...jobFindings(tree),
    ]
}
