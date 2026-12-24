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
