/**
 * The one door from a rule of this canon to code that may stand in another file: a declaration, a source file of the program, a walk
 * of every source, a resolved module. Every road through it writes down which file the running rule was handed, so the result cache of
 * `starci app check --gate lint` can judge that rule again only when a file it really read moved.
 *
 * The notes lie on `globalThis[Symbol.for("starci.foreign-reads")]`: linted file, then rule id, then the files (absolute, posix) the
 * rule was handed, `*` for a walk of every source. Installed packages are left out: the lock file answers for them. A file is noted
 * when it is handed out, so a search that opened it and found nothing is noted too.
 *
 * `lib/cross-file-doors.spec.ts` refuses every other road, so a note that is missing cannot hide behind a raw call.
 */
import ts from "typescript"
import type { TSESLint } from "@typescript-eslint/utils"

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

// a canon may carry a door module of its own, and one canon calls the readers of another: what is running is one for all of them, as the notes are
const current = (): Now => {
    const host = globalThis as { [NOW]?: Now }
    host[NOW] ??= { running: null, collectors: [] }
    return host[NOW]
}

const note = (target: string): void => {
    const file = posix(target)
    if (file.includes("/node_modules/")) return
    const { running, collectors } = current()
    for (const collector of collectors) collector.add(file)
    if (running === null || file === running.file) return
    let rules = reads().get(running.file)
    if (rules === undefined) reads().set(running.file, rules = new Map())
    let files = rules.get(running.rule)
    if (files === undefined) rules.set(running.rule, files = new Set())
    files.add(file)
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
