import { existsSync, readFileSync } from "node:fs"
import { dirname, join, posix, relative, resolve } from "node:path"
import { readTruthTree } from "./truth-tree.js"
import type { Truth } from "./truth-tree.js"

/**
 * Which truths of contexts/ hold for one file: the edit hook of `host guard` names them before the file is written, since an agent that does not
 * know a rule exists never looks for it. A truth says so itself (`paths`, globs from the root of the harness, or `<app>/...` for a file of an app;
 * `edits`, words of which the edited text has to hold one), and for the parts of the Grammar the place of the code says it.
 *
 * A list nobody reads helps nobody, so it is narrowed three times: a truth counts only when its path matches and, where it has `edits`, the text
 * speaks of it; the closest path comes first, then the truth that shares most words with the text; and only the first few are named with their
 * question: what the job has to have settled, the moments (what to do), the rules (what holds). The rest are named by id, on one line of ten.
 */
const SHOWN = { job: 1, moment: 2, truth: 4, rest: 6 } as const

const APP = "<app>/"
const GRAMMAR = "packages/grammar/src"

/** One reason a truth holds for a file: a glob, and what the edited text must hold as well. */
interface Watch {
    readonly glob: string
    readonly text?: RegExp
}

/** A truth that holds for a file, and how close its glob is to it. */
interface Match {
    readonly truth: Truth
    readonly close: number
    readonly shared: number
}

const escaped = (word: string): string => word.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)
const strings = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [])
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()

/** The class names of a component's own section in a sheet: `.starci-core-surface-card`, its parts included, never `.starci-core-surface-card-list`. */
const classOf = (names: readonly string[]): RegExp => new RegExp(`starci-[a-z-]*?(?:${names.map(escaped).join("|")})(?![a-z0-9-])`)

/** What the code's own place says: a role and its components' folders and sections, a vendor file and its wrappers, a look and its family's sheets. */
const watchesOfPlace = (truth: Truth): readonly Watch[] => {
    if (truth.kind === "role") {
        const names = strings(truth.doc.renderers)
        return [...names.map((name) => ({ glob: `${GRAMMAR}/**/${name}/**` })), { glob: `${GRAMMAR}/**/*.css`, text: classOf(names.map(kebab)) }]
    }
    if (truth.kind === "vendor") return (Array.isArray(truth.doc.wrappers) ? (truth.doc.wrappers as readonly { readonly file: string }[]) : []).map(({ file }) => ({ glob: `${GRAMMAR}/${file}` }))
    if (truth.kind === "look") return [{ glob: `${GRAMMAR}/${truth.family ?? ""}/*.css`, text: classOf([truth.id.split(".")[2] ?? ""]) }]
    return []
}

const watchesOf = (truth: Truth): readonly Watch[] => {
    const edits = strings(truth.doc.edits)
    const text = edits.length === 0 ? {} : { text: new RegExp(edits.map(escaped).join("|")) }
    return [...strings(truth.doc.paths).map((glob) => ({ glob, ...text })), ...watchesOfPlace(truth)]
}

/** How much of a glob is written out: the more of it, the closer the truth stands to the file. */
const written = (glob: string): number => glob.replace(/\*+|\{[^}]*\}/g, "").length

const wordsOf = (text: string): ReadonlySet<string> => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])

/** The truths that hold for `path` when it gets `text`, the closest first: `path` from the root of the harness, or `<app>/...`. */
export const truthsForFile = (truths: readonly Truth[], path: string, text: string): readonly Truth[] => {
    const words = wordsOf(text)
    const matches = truths.flatMap((truth): Match[] => {
        const close = watchesOf(truth).filter((watch) => posix.matchesGlob(path, watch.glob) && (watch.text?.test(text) ?? true)).map((watch) => written(watch.glob))
        if (close.length === 0) return []
        const own = wordsOf(`${truth.id} ${truth.doc.ask ?? ""} ${truth.doc.answer ?? ""}`)
        return [{ truth, close: Math.max(...close), shared: [...own].filter((word) => words.has(word)).length }]
    })
    return matches.sort((left, right) => right.close - left.close || right.shared - left.shared).map(({ truth }) => truth)
}

/** The nearest tree at or above the folder of `file` that declares itself in hfs.json, and whether it is the harness. */
const treeOf = (file: string): { readonly root: string; readonly runtime: boolean } | undefined => {
    for (let at = dirname(file); ; at = dirname(at)) {
        const declaration = join(at, "hfs.json")
        if (existsSync(declaration)) return { root: at, runtime: /"kind"\s*:\s*"runtime"/.test(readFileSync(declaration, "utf8")) }
        if (dirname(at) === at) return undefined
    }
}

/** The truths of one edit: the folder contexts/ they stand in, and themselves, the closest first. */
export interface EditTruths {
    readonly contexts: string
    readonly truths: readonly Truth[]
}

/** The truths to know before `file` gets `text`: of the harness tree it lies in, or for an app's file of the harness at `runtime`. A file of no declared tree has none. */
export const truthsOfEdit = (file: string, text: string, runtime: string): EditTruths => {
    const at = resolve(file)
    const tree = treeOf(at)
    const contexts = join(tree?.runtime === true ? tree.root : runtime, "contexts").replaceAll("\\", "/")
    if (tree === undefined) return { contexts, truths: [] }
    const path = relative(tree.root, at).replaceAll("\\", "/")
    return { contexts, truths: truthsForFile(readTruthTree(contexts).truths, tree.runtime ? path : `${APP}${path}`, text) }
}

const line = (truth: Truth): string => `- ${truth.file}: ${String(truth.doc.ask ?? truth.doc.when ?? truth.doc.title ?? truth.id)}`

/** The three groups of the list, in the order they are said. */
const groupOf = (truth: Truth): Exclude<keyof typeof SHOWN, "rest"> => (truth.kind === "job" || truth.kind === "moment" ? truth.kind : "truth")

/** What the hook says of an edit, in ten lines at most: the truths to open with their question, the rest by id; undefined when nothing holds. */
export const sayTruths = ({ contexts, truths }: EditTruths): string | undefined => {
    if (truths.length === 0) return undefined
    const groups = (["job", "moment", "truth"] as const).map((group) => ({ most: SHOWN[group], held: truths.filter((truth) => groupOf(truth) === group) }))
    const rest = groups.flatMap(({ most, held }) => held.slice(most)).map((truth) => truth.id)
    const more = rest.length === 0 ? [] : [`Also: ${rest.slice(0, SHOWN.rest).join(", ")}${rest.length > SHOWN.rest ? ` and ${String(rest.length - SHOWN.rest)} more` : ""}.`]
    return [`These hold for this file. Open the ones that fit your change in ${contexts}/, unless you have for this change:`, ...groups.flatMap(({ most, held }) => held.slice(0, most).map(line)), ...more].join("\n")
}
