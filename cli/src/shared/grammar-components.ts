import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { z } from "zod"
import { Refusal } from "./errors.js"

/**
 * The components @starci/grammar exports, each with the line of its JSDoc: how a component is used stands beside its code, and this is
 * how it is found. A harness checkout is read from its sources, an installed package from its `.d.ts` files.
 */

/** Where the Grammar was found, and which of its two forms is read. */
export interface GrammarPlace {
    readonly dir: string
    readonly source: boolean
}

/** One component: its name, its line, the family entry that exports it and the specifier that imports it. */
export interface GrammarComponent {
    readonly name: string
    readonly line: string
    readonly family: string
    readonly from: string
}

const PACKAGE = "@starci/grammar"
const manifestSchema = z.object({ name: z.string(), exports: z.record(z.string(), z.unknown()) })
const typedSchema = z.object({ types: z.string() })

const manifestOf = (dir: string): z.infer<typeof manifestSchema> | undefined => {
    const file = join(dir, "package.json")
    if (!existsSync(file)) return undefined
    const read = manifestSchema.safeParse(JSON.parse(readFileSync(file, "utf8")))
    return read.data?.name === PACKAGE ? read.data : undefined
}

/** The Grammar at or above `from`: a harness checkout's package, or one installed there or in its `fe/`. */
export const findGrammar = (from: string): GrammarPlace | undefined => {
    for (let at = from; ; at = dirname(at)) {
        const own = join(at, "packages", "grammar")
        if (manifestOf(own) !== undefined && existsSync(join(own, "src"))) return { dir: own, source: true }
        for (const installed of [join(at, "node_modules", PACKAGE), join(at, "fe", "node_modules", PACKAGE)]) if (manifestOf(installed) !== undefined) return { dir: installed, source: false }
        if (dirname(at) === at) return undefined
    }
}

/** A declaration with the JSDoc before it, `//` lines between them allowed. */
const DECLARED = /(\/\*\*(?:(?!\*\/)[\s\S])*?\*\/[ \t]*\r?\n(?:[ \t]*\/\/[^\n]*\n)*)?^(export )?(?:declare )?(?:const|function|class) ([A-Za-z_$][\w$]*)([^\n]*)/gm
const STAR = /^export \* from ["'](\.[^"']*)["']/gm
const NAMED = /^export \{([^}]*)\}(?:\s*from ["'](\.[^"']*)["'])?/gm

/** A component is named in PascalCase; `STARCI_CORE_DNA` and `coreGrammar` are none. */
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/

/** The line a component is chosen by: the one that says when to use it, else the first of its JSDoc. */
export const lineOfDoc = (doc: string): string => {
    const lines = doc
        .replace(/^\s*\/\*\*/, "")
        .replace(/\*\/\s*(?:\/\/[^\n]*\s*)*$/, "")
        .split("\n")
        .map((line) => line.replace(/^\s*\*?\s?/, "").trim())
        .filter((line) => line !== "" && !line.startsWith("@"))
    return lines.find((line) => line.startsWith("Use when")) ?? lines[0] ?? ""
}

const fileOf = (from: string, specifier: string, source: boolean): string | undefined => {
    const base = join(dirname(from), specifier.replace(/\.(?:js|ts|tsx)$/, ""))
    const ends = source ? [".ts", ".tsx", "/index.ts", "/index.tsx"] : [".d.ts", "/index.d.ts"]
    return ends.map((end) => `${base}${end}`).find((file) => existsSync(file))
}

/** What one module exports as a value named like a component, each with its line; `false` marks a name the family says it does not have. */
const exportsOf = (file: string, source: boolean, seen: Map<string, ReadonlyMap<string, string | false>>): ReadonlyMap<string, string | false> => {
    const known = seen.get(file)
    if (known !== undefined) return known
    const out = new Map<string, string | false>()
    seen.set(file, out)
    const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n")
    const local = new Map<string, string | false>()
    for (const [, doc = "", exported, name = "", rest = ""] of text.matchAll(DECLARED)) {
        if (!COMPONENT.test(name) || !/[a-z]/.test(name) || /\bContext\b|createContext/.test(rest)) continue
        const line = /\bNotInOffsetPop\b/.test(rest) ? false : lineOfDoc(doc)
        local.set(name, line)
        if (exported !== undefined) out.set(name, line)
    }
    const module = (specifier: string): ReadonlyMap<string, string | false> => {
        const at = fileOf(file, specifier, source)
        return at === undefined ? new Map() : exportsOf(at, source, seen)
    }
    // a name said here or listed by name wins over what `export *` brings
    for (const [, specifier = ""] of text.matchAll(STAR)) for (const [name, line] of module(specifier)) if (!out.has(name)) out.set(name, line)
    for (const [, list = "", specifier] of text.matchAll(NAMED)) {
        const from = specifier === undefined ? local : module(specifier)
        for (const item of list.split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("type "))) {
            const [name = "", alias = name] = item.split(/\s+as\s+/)
            const line = from.get(name)
            if (line !== undefined) out.set(alias, line)
        }
    }
    return out
}

/** The families of a Grammar: the entries `./core`, `./offset-pop` of its package, each with its `ext` entries; `common` is in both. */
export const familiesOf = (place: GrammarPlace): readonly string[] =>
    Object.keys(manifestOf(place.dir)?.exports ?? {})
        .flatMap((key) => /^\.\/([a-z-]+)$/.exec(key)?.[1] ?? [])
        .filter((family) => family !== "common")

/** The components of one family (its entry and its `ext` entries), sorted by name, each listed once. */
export const componentsOf = (place: GrammarPlace, family: string): readonly GrammarComponent[] => {
    const entries = Object.entries(manifestOf(place.dir)?.exports ?? {}).flatMap(([key, value]) => {
        const types = typedSchema.safeParse(value).data?.types
        if (types === undefined || !(key === `./${family}` || key.startsWith(`./${family}/`))) return []
        const file = place.source ? join(place.dir, types.replace("./dist/", "src/").replace(/\.d\.ts$/, ".ts")) : join(place.dir, types)
        const found = [file, `${file}x`].find((one) => existsSync(one))
        return found === undefined ? [] : [{ from: `${PACKAGE}${key.slice(1)}`, file: found }]
    })
    if (entries.length === 0) throw new Refusal("GRAMMAR_NO_FAMILY", `${place.dir} has no entry of the family ${family}: it exports ${familiesOf(place).join(", ")}`)
    const seen = new Map<string, ReadonlyMap<string, string | false>>()
    const out = new Map<string, GrammarComponent>()
    for (const { from, file } of entries) for (const [name, line] of exportsOf(file, place.source, seen)) if (line !== false && !out.has(name)) out.set(name, { name, line, family, from })
    return [...out.values()].sort((left, right) => left.name.localeCompare(right.name, "en"))
}
