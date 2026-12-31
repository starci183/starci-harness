import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { registerHooks } from "node:module"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { loadHeroUiReferences } from "./vendor-heroui.mts"

registerHooks({
    resolve(specifier, context, nextResolve) {
        try {
            return nextResolve(specifier, context)
        } catch (error) {
            if (specifier.endsWith(".mjs") && (context.parentURL?.includes("/packages/hfs/") || context.parentURL?.includes("/packages/grammar/scripts/"))) {
                const mtsUrl = new URL(specifier.replace(/\.mjs$/u, ".mts"), context.parentURL)
                if (existsSync(fileURLToPath(mtsUrl))) return nextResolve(mtsUrl.href, context)
            }
            throw error
        }
    },
})

const resolveRuntimeModule = (mjsPath: string): string => {
    if (existsSync(mjsPath)) return pathToFileURL(mjsPath).href
    return pathToFileURL(mjsPath.replace(/\.mjs$/u, ".mts")).href
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repoRoot = resolve(packageRoot, "../..")
const srcRoot = join(packageRoot, "src")

type ParityFinding = {
    readonly code: string
    readonly rule: string
    readonly file: string
    readonly line: number
    readonly message: string
}

const walk = (dir: string, predicate: (name: string) => boolean): string[] =>
    readdirSync(dir).flatMap((name) => {
        const full = join(dir, name)
        if (statSync(full).isDirectory()) return name === "stories" || name === "examples" ? [] : walk(full, predicate)
        return predicate(name) ? [full] : []
    })

const toRel = (full: string): string => relative(srcRoot, full).replaceAll("\\", "/")

const { parseYaml } = (await import(resolveRuntimeModule(join(repoRoot, "packages/hfs/runtime/engine/yaml.mjs")))) as {
    readonly parseYaml: (text: string) => unknown
}
const { parityFindings } = (await import(resolveRuntimeModule(join(repoRoot, "packages/hfs/runtime/scripts/lib/grammar-vendor-parity.mjs")))) as {
    readonly parityFindings: (input: {
        references: Record<string, unknown>
        wrappers: readonly unknown[]
        sources: readonly { file: string; text: string }[]
        styles: readonly { file: string; text: string }[]
        grammars: readonly unknown[]
    }) => readonly ParityFinding[]
}

const references = await loadHeroUiReferences(packageRoot)
const vendorRoot = join(repoRoot, "contexts/grammar/vendor")
const wrappers = walk(vendorRoot, (name) => name.endsWith(".yaml")).flatMap((file) => (parseYaml(readFileSync(file, "utf8")) as { readonly data?: { readonly wrappers?: readonly unknown[] } }).data?.wrappers ?? [])

const sources = walk(srcRoot, (name) => /\.(ts|tsx)$/u.test(name) && !name.endsWith(".d.ts") && !/\.(test|spec)\./u.test(name)).map((full) => ({
    file: toRel(full),
    text: readFileSync(full, "utf8"),
}))
const styles = walk(srcRoot, (name) => name.endsWith(".css")).map((full) => ({
    file: toRel(full),
    text: readFileSync(full, "utf8"),
}))

const { STARCI_CORE_DNA } = (await import(pathToFileURL(join(packageRoot, "dist/core/dna.js")).href)) as {
    readonly STARCI_CORE_DNA: Record<string, unknown>
}
const { OFFSET_POP_DNA } = (await import(pathToFileURL(join(packageRoot, "dist/offset-pop/dna.js")).href)) as {
    readonly OFFSET_POP_DNA: Record<string, unknown>
}

const grammars = [
    { ...STARCI_CORE_DNA, dnaFile: "core/dna.ts" },
    { ...OFFSET_POP_DNA, dnaFile: "offset-pop/dna.ts" },
]

/*
 * DNA EQUALS THEME: `theme.css` is the truth. Every colour the family's theme sets, its four grounds and (Core) its surface shadow are compared,
 * light and dark, with what `dna.ts` publishes. A token the dark block does not restate keeps its light value.
 */
const themeTokens = (file: string, selector: RegExp): Map<string, string> => {
    const css = readFileSync(join(srcRoot, file), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "")
    const body = selector.exec(css)?.[1] ?? ""
    return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/gu)].map((match) => [match[1] ?? "", (match[2] ?? "").trim()]))
}
const COLOR_TOKENS: Readonly<Record<string, string>> = {
    canvas: "--background", surface: "--surface", surfaceSecondary: "--surface-secondary", surfaceTertiary: "--surface-tertiary", foreground: "--foreground",
    muted: "--muted", border: "--border", separator: "--separator", success: "--success", successForeground: "--success-foreground",
    warning: "--warning", warningForeground: "--warning-foreground", danger: "--danger", dangerForeground: "--danger-foreground",
}
const drift: string[] = []
type Modes = Readonly<Record<"light" | "dark", Readonly<Record<string, string>>>>
for (const [family, dna] of [["core", STARCI_CORE_DNA], ["offset-pop", OFFSET_POP_DNA]] as const) {
    const published = dna as unknown as { readonly color: Modes; readonly grounds: Modes; readonly elevation: { readonly surface: string; readonly surfaceDark: string } }
    const light = themeTokens(`${family}/theme.css`, /:root,\s*\.light,\s*\[data-theme="light"\]\s*\{([^}]*)\}/u)
    const dark = new Map([...light, ...themeTokens(`${family}/theme.css`, /\.dark,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/u)])
    for (const [mode, tokens] of [["light", light], ["dark", dark]] as const) {
        const read = (token: string): string => {
            const value = tokens.get(token) ?? ""
            const alias = /^var\((--[\w-]+)\)$/u.exec(value)?.[1]
            return alias === undefined ? value : read(alias)
        }
        const same = (name: string, actual: string | undefined, expected: string): void => {
            if (expected !== "" && actual !== expected) drift.push(`${family}/dna.ts ${name} (${mode}) is ${String(actual)}, theme.css says ${expected}`)
        }
        for (const [key, token] of Object.entries(COLOR_TOKENS)) if (tokens.has(token)) same(`color.${key}`, published.color[mode][key], read(token))
        same("grounds.ground", published.grounds[mode]["ground"], read("--background"))
        same("grounds.sheet", published.grounds[mode]["sheet"], read("--surface"))
        same("grounds.field", published.grounds[mode]["field"], read("--field-background") === "var(--fill)" ? read("--fill") : read("--field-background"))
        same("grounds.quiet", published.grounds[mode]["quiet"], family === "core" ? published.grounds[mode]["quiet"] ?? "" : read("--default"))
        if (family === "core") same("elevation.surface", mode === "light" ? published.elevation.surface : published.elevation.surfaceDark, read("--surface-shadow"))
    }
}
/* Core's quiet fill and field edge are shares of the ink that look-fields.css sets, light then dark. */
const fields = readFileSync(join(srcRoot, "core/look-fields.css"), "utf8")
for (const [key, share] of [["quiet", "--_quiet-share"], ["fieldEdge", "--_field-edge-share"]] as const) {
    const values = [...fields.matchAll(new RegExp(`${share}:\\s*([\\d.]+%);`, "gu"))].map((match) => match[1])
    const grounds = (STARCI_CORE_DNA as unknown as { readonly grounds: Modes }).grounds
    for (const [index, mode] of (["light", "dark"] as const).entries()) {
        const expected = `color-mix(in oklab, var(--foreground) ${String(values[index])}, transparent)`
        if (grounds[mode][key] !== expected) drift.push(`core/dna.ts grounds.${key} (${mode}) is ${String(grounds[mode][key])}, look-fields.css draws ${expected}`)
    }
}
if (drift.length > 0) {
    console.error(`DNA drifted from the theme:\n${drift.map((line) => `  ${line}`).join("\n")}`)
    process.exit(1)
}

const findings = parityFindings({ references, wrappers, sources, styles, grammars })

if (findings.length > 0) {
    const byRule = new Map<string, number>()
    for (const f of findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1)
    console.error(`HeroUI parity: ${String(findings.length)} finding(s) (${[...byRule.entries()].map(([k, v]) => `${k}=${String(v)}`).join(", ")})`)
    for (const f of findings) {
        console.error(`  [${f.rule}] ${f.file}:${String(f.line)} :: ${f.message}`)
    }
    process.exit(1)
}

console.log(`HeroUI parity: 0 findings across ${String(sources.length)} TS/TSX and ${String(styles.length)} CSS files (strict: core+common, custom: offset-pop)`)
