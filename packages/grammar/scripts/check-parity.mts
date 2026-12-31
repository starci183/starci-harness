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
const vendorRoot = join(repoRoot, "packages/grammar/contract/vendor")
const wrappers = walk(vendorRoot, (name) => name.endsWith(".yaml")).flatMap((file) => (parseYaml(readFileSync(file, "utf8")) as { readonly data?: { readonly wrappers?: readonly unknown[] } }).data?.wrappers ?? [])

const sources = walk(srcRoot, (name) => /\.(ts|tsx)$/u.test(name) && !name.endsWith(".d.ts") && !/\.(test|spec)\./u.test(name)).map((full) => ({
    file: toRel(full),
    text: readFileSync(full, "utf8"),
}))
const styles = walk(srcRoot, (name) => name.endsWith(".css")).map((full) => ({
    file: toRel(full),
    text: readFileSync(full, "utf8"),
}))

// The DNA is read as built: a missing or older `dist` is said in words, never compared.
const unbuilt = ["core/dna", "offset-pop/dna"].filter((name) => {
    const built = join(packageRoot, "dist", `${name}.js`)
    return !existsSync(built) || statSync(built).mtimeMs < statSync(join(srcRoot, `${name}.ts`)).mtimeMs
})
if (unbuilt.length > 0) {
    console.error(`check:parity reads dist, which is missing or older than the source for ${unbuilt.join(", ")}: run \`npm run build\` first`)
    process.exit(1)
}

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
 * DNA EQUALS THEME. Core is HeroUI, so its truth is HeroUI's default theme plus the brand accent of `core/theme.css`; Offset Pop's truth is its own
 * `theme.css`. Every colour, the four grounds and (Core) the surface shadow are compared, light and dark, with what `dna.ts` publishes. And Core's
 * `theme.css` sets no token HeroUI defines, but for the accent pair.
 */
type Tokens = Map<string, string>
const rulesOf = (css: string): ReadonlyArray<{ readonly selector: string; readonly tokens: Tokens }> =>
    [...css.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{};]+)\{([^{}]*)\}/gu)].map((rule) => ({
        selector: (rule[1] ?? "").trim(),
        tokens: new Map([...(rule[2] ?? "").matchAll(/(--[\w-]+):\s*([^;]+);/gu)].map((match) => [match[1] ?? "", (match[2] ?? "").trim()])),
    }))
const merged = (rules: ReturnType<typeof rulesOf>, pick: (selector: string) => boolean): Tokens =>
    new Map(rules.filter((rule) => pick(rule.selector)).flatMap((rule) => [...rule.tokens]))
const isDark = (selector: string): boolean => selector.includes(".dark")
const isRoot = (selector: string): boolean => selector.includes(":root")

const heroRules = rulesOf(readFileSync(join(packageRoot, "node_modules/@heroui/styles/dist/themes/default/variables.css"), "utf8")).filter((rule) => !rule.selector.includes("vibrant"))
const heroTokens = new Set(heroRules.flatMap((rule) => [...rule.tokens.keys()]))
const coreRules = rulesOf(readFileSync(join(srcRoot, "core/theme.css"), "utf8"))
const popRules = rulesOf(readFileSync(join(srcRoot, "offset-pop/theme.css"), "utf8"))
const BRAND = new Set(["--accent", "--accent-foreground"])

const drift: string[] = coreRules
    .flatMap((rule) => [...rule.tokens.keys()])
    .filter((token) => heroTokens.has(token) && !BRAND.has(token))
    .map((token) => `core/theme.css sets ${token}, which is HeroUI's`)

const coreLight: Tokens = new Map([...merged(heroRules, isRoot), ...merged(coreRules, isRoot)])
const popLight = merged(popRules, isRoot)
const truth = {
    core: { light: coreLight, dark: new Map([...coreLight, ...merged(heroRules, isDark), ...merged(coreRules, isDark)]) },
    "offset-pop": { light: popLight, dark: new Map([...popLight, ...merged(popRules, isDark)]) },
}
const COLOR_TOKENS: Readonly<Record<string, string>> = {
    canvas: "--background", surface: "--surface", surfaceSecondary: "--surface-secondary", surfaceTertiary: "--surface-tertiary", foreground: "--foreground",
    muted: "--muted", border: "--border", separator: "--separator", success: "--success", successForeground: "--success-foreground",
    warning: "--warning", warningForeground: "--warning-foreground", danger: "--danger", dangerForeground: "--danger-foreground",
}
type Modes = Readonly<Record<"light" | "dark", Readonly<Record<string, string>>>>
for (const [family, dna] of [["core", STARCI_CORE_DNA], ["offset-pop", OFFSET_POP_DNA]] as const) {
    const published = dna as unknown as { readonly color: Modes; readonly grounds: Modes; readonly elevation: { readonly surface: string; readonly surfaceDark: string } }
    for (const mode of ["light", "dark"] as const) {
        const tokens = truth[family][mode]
        const read = (token: string): string => {
            const value = tokens.get(token) ?? ""
            const alias = /^var\((--[\w-]+)\)$/u.exec(value)?.[1]
            return alias === undefined ? value : read(alias)
        }
        const same = (name: string, actual: string | undefined, expected: string): void => {
            if (expected !== "" && actual !== expected) drift.push(`${family}/dna.ts ${name} (${mode}) is ${String(actual)}, the theme says ${expected}`)
        }
        for (const [key, token] of Object.entries(COLOR_TOKENS)) if (tokens.has(token)) same(`color.${key}`, published.color[mode][key], read(token))
        same("grounds.ground", published.grounds[mode]["ground"], read("--background"))
        same("grounds.sheet", published.grounds[mode]["sheet"], read("--surface"))
        same("grounds.quiet", published.grounds[mode]["quiet"], family === "core" ? read("--default") : published.grounds[mode]["quiet"] ?? "")
        if (family === "core") {
            same("grounds.field", published.grounds[mode]["field"], read("--fill"))
            same("grounds.fieldEdge", published.grounds[mode]["fieldEdge"], read("--field-border"))
            same("grounds.line", published.grounds[mode]["line"], read("--border"))
            same("elevation.surface", mode === "light" ? published.elevation.surface : published.elevation.surfaceDark, read("--surface-shadow"))
        } else same("grounds.field", published.grounds[mode]["field"], read("--field-background"))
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
