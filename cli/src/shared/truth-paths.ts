import { existsSync, readFileSync } from "node:fs"
import { dirname, join, posix, relative, resolve } from "node:path"
import { readFlowTree } from "./flow-tree.js"
import type { Flow } from "./flow-tree.js"
import { readTruthTree } from "./truth-tree.js"
import type { RoleData, Truth, VendorData } from "./truth-tree.js"

/**
 * What of flows/ and contexts/ holds for one file: the edit hook of `host guard` names it before the file is written, since an agent that does not know a rule
 * exists never looks for it. A flow and a truth say so themselves (`paths`, globs from the root of the harness, or `<app>/...` for
 * a file of an app; `edits`, words of which the edited text has to hold one), and for the parts of the Grammar the place of the code says it.
 *
 * A list nobody reads helps nobody, so it is narrowed three times: a truth counts only when its path matches and, where it has `edits`, the text
 * speaks of it; the closest path comes first, then the truth that shares most words with the text; and only the first few are named with their
 * question: the flows it belongs to, the moments (what to do), the rules (what holds). The rest are named alone, on one line of ten.
 */
const SHOWN = { flow: 2, moment: 2, rule: 4, rest: 6 } as const

const APP = "<app>/"
const GRAMMAR = "packages/grammar/src"

/** One reason a truth holds for a file: a glob, and what the edited text must hold as well. */
interface Watch {
    readonly glob: string
    readonly text?: RegExp
}

/** What holds for a file: its name without `.yaml`, its file from the root of the harness, what it says in one line, and whether it is a flow, a procedure or a rule. */
export interface Holding {
    readonly name: string
    readonly file: string
    readonly says: string
    readonly group: Exclude<keyof typeof SHOWN, "rest">
}

/** A truth or a flow with its watches and the words it is about. */
interface Watched extends Holding {
    readonly watches: readonly Watch[]
    readonly about: string
}

/** One that holds for a file, and how close its glob is to it. */
interface Match {
    readonly one: Watched
    readonly close: number
    readonly shared: number
}

const escaped = (word: string): string => word.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()

/** The class names of a component's own section in a sheet: `.starci-core-surface-card`, its parts included, never `.starci-core-surface-card-list`. */
const classOf = (names: readonly string[]): RegExp => new RegExp(`starci-[a-z-]*?(?:${names.map(escaped).join("|")})(?![a-z0-9-])`)

/** What the code's own place says: a role and its components' folders and sections, a vendor file and its wrappers, a look and its family's sheets. */
const watchesOfPlace = (truth: Truth): readonly Watch[] => {
    if (truth.kind === "role") {
        const names = (truth.doc.data as RoleData).renderers
        return [...names.map((name) => ({ glob: `${GRAMMAR}/**/${name}/**` })), { glob: `${GRAMMAR}/**/*.css`, text: classOf(names.map(kebab)) }]
    }
    if (truth.kind === "vendor") return ((truth.doc.data as VendorData).wrappers ?? []).map(({ file }) => ({ glob: `${GRAMMAR}/${file}` }))
    if (truth.kind === "look") return [{ glob: `${GRAMMAR}/${truth.family ?? ""}/*.css`, text: classOf([truth.short.split(".")[0] ?? ""]) }]
    return []
}

const watched = (truth: Truth): Watched => {
    const { ask, answer, paths = [], edits } = truth.doc
    const text = edits === undefined ? {} : { text: new RegExp(edits.map(escaped).join("|")) }
    return {
        name: truth.name,
        file: `contexts/${truth.file}`,
        says: ask ?? truth.name,
        group: truth.kind === "moment" ? "moment" : "rule",
        watches: [...paths.map((glob) => ({ glob, ...text })), ...watchesOfPlace(truth)],
        about: `${truth.name} ${ask ?? ""} ${answer ?? ""}`,
    }
}

const watchedFlow = ({ name, file, when, paths }: Flow): Watched => ({
    name: `flows/${name}`,
    file,
    says: `when ${when}`,
    group: "flow",
    watches: paths.map((glob) => ({ glob })),
    about: when,
})

/** How much of a glob is written out: the more of it, the closer the truth stands to the file. */
const written = (glob: string): number => glob.replace(/\*+|\{[^}]*\}/g, "").length

const wordsOf = (text: string): ReadonlySet<string> => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])

/** What holds for `path` when it gets `text`, the closest first: `path` from the root of the harness, or `<app>/...`. */
export const holdingsFor = (flows: readonly Flow[], truths: readonly Truth[], path: string, text: string): readonly Holding[] => {
    const words = wordsOf(text)
    const matches = [...flows.map(watchedFlow), ...truths.map(watched)].flatMap((one): Match[] => {
        const close = one.watches.filter((watch) => posix.matchesGlob(path, watch.glob) && (watch.text?.test(text) ?? true)).map((watch) => written(watch.glob))
        return close.length === 0 ? [] : [{ one, close: Math.max(...close), shared: [...wordsOf(one.about)].filter((word) => words.has(word)).length }]
    })
    return matches.sort((left, right) => right.close - left.close || right.shared - left.shared).map(({ one }) => ({ name: one.name, file: one.file, says: one.says, group: one.group }))
}

/** The nearest tree at or above the folder of `file` that declares itself in hfs.json, and whether it is the harness. */
const treeOf = (file: string): { readonly root: string; readonly runtime: boolean } | undefined => {
    for (let at = dirname(file); ; at = dirname(at)) {
        const declaration = join(at, "hfs.json")
        if (existsSync(declaration)) return { root: at, runtime: /"kind"\s*:\s*"runtime"/.test(readFileSync(declaration, "utf8")) }
        if (dirname(at) === at) return undefined
    }
}

/** What holds for one edit: the root of the harness that says it, and itself, the closest first. */
export interface EditTruths {
    readonly harness: string
    readonly holdings: readonly Holding[]
}

/** Whether a file can hold for an edit: it names paths, or its own place does. */
const saysWhere = (file: string, text: string): boolean => /^paths:/m.test(text) || /^grammar\/(?:role|vendor|[^/]+\/look)\//.test(file)

/** What to know before `file` gets `text`: of the harness tree it lies in, or for an app's file of the harness at `runtime`. A file of no declared tree has none. */
export const truthsOfEdit = (file: string, text: string, runtime: string): EditTruths => {
    const at = resolve(file)
    const tree = treeOf(at)
    const harness = (tree?.runtime === true ? tree.root : runtime).replaceAll("\\", "/")
    if (tree === undefined) return { harness, holdings: [] }
    const path = relative(tree.root, at).replaceAll("\\", "/")
    return { harness, holdings: holdingsFor(readFlowTree(harness).flows, readTruthTree(join(harness, "contexts"), saysWhere).truths, tree.runtime ? path : `${APP}${path}`, text) }
}

/** What the hook says of an edit, in ten lines at most: the files to open with their question, the rest by name; undefined when nothing holds. */
export const sayTruths = ({ harness, holdings }: EditTruths): string | undefined => {
    if (holdings.length === 0) return undefined
    const groups = (["flow", "moment", "rule"] as const).map((group) => ({ most: SHOWN[group], held: holdings.filter((one) => one.group === group) }))
    const rest = groups.flatMap(({ most, held }) => held.slice(most)).map((one) => one.name)
    const more = rest.length === 0 ? [] : [`Also: ${rest.slice(0, SHOWN.rest).join(", ")}${rest.length > SHOWN.rest ? ` and ${String(rest.length - SHOWN.rest)} more` : ""}.`]
    const lines = groups.flatMap(({ most, held }) => held.slice(0, most).map((one) => `- ${one.file}: ${one.says}`))
    return [`These hold for this file. Open the ones that fit your change in ${harness}/, unless you have for this change:`, ...lines, ...more].join("\n")
}
