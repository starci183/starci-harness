/**
 * The one door from a rule of this canon to code that may stand in another file: a declaration, a source file of the program, a walk
 * of every source, a resolved module. Every road through it writes down which file the running rule was handed, so the result cache of
 * `starci app check --gate lint` can judge that rule again only when a file it really read moved.
 *
 * The notes lie on `globalThis[Symbol.for("starci.foreign-reads")]`: linted file, then rule id, then the files (absolute, posix) the
 * rule was handed, `*` for a walk of every source, `?` and the JSON of its query for a walk that names the sources it wants. Installed packages are left out: the lock file answers for them. A file is noted
 * when it is handed out, so a search that opened it and found nothing is noted too.
 *
 * `cross-file-doors.spec.ts` refuses every other road, so a note that is missing cannot hide behind a raw call.
 */
import ts from "typescript"
import type { TSESLint } from "@typescript-eslint/utils"
import { braceVariants, globExpression } from "@starci/hfs/runtime/scripts/lib/glob.mjs"

/** The notes of one process: linted file, rule id, files read. */
export type ForeignReads = Map<string, Map<string, Set<string>>>

const READS = Symbol.for("starci.foreign-reads")
const EVERY_SOURCE = "*"

/** The notes every canon of this process shares. */
const reads = (): ForeignReads => {
    const host = globalThis as { [READS]?: ForeignReads }
    host[READS] ??= new Map()
    return host[READS]
}

const posix = (file: string): string => file.replace(/\\/g, "/")

/** The rule and file being judged. */
interface Judged {
    readonly file: string
    readonly rule: string
}

/** What is being judged now: the rule and file (null outside a wrapped rule) and the memos being computed, the innermost last. */
interface Now {
    running: Judged | null
    readonly collectors: Set<string>[]
}

const NOW = Symbol.for("starci.foreign-running")

// each canon carries a copy of this file, and one canon calls the readers of another: what is running is one for all of them, as the notes are
const current = (): Now => {
    const host = globalThis as { [NOW]?: Now }
    host[NOW] ??= { running: null, collectors: [] }
    return host[NOW]
}

/** The notes of the running rule on the linted file. */
const notesOf = ({ file, rule }: Judged): Set<string> => {
    let rules = reads().get(file)
    if (rules === undefined) reads().set(file, rules = new Map())
    let files = rules.get(rule)
    if (files === undefined) rules.set(rule, files = new Set())
    return files
}

const note = (target: string): void => {
    const file = posix(target)
    if (file.includes("/node_modules/")) return
    const { running, collectors } = current()
    for (const collector of collectors) collector.add(file)
    if (running === null || file === running.file) return
    notesOf(running).add(file)
}

const during = <T>(judged: Judged, run: () => T): T => {
    const now = current()
    const before = now.running
    now.running = judged
    try {
        return run()
    } finally {
        now.running = before
    }
}

const wrapped = new WeakSet<object>()

type AnyRule = TSESLint.RuleModule<string, readonly unknown[]>

/**
 * The rules, each running under its own name: `create` and every listener it returns. The rule object is changed in place, so the
 * object a law module exports, the one the plugin publishes and the one a spec runs stay one object.
 */
export const noted = <R extends object>(rules: R): R => {
    for (const rule of Object.values(rules) as AnyRule[]) {
        if (wrapped.has(rule)) continue
        wrapped.add(rule)
        const create = rule.create
        rule.create = (context) => {
            const judged = { file: posix(context.filename), rule: context.id }
            const listeners = during(judged, () => create.call(rule, context))
            return Object.fromEntries(Object.entries(listeners).map(([selector, listener]) => [
                selector,
                typeof listener === "function"
                    ? (...args: unknown[]) => during(judged, () => (listener as (...all: unknown[]) => void)(...args))
                    : listener,
            ])) as TSESLint.RuleListener
        }
    }
    return rules
}

/** Whether a rule runs under its own name (every rule the plugin publishes must). */
export const isNoted = (rule: object): boolean => wrapped.has(rule)

const handed = <D extends ts.Node>(nodes: readonly D[]): readonly D[] => {
    for (const node of nodes) note(node.getSourceFile().fileName)
    return nodes
}

/** The declarations of a symbol; empty for none. */
export const declarationsOf = (symbol: ts.Symbol | undefined | null): readonly ts.Declaration[] => handed(symbol?.getDeclarations() ?? [])

/** The value declaration of a symbol. */
export const valueDeclarationOf = (symbol: ts.Symbol | undefined | null): ts.Declaration | undefined => {
    const declaration = symbol?.valueDeclaration
    if (declaration) handed([declaration])
    return declaration
}

/** The declaration of a signature. */
export const signatureDeclarationOf = (signature: ts.Signature | undefined | null): ts.Signature["declaration"] => {
    const declaration = signature?.declaration
    if (declaration) handed<ts.Node>([declaration])
    return declaration
}

/** The source file a node stands in; undefined for no node. */
export function sourceFileOf(node: ts.Node): ts.SourceFile
export function sourceFileOf(node: ts.Node | undefined): ts.SourceFile | undefined
export function sourceFileOf(node: ts.Node | undefined): ts.SourceFile | undefined {
    const source = node?.getSourceFile()
    if (source) note(source.fileName)
    return source
}

/** Every source of the program; a rule that walks them depends on all of them. */
export const programSourcesOf = (program: ts.Program): readonly ts.SourceFile[] => {
    note(EVERY_SOURCE)
    return program.getSourceFiles()
}

/** What a walk names, as data: globs of paths (each begins with `**\/`, so it holds from any base) and words of which a source holds at least one. */
export interface SourceQuery {
    readonly paths: readonly string[]
    readonly words?: readonly string[]
}

/** A word taken under another name: a file that uses the new name does not spell the word, so no word can tell the files apart. */
const renames = (word: string): RegExp => {
    const name = word.replace(/[$]/gu, "\\$")
    return new RegExp(`\\b${name}\\s+as\\s+(?!${name}\\b)[A-Za-z_$]|\\bexport\\s+(?:default|=)\\s+${name}\\b|\\bimport\\s+[\\w$]+\\s*=\\s*[\\w$.]*\\b${name}\\b`, "u")
}

/** A file a rule is about to open or probe by itself; an absent one is noted as well, since its appearance changes the answer. */
export const noteFile = (file: string): void => note(file)

/** A query: the result cache asks it again of the sources as they are then. A rule that lists a folder by itself names it here. */
export const noteSources = ({ paths, words }: SourceQuery): void => {
    const { running, collectors } = current()
    const entry = `?${JSON.stringify({ paths, words })}`
    for (const collector of collectors) collector.add(entry)
    if (running !== null) notesOf(running).add(entry)
}

/**
 * The sources of the program a query names, installed packages aside, each noted. `words` must be spelled by every source that holds
 * what the rule looks for; where any source takes one of them under another name, the paths alone decide.
 */
export const sourcesMatching = (program: ts.Program, query: SourceQuery): readonly ts.SourceFile[] => {
    noteSources(query)
    const patterns = query.paths.flatMap(braceVariants).map(globExpression)
    const sources = program.getSourceFiles().filter((source) => !source.fileName.includes("/node_modules/"))
    let held = sources.filter((source) => patterns.some((pattern) => pattern.test(source.fileName)))
    const { words } = query
    if (words !== undefined && !words.some((word) => {
        const form = renames(word)
        return sources.some((source) => source.text.includes(word) && form.test(source.text))
    })) held = held.filter((source) => words.some((word) => source.text.includes(word)))
    for (const source of held) note(source.fileName)
    return held
}

/** One source of the program by its path; an absent one is noted as well, since its appearance changes the answer. */
export const sourceFileAt = (program: ts.Program, file: string): ts.SourceFile | undefined => {
    note(file)
    return program.getSourceFile(file)
}

/** The module a specifier written in `from` resolves to. */
export const resolvedModuleOf = (specifier: string, from: string, options: ts.CompilerOptions): ts.ResolvedModuleFull | undefined => {
    const resolved = ts.resolveModuleName(specifier, from, options, ts.sys).resolvedModule
    if (resolved) note(resolved.resolvedFileName)
    return resolved
}

/**
 * A memo shared by many linted files, kept per `owner` (the program, a view) and `key`. What was read while a value was computed is
 * written down again for every file that takes the value later, so the first linted file is not the only one that carries the note.
 */
export const foreignMemo = <V>(): ((owner: object, compute: () => V, key?: string) => V) => {
    const kept = new WeakMap<object, Map<string, { readonly value: V; readonly read: ReadonlySet<string> }>>()
    return (owner, compute, key = "") => {
        let byKey = kept.get(owner)
        if (byKey === undefined) kept.set(owner, byKey = new Map())
        const hit = byKey.get(key)
        if (hit !== undefined) {
            for (const file of hit.read) note(file)
            return hit.value
        }
        const read = new Set<string>()
        const { collectors } = current()
        collectors.push(read)
        try {
            const value = compute()
            byKey.set(key, { value, read })
            return value
        } finally {
            collectors.pop()
        }
    }
}
