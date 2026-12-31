import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { z } from "zod"
import { Refusal } from "./errors.js"

/**
 * The names of the components @starci/grammar exports. A harness checkout is read from its sources, an installed package from its `.d.ts` files.
 */

/** Where the Grammar was found, and which of its two forms is read. */
export interface GrammarPlace {
    readonly dir: string
    readonly source: boolean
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

/** A declared value; group 3 is what follows its name. */
const DECLARED = /^(export )?(?:declare )?(?:const|function|class) ([A-Za-z_$][\w$]*)([^\n]*)/gm
const STAR = /^export \* from ["'](\.[^"']*)["']/gm
const NAMED = /^export \{([^}]*)\}(?:\s*from ["'](\.[^"']*)["'])?/gm

/** A component is named in PascalCase; `STARCI_CORE_DNA` and `coreGrammar` are none. */
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/

const fileOf = (from: string, specifier: string, source: boolean): string | undefined => {
    const base = join(dirname(from), specifier.replace(/\.(?:js|ts|tsx)$/, ""))
    const ends = source ? [".ts", ".tsx", "/index.ts", "/index.tsx"] : [".d.ts", "/index.d.ts"]
    return ends.map((end) => `${base}${end}`).find((file) => existsSync(file))
}

/** What one module exports as a value named like a component; `false` marks a name the family says it does not have. */
const exportsOf = (file: string, source: boolean, seen: Map<string, ReadonlyMap<string, boolean>>): ReadonlyMap<string, boolean> => {
    const known = seen.get(file)
    if (known !== undefined) return known
    const out = new Map<string, boolean>()
    seen.set(file, out)
    const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n")
    const local = new Map<string, boolean>()
    for (const [, exported, name = "", rest = ""] of text.matchAll(DECLARED)) {
        if (!COMPONENT.test(name) || !/[a-z]/.test(name) || /\bContext\b|createContext/.test(rest)) continue
        const held = !/\bNotInOffsetPop\b/.test(rest)
        local.set(name, held)
        if (exported !== undefined) out.set(name, held)
    }
    const module = (specifier: string): ReadonlyMap<string, boolean> => {
        const at = fileOf(file, specifier, source)
        return at === undefined ? new Map() : exportsOf(at, source, seen)
    }
    // a name said here or listed by name wins over what `export *` brings
    for (const [, specifier = ""] of text.matchAll(STAR)) for (const [name, held] of module(specifier)) if (!out.has(name)) out.set(name, held)
    for (const [, list = "", specifier] of text.matchAll(NAMED)) {
        const from = specifier === undefined ? local : module(specifier)
        for (const item of list.split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("type "))) {
            const [name = "", alias = name] = item.split(/\s+as\s+/)
            const held = from.get(name)
            if (held !== undefined) out.set(alias, held)
        }
    }
    return out
}

/** The names of the components of one family (its entry `./<family>` and the `ext` entries below it). */
export const componentNamesOf = (place: GrammarPlace, family: string): ReadonlySet<string> => {
    const exported = Object.entries(manifestOf(place.dir)?.exports ?? {})
    const files = exported.flatMap(([key, value]) => {
        const types = typedSchema.safeParse(value).data?.types
        if (types === undefined || !(key === `./${family}` || key.startsWith(`./${family}/`))) return []
        const file = place.source ? join(place.dir, types.replace("./dist/", "src/").replace(/\.d\.ts$/, ".ts")) : join(place.dir, types)
        const found = [file, `${file}x`].find((one) => existsSync(one))
        return found === undefined ? [] : [found]
    })
    if (files.length === 0) {
        const families = exported.flatMap(([key]) => /^\.\/([a-z-]+)$/.exec(key)?.[1] ?? []).filter((one) => one !== "common")
        throw new Refusal("GRAMMAR_NO_FAMILY", `${place.dir} has no entry of the family ${family}: it exports ${families.join(", ")}`)
    }
    const seen = new Map<string, ReadonlyMap<string, boolean>>()
    return new Set(files.flatMap((file) => [...exportsOf(file, place.source, seen)].flatMap(([name, held]) => (held ? [name] : []))).sort((left, right) => left.localeCompare(right, "en")))
}
