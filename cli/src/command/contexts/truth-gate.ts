import { existsSync, readFileSync } from "node:fs"
import { join, posix, relative } from "node:path"
import { fits, isOpen } from "../../shared/flow-tree.js"
import { DOMAINS, FOLDER_TYPES, ROOT_ROLE, namesOf, typeOf } from "../../shared/truth-tree.js"
import type { FlowTree } from "../../shared/flow-tree.js"
import type { LawData, Truth, TruthTree } from "../../shared/truth-tree.js"
import type { AnyVerb } from "../../shared/verb.js"
import { filesUnder } from "../../shared/yaml-form.js"
import type { FormFault } from "../../shared/yaml-form.js"
import { judgeFlows } from "./flow-gate.js"

/**
 * Judges the truths of contexts/: one file asks one question and answers it in one way, nobody writes it a second time, and every name it
 * or another file of the harness uses for a truth leads to one. Each fault is one finding. Pure over the disk.
 */

/** What is wrong, by kind; anatomy-gate.ts gives each its code. */
export interface TruthFinding extends FormFault {
    readonly kind: "truth-form" | "truth-twice" | "truth-long" | "truth-see" | "page-by-hand" | "look-pair" | "index" | "flow" | "command-unknown" | "command-unnamed" | "command-in-truth"
}

/** The most lines of a truth, and of one with steps or data. */
const MAX_LINES = { truth: 40, listed: 60 } as const
/** The most folders between a domain and a file. */
const MAX_FOLDERS = 3
/** Two answers that share this part of the shorter one's word runs say the same. */
const SAME_SHARE = 0.6
const RUN = 5
const MIN_RUNS = 12

export const finding = (kind: TruthFinding["kind"], file: string, detail: string): TruthFinding => ({ kind, file, detail })

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) ?? []

/** Whether two truths can say one thing twice: two families of the Grammar never do, each answers for itself. */
const meet = (left: Truth, right: Truth): boolean => left.family === undefined || right.family === undefined || left.family === right.family

const NAME = /^(?:[a-z0-9]+(?:[.-][a-z0-9]+)*|DNA(?:-[A-Z0-9]+)+)$/

/** An article makes a name a sentence, and a path is read at once. */
const ARTICLE = /(?:^|[.-])(?:a|an|the)(?=[.-]|$)/

/** What is wrong with the way a truth answers. */
const answerFault = ({ doc, kind }: Truth): string | undefined => {
    if (kind === "choice") return undefined
    // a text in `data` is the thing itself, to copy: it stands beside the rows or steps that explain it
    const ways = (["rows", "do", "data"] as const).filter((way) => doc[way] !== undefined && !(way === "data" && typeof doc.data === "string" && (doc.rows ?? doc.do) !== undefined))
    if (ways.length > 1) return `answers by ${ways.map((way) => `\`${way}\``).join(" and ")}: a truth answers one question in one way, so split it`
    return ways.length === 0 && doc.answer === undefined ? "answers nothing: write `answer`, `rows`, `do` or `data`" : undefined
}

const formFindings = (tree: TruthTree): TruthFinding[] =>
    tree.truths.flatMap((truth) => {
        const { doc, file, name, short } = truth
        const ask = doc.ask
        const answer = answerFault(truth)
        const folders = name.split("/").length - 2
        return [
            ...(ask !== undefined && (ask.match(/\?/g)?.length !== 1 || !ask.endsWith("?")) ? [`asks "${ask}": one question with one question mark at its end; a second question is a second file`] : []),
            ...(answer === undefined ? [] : [answer]),
            ...(/\]\([^)]*\)/.test(JSON.stringify({ ...doc, data: undefined })) ? ["holds a Markdown link: name a truth by its path in backticks"] : []),
            ...(NAME.test(short) ? [] : [`is named ${short}: a name is lower case with hyphens and says what is asked`]),
            ...(ARTICLE.test(short) ? [`is named ${short}: a name is a short noun or verb without a, an or the, so version-of-a-package is package-version`] : []),
            ...(folders > MAX_FOLDERS ? [`lies ${String(folders)} folders below its domain and may lie ${String(MAX_FOLDERS)}`] : []),
        ].map((detail) => finding("truth-form", file, detail))
    })

/** The type of each folder: a domain says one, a folder below says one only where it changes, and inside creative/ there is no other. */
const typeFindings = ({ abouts }: TruthTree): TruthFinding[] => {
    const kinds = FOLDER_TYPES.join(", ")
    return [...abouts].flatMap(([folder, { type }]) => {
        const parent = posix.dirname(folder)
        const faults = [
            ...(type === undefined && parent === "." ? [`names no type: a domain says one in \`type\`, ${kinds}`] : []),
            ...(type !== undefined && !(FOLDER_TYPES as readonly string[]).includes(type) ? [`names the type ${type}, which is none of ${kinds}`] : []),
            ...(type !== undefined && parent !== "." && typeOf(abouts, parent) === type ? [`repeats the type ${type} it inherits: a folder says one only where it changes`] : []),
            ...(type !== undefined && folder.split("/")[0] === "creative" && type !== "creative" ? [`names the type ${type}, and every folder of creative/ is of type creative`] : []),
        ]
        return faults.map((detail) => finding("truth-form", `${folder}/about.yaml`, detail))
    })
}

/** Whether the data is a table: every row answers the same question, so its length is no second question. */
const isTable = (data: unknown): boolean => {
    if (Array.isArray(data)) return true
    return typeof data === "object" && data !== null && Object.values(data).some((value) => typeof value === "object" && value !== null)
}

const longFindings = (tree: TruthTree): TruthFinding[] => {
    const long = (file: string, lines: number, most: number): TruthFinding[] => (lines <= most ? [] : [finding("truth-long", file, `has ${String(lines)} lines and may have ${String(most)}: it answers more than one question, so split it`)])
    return tree.truths.filter(({ kind, doc }) => kind !== "choice" && !isTable(doc.data)).flatMap(({ file, lines, doc }) => long(file, lines, doc.do === undefined && doc.data === undefined ? MAX_LINES.truth : MAX_LINES.listed))
}

const answerOf = ({ doc }: Truth): string => [doc.answer ?? "", ...(doc.rows ?? []).flatMap((row) => [row.when, row.outcome])].join(" ")

const runsOf = (text: string): ReadonlySet<string> => {
    const words = wordsOf(text)
    return new Set(words.slice(0, Math.max(0, words.length - RUN + 1)).map((_, at) => words.slice(at, at + RUN).join(" ")))
}

/** A question asked twice where one reader meets both. */
const askedTwice = (truths: readonly Truth[]): TruthFinding[] => {
    const asked = new Map<string, Truth[]>()
    return truths.flatMap((truth) => {
        const ask = wordsOf(truth.doc.ask ?? "").join(" ")
        if (ask === "") return []
        const before = asked.get(ask) ?? []
        asked.set(ask, [...before, truth])
        return before.filter((other) => meet(truth, other)).map((other) => finding("truth-twice", truth.file, `asks what ${other.file} asks: keep one file and name its path`))
    })
}

/** An answer given twice, found by the runs of words two truths share. */
const answeredTwice = (truths: readonly Truth[]): TruthFinding[] => {
    const holders = new Map<string, number[]>()
    const counts = truths.map((truth, at) => {
        const runs = runsOf(answerOf(truth))
        for (const run of runs) holders.set(run, [...(holders.get(run) ?? []), at])
        return runs.size
    })
    const shared = new Map<string, number>()
    for (const held of holders.values()) for (const [at, left] of held.entries()) for (const right of held.slice(at + 1)) shared.set(`${String(left)} ${String(right)}`, (shared.get(`${String(left)} ${String(right)}`) ?? 0) + 1)
    return [...shared].flatMap(([pair, runs]) => {
        const [left = 0, right = 0] = pair.split(" ").map(Number)
        const [first, second] = [truths[left], truths[right]]
        const least = Math.min(counts[left] ?? 0, counts[right] ?? 0)
        if (first === undefined || second === undefined || least < MIN_RUNS || runs / least < SAME_SHARE || !meet(first, second)) return []
        return [finding("truth-twice", second.file, `answers in the words of ${first.file}: say it once and name its path`)]
    })
}

const DOMAIN_NAMES = DOMAINS.join("|")
/** Not the folder contexts/ of the CLI's own code, `shared/contexts/` or a relative `./contexts/`. */
const OWN = "(?<![\\w-]|[^.]/|(?<!\\.)\\./)"
/** A path that names a truth, a folder of truths, a flow or another file of contexts/, in backticks or with `contexts/` before it. A whole name of it may be left to the task, `<family>`; `release/candidate-<version>` is a branch, and a hook is named with its `.yaml`, since `hooks/` is a folder of a front end too. */
const NAMED = new RegExp(`\`((?:${DOMAIN_NAMES}|flows)(?:/(?:<[\\w-]+>|[\\w.-]+))+(?::[\\w-]+)?|hooks/[\\w-]+\\.yaml)\`|${OWN}contexts/([\\w./-]*[\\w-])`, "g")
const PRINTED_NAME = /^(?:DNA(?:-[A-Z0-9]+)+|R\d+|hfs\/rule\/[\w.-]+\/[\w.-]+)$/

/** Every name `NAMED` finds in a text, once. */
const namedIn = (text: string): string[] => [...new Set([...text.matchAll(NAMED)].flatMap((match) => match[1] ?? match[2] ?? []))]

/** Says of a name whether a truth, a folder of truths, a flow, a page of the index or a file of the harness has it; one that leaves a part to the task (`grammar/<family>/look`) fits a truth. */
const resolver = (knowledge: string, tree: TruthTree): ((name: string) => boolean) => {
    const known = new Set<string>(["index"])
    for (const truth of tree.truths) {
        for (const name of namesOf(truth)) {
            known.add(name)
            for (const { row } of truth.doc.rows ?? []) if (row !== undefined) known.add(`${name}:${row}`)
        }
        known.add(truth.file)
        for (let at = posix.dirname(truth.file); at !== "."; at = posix.dirname(at)) known.add(at)
    }
    return (name) => {
        const plain = name.replace(/^contexts\//, "").replace(/\/$/, "")
        if (isOpen(plain)) return tree.truths.some(({ file }) => fits(plain, file) || fits(plain, file.replace(/\.yaml$/, "/")))
        return known.has(plain) || existsSync(join(knowledge, plain)) || existsSync(join(knowledge, `${plain}.yaml`)) || ["", ".yaml"].some((end) => existsSync(join(knowledge, "..", `${name}${end}`)))
    }
}

/** `see` and the paths in a truth's words name what is there; `held` names a law or a rule only when it exists. */
const nameFindings = (tree: TruthTree, isThere: (name: string) => boolean, isRule: (id: string) => boolean): TruthFinding[] =>
    tree.truths.flatMap((truth) => {
        const { doc, file, name } = truth
        const held = (doc.held ?? []).map((one) => one.split(": ")[0] ?? "").filter((one) => PRINTED_NAME.test(one) && !isThere(one) && !isRule(one))
        return [
            ...(doc.see ?? []).filter((one) => !isThere(one) && !isRule(one)).map((one) => `see names ${one}, which is no truth and no file`),
            ...namedIn(JSON.stringify({ ...doc, see: undefined })).filter((one) => !isThere(one)).map((one) => `names ${one}, which is no truth and no file`),
            ...held.map((one) => `held names ${one}, which no file of contexts/ has`),
            ...((doc.see ?? []).includes(name) ? ["see names itself"] : []),
        ].map((detail) => finding("truth-see", file, detail))
    })

/** What a flow, a hook or the head of a folder names in any of its words or comments is there. */
const wordFindings = (knowledge: string, { abouts }: TruthTree, { flows, hooks }: FlowTree, isThere: (name: string) => boolean): TruthFinding[] =>
    [...[...flows, ...hooks].map(({ file }) => posix.join("..", file)), ...[...abouts.keys()].map((folder) => `${folder}/about.yaml`)].flatMap((file) =>
        namedIn(readFileSync(join(knowledge, file), "utf8")).filter((one) => !isThere(one)).map((one) => finding("truth-see", file, `names ${one}, which is no truth and no file`)),
    )

/** A law names roles of the Grammar, and the truth that says why it stands. */
const lawFindings = (tree: TruthTree, isThere: (name: string) => boolean): TruthFinding[] => {
    const roles = new Set([ROOT_ROLE, ...tree.truths.filter((truth) => truth.kind === "role").map((truth) => truth.short)])
    return tree.truths
        .filter((truth) => truth.kind === "law")
        .flatMap(({ file, doc }) => {
            const { role, owner } = doc.data as LawData
            const lost = [role].flat().filter((one) => !roles.has(one)).map((one) => `names the role ${one}, and grammar/role/ has no such file`)
            return [...lost, ...(isThere(owner) ? [] : [`names its owner ${owner}, which is no truth: a red law sends the reader there`])].map((detail) => finding("truth-see", file, detail))
        })
}

/** The look files of the first family and of each other: the same names, each with the same question. */
const lookFindings = (tree: TruthTree): TruthFinding[] => {
    const looksOf = (family: string): Map<string, Truth> => new Map(tree.truths.filter((truth) => truth.family === family && truth.kind === "look").map((truth) => [truth.file.slice(`grammar/${family}/look/`.length), truth]))
    const [first, ...others] = tree.families.map((family) => ({ family, looks: looksOf(family) }))
    if (first === undefined) return []
    const unpaired = (own: ReadonlyMap<string, Truth>, other: ReadonlyMap<string, Truth>, family: string): TruthFinding[] =>
        [...own].filter(([name]) => !other.has(name)).map(([name, truth]) => finding("look-pair", truth.file, `has no pair grammar/${family}/look/${name}: every family says how it draws each thing`))
    return others.flatMap(({ family, looks }) => [
        ...unpaired(first.looks, looks, family),
        ...unpaired(looks, first.looks, first.family),
        ...[...looks].flatMap(([name, truth]) => {
            const pair = first.looks.get(name)
            return pair === undefined || pair.doc.ask === truth.doc.ask ? [] : [finding("look-pair", truth.file, `asks otherwise than ${pair.file}: the pair keeps one \`ask\`, only the answer differs`)]
        }),
    ])
}

/** The pages written by hand, and the yaml files no reader takes. */
const strayFindings = (knowledge: string): TruthFinding[] => [
    ...["flows", "hooks"].flatMap((folder) => filesUnder(join(knowledge, "..", folder), /\.md$/)).map((path) => finding("page-by-hand", relative(knowledge, path).replaceAll("\\", "/"), "is a page among the flows and hooks: each of them is a yaml file, and what holds is a truth of contexts/")),
    ...filesUnder(knowledge, /\.(?:md|ya?ml)$/)
        .map((path) => relative(knowledge, path).replaceAll("\\", "/"))
        .flatMap((file) => {
            const folder = file.split("/")[0] ?? ""
            if (folder === "index") return []
            if (file.endsWith(".md")) return [finding("page-by-hand", file, "is a page outside contexts/index/: write each truth of it as a yaml file of its domain and delete the page")]
            return (DOMAINS as readonly string[]).includes(folder) ? [] : [finding("truth-form", file, `lies in no domain: contexts/ holds ${DOMAINS.join("/, ")}/ and index/`)]
        }),
]

/** What outside contexts/ names a truth: what an agent, a person or a lint message reads; specs make up their own names. */
const READERS: readonly (readonly [folder: string, accept: RegExp])[] = [
    ["skills", /\.md$/],
    ["infra", /\.(?:md|ya?ml)$/],
    [".github", /\.(?:md|ya?ml|mts)$/],
    ["cli/src", /(?<!\.test)\.ts$/],
    ["packages", /(?<!\.spec|\.test|\.d|CHANGELOG)\.(?:ts|mts|tsx|css|md|ya?ml|json)$/],
]
const READER_FILES = ["AGENTS.md", "CONTRIBUTING.md", "README.md", "cli/README.md"]
const CITED = new RegExp(`${OWN}contexts/[\\w./-]*[\\w-]|(?<![\\w/-])(?:(?:\\.\\./)+)?(?:flows|hooks)/[\\w-]+\\.yaml`, "g")

/** The names of contexts/, flows/ and hooks/ other files of the harness use that lead nowhere; one cut off before a `<side>` and an import are no names. */
const readerFindings = (knowledge: string, isThere: (name: string) => boolean): TruthFinding[] => {
    const root = join(knowledge, "..").replaceAll("\\", "/")
    const files = [...READER_FILES.map((file) => `${root}/${file}`).filter((file) => existsSync(file)), ...READERS.flatMap(([folder, accept]) => filesUnder(join(root, folder), accept))]
    return files
        .filter((file) => !file.includes("/dist/"))
        .flatMap((file) => {
            const lost = [...new Set((readFileSync(file, "utf8").match(CITED) ?? []).map((name) => name.replace(/^(?:\.\.\/)+/, "")).filter((name) => !/(?:-|\.js)$/.test(name) && !isThere(name)))]
            return lost.map((name) => finding("truth-see", `../${posix.relative(root, file)}`, `names ${name}, which is not there`))
        })
}

/** What the gate needs beside the tree: the flows and hooks, the commands of this build, and the ids of the rules (a `see` or `held` may name one). */
export interface TruthContext {
    readonly flows: FlowTree
    readonly verbs: readonly AnyVerb[]
    readonly isRule: (id: string) => boolean
}

/** Everything wrong with the truths under `knowledge` (contexts/), with the flows and hooks beside it and with what the harness calls them. */
export const judgeTruths = (knowledge: string, tree: TruthTree, { flows, verbs, isRule }: TruthContext): TruthFinding[] => {
    const isThere = resolver(knowledge, tree)
    return [
        ...tree.faults.map((fault) => finding("truth-form", fault.file, fault.detail)),
        ...formFindings(tree),
        ...typeFindings(tree),
        ...longFindings(tree),
        ...askedTwice(tree.truths),
        ...answeredTwice(tree.truths),
        ...nameFindings(tree, isThere, isRule),
        ...wordFindings(knowledge, tree, flows, isThere),
        ...lawFindings(tree, isThere),
        ...lookFindings(tree),
        ...strayFindings(knowledge),
        ...readerFindings(knowledge, isThere),
        ...judgeFlows(knowledge, tree, flows, verbs),
    ]
}
