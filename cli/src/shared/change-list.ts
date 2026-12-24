import { posix } from "node:path"
import type { Flow } from "./flow-tree.js"
import { holdingsFor } from "./truth-paths.js"

/**
 * What a change holds, for whoever has to ask where each thing comes from: every changed file with the flows whose `paths` hold it, and what the
 * change adds that was not there. It reads the text of `git diff`, judges nothing and refuses nothing. Pure.
 */

/** The kinds of new things, in the order they are shown. */
const KINDS = ["component", "route", "picture", "text", "dependency", "key", "table", "column", "operation", "number"] as const
export type NewKind = (typeof KINDS)[number]

export interface NewThing {
    readonly kind: NewKind
    readonly what: string
    readonly file: string
}

export interface ChangeList {
    readonly files: readonly { readonly file: string; readonly flows: readonly string[] }[]
    readonly news: readonly NewThing[]
}

/** One changed file: the path it was moved from, whether it is made or deleted, and the lines the change adds and takes. */
interface Changed {
    readonly file: string
    readonly from: string | undefined
    readonly isNew: boolean
    readonly isGone: boolean
    readonly added: readonly string[]
    readonly gone: readonly string[]
}

const changedOf = (diff: string): Changed[] =>
    diff.split(/^diff --git /mu).slice(1).flatMap((part) => {
        const file = /^a\/.* b\/(.+)$/mu.exec(part)?.[1]
        if (file === undefined) return []
        const body = part.search(/^@@/mu)
        const head = body < 0 ? part : part.slice(0, body)
        const lines = body < 0 ? [] : part.slice(body).split("\n")
        const of = (sign: string): string[] => lines.filter((line) => line.startsWith(sign)).map((line) => line.slice(1).trim())
        return [{ file, from: /^rename from (.+)$/mu.exec(head)?.[1], isNew: /^new file/mu.test(head), isGone: /^deleted file/mu.test(head), added: of("+"), gone: of("-") }]
    })

/** The groups of `pattern` in `lines`. */
const found = (lines: readonly string[], pattern: RegExp): string[] => lines.flatMap((line) => [...line.matchAll(pattern)].map((match) => match.slice(1).join(": ")))

/** What a file is by itself: a component goes by its folder, a route and a picture by their path. */
const ownThing = (file: string): { readonly kind: NewKind; readonly what: string } | undefined => {
    if (/(?:^|\/)components\/[^/]+\/[^/]+\/index\.tsx$/u.test(file)) return { kind: "component", what: posix.basename(posix.dirname(file)) }
    if (/(?:^|\/)app\/.*(?:page\.tsx|route\.ts)$/u.test(file)) return { kind: "route", what: file }
    return /^(?:statics|.*\/public)\/.*\.(?:png|jpe?g|webp|avif|gif|svg|mp4|webm)$/u.test(file) ? { kind: "picture", what: file } : undefined
}

/** Where the lines of a file can add a thing, and how it is written there. */
const WRITTEN: readonly { readonly kind: NewKind; readonly where: RegExp; readonly pattern: RegExp }[] = [
    { kind: "text", where: /(?:^|\/)messages\/[^/]+\.json$/u, pattern: /"([^"]+)":\s*"([^"\\]*(?:\\.[^"\\]*)*)"/gu },
    { kind: "dependency", where: /(?:^|\/)package\.json$/u, pattern: /"(?!version")(@?[a-z0-9][\w./-]*)":\s*"[~^]?\d+\.\d/gu },
    { kind: "key", where: /(?:^|\/)(?:KEYS\.md|application-stacks\.yaml)$/u, pattern: /\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b/gu },
    { kind: "table", where: /\.sql$/u, pattern: /create table (?:if not exists )?([\w."]+)/giu },
    { kind: "column", where: /\.sql$/u, pattern: /add column (?:if not exists )?([\w"]+)/giu },
    { kind: "operation", where: /(?:^|\/)schema\.graphql$/u, pattern: /^(\w+)(?:\([^)]*\))?:/gu },
    // a number of two digits or more that stands by itself: a name, a date or the class of a style has none, nor a line of comment
    { kind: "number", where: /^(?!.*(?:\.spec\.|\.test\.|\/__tests__\/)).*\.tsx?$/u, pattern: /(?<!^(?:\/\/|\/?\*).*)(?:^|[\s(,:=<>*/+[])(-?(?:\d[\d_]*\d|\d+\.\d+))(?![\w.-])/gu },
    // one digit says something only by its name: a constant, or a key of a setting somebody wrote (a hash or a version is none)
    { kind: "number", where: /^(?!.*(?:\.spec\.|\.test\.|\/__tests__\/)).*\.tsx?$/u, pattern: /^(?:export )?const (\w+)(?:: number)? = (-?\d)(?![\w.])/gu },
    { kind: "number", where: /^(?!(?:.*\/)?(?:messages|gallery|canvas)\/).*\.(?:ya?ml|json)$/u, pattern: /^(?:- )?"?(?!version\b)([a-z_]+)"?: (-?\d+(?:\.\d+)?)(?=,?(?:\s*#.*)?$)/giu },
]

/** Lines a machine wrote are nobody's choice. */
const isGenerated = (file: string): boolean => /(?:^|\/)(?:package-lock\.json|generated\/.*|.*\.generated\.\w+|\.cache\/.*|\.starcistacks\/cache\/.*)$/u.test(file)

/** What `diff` (the text of `git diff`) changes in a tree: `app` when it is an app, whose files the flows name as `<app>/...`. */
export const changeList = (diff: string, flows: readonly Flow[], app: boolean): ChangeList => {
    const changed = changedOf(diff).filter(({ file }) => !isGenerated(file))
    // Compared with what the whole change takes away: a thing that only moved to another file is not new.
    const gone = new Map(WRITTEN.map((written) => [written, new Set(changed.filter(({ file }) => written.where.test(file)).flatMap((one) => found(one.gone, written.pattern)))]))
    const news = changed.filter(({ isGone }) => !isGone).flatMap((one) => {
        const own = one.isNew || one.from !== undefined ? ownThing(one.file) : undefined
        const isMoved = own !== undefined && one.from !== undefined && ownThing(one.from)?.what === own.what
        return [
            ...(own === undefined || isMoved ? [] : [{ ...own, file: one.file }]),
            ...WRITTEN.filter(({ where }) => where.test(one.file)).flatMap((written) => [...new Set(found(one.added, written.pattern))].filter((what) => gone.get(written)?.has(what) !== true).map((what) => ({ kind: written.kind, what, file: one.file }))),
        ]
    })
    return {
        files: changed.map(({ file }) => ({ file, flows: holdingsFor(flows, [], app ? `<app>/${file}` : file, "").map(({ name }) => name.replace("flows/", "")) })),
        news: news.sort((left, right) => KINDS.indexOf(left.kind) - KINDS.indexOf(right.kind)),
    }
}

/**
 * The most lines the list is shown whole in. Of fourteen landings of an app those of up to 16 files came to 28 lines at most, those of 48 files and more to 137
 * and more: nothing lies between, and nobody reads the second.
 */
const READABLE = 40

const counted = (names: readonly string[]): string => [...Map.groupBy(names, (name) => name)].map(([name, held]) => `${name} ${String(held.length)}`).join(", ")

/** The list in lines: whole while it can be read at a glance, else the counts, and in `whole` where the rest of it stands. Nothing changed says nothing. */
export const sayChanges = ({ files, news }: ChangeList, whole: string): string[] => {
    if (files.length === 0) return []
    const flowOf = (flows: readonly string[]): string => flows[0] ?? "no flow"
    if (files.length + news.length <= READABLE) return [...files.map(({ file, flows }) => `${flowOf(flows)}: ${file}`), ...news.map(({ kind, what, file }) => `new ${kind}: ${what}${what === file ? "" : ` (${file})`}`)]
    return [
        `${String(files.length)} files changed: ${counted(files.map(({ flows }) => flowOf(flows)))}`,
        `${String(news.length)} new things${news.length === 0 ? "" : `: ${counted(news.map(({ kind }) => kind))}`}; each by name in ${whole}`,
    ]
}
