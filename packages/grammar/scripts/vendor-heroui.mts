import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { roles as ariaRoles } from "aria-query"

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, "../../..")
const hfsLib = resolve(repoRoot, "packages/hfs/runtime/scripts/lib")

type CssRule = {
    readonly file: string
    readonly selectors: readonly string[]
    readonly wraps: readonly string[]
    readonly apply: readonly string[]
    readonly declarations: readonly { readonly property: string; readonly value: string }[]
}

type CssRulesModule = {
    readonly cssRules: (text: string, file?: string) => readonly CssRule[]
    readonly repaintFamilies: (rule: CssRule) => readonly string[]
    readonly selectorAttributes: (selector: string) => readonly { readonly name: string; readonly value: string | null }[]
    readonly selectorClasses: (selector: string) => readonly string[]
    readonly subjectCompound: (selector: string) => string
}

type ParityModule = {
    readonly classifyRoleContracts: (input: {
        carriers: Iterable<readonly [string, string[]]>
        publicApis: readonly string[]
        ariaRoles: ReadonlyMap<string, { superClass: readonly (readonly string[])[] }>
    }) => Record<string, { componentRole: boolean; contracts: string[]; publicApi?: string }>
}

const resolveHfsModule = (file: string): string => {
    const mjsPath = join(hfsLib, file)
    if (existsSync(mjsPath)) return pathToFileURL(mjsPath).href
    return pathToFileURL(mjsPath.replace(/\.mjs$/u, ".mts")).href
}

const loadHfsHelpers = async (): Promise<{ css: CssRulesModule; parity: ParityModule }> => {
    const css = (await import(resolveHfsModule("css-rules.mjs"))) as CssRulesModule
    const parity = (await import(resolveHfsModule("grammar-vendor-parity.mjs"))) as ParityModule
    return { css, parity }
}

const sortedUnique = (values: Iterable<string>): string[] => [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

const toPascal = (dir: string): string =>
    dir.split("-").map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : "")).join("")

/** Extract compound component name, root impl, and part->impl mapping from `@heroui/react/dist/components/<dir>/index.js`. */
const parseCompoundIndex = (dir: string, source: string): { component: string; root: string; partImpls: Record<string, string> } | null => {
    const expected = toPascal(dir)
    const assignMatch = /const\s+([A-Z]\w*)\s*=\s*Object\.assign\(\s*([A-Z]\w*(?:\$\d+)?)\s*,\s*\{([\s\S]*?)\}\s*\)/u.exec(source)
    if (assignMatch !== null) {
        let component = assignMatch[1]!
        const aliasMatch = new RegExp(`const\\s+([A-Z]\\w*)\\s*=\\s*${component}\\b`, "u").exec(source)
        if (aliasMatch !== null) component = aliasMatch[1]!
        const root = assignMatch[2]!
        const body = assignMatch[3]!
        const partImpls: Record<string, string> = { Root: root }
        for (const entry of body.split(",")) {
            const trimmed = entry.trim()
            const kv = /^([A-Z]\w*)\s*:\s*([A-Z]\w*(?:\$\d+)?)$/u.exec(trimmed)
            if (kv !== null) {
                partImpls[kv[1]!] = kv[2]!
            } else if (/^[A-Z]\w*$/u.test(trimmed)) {
                partImpls[trimmed] = trimmed
            }
        }
        return { component, root, partImpls }
    }
    const exportMatches = [...source.matchAll(/export\s*\{([^}]+)\}(?:\s*from\s*['"]\.\/[^'"]+['"]|(?!\s*from))/gu)]
    const names = exportMatches.flatMap((m) =>
        m[1]!
            .split(",")
            .map((chunk) => chunk.trim().split(/\s+as\s+/u).at(-1)?.trim() ?? "")
            .filter((name) => /^[A-Z]\w*$/u.test(name) && !name.endsWith("Context")),
    )
    if (names.length === 0) return null
    const component = names.find((name) => name === expected) ?? names[0]!
    const root = names.find((name) => name === `${component}Root`) ?? component
    return { component, root, partImpls: { Root: root } }
}

/** Extract `data-slot` values associated with each implementation function in a component's JS bundle. */
const extractSlotsByImpl = (jsSource: string, partImpls: Record<string, string>): Map<string, string | null> => {
    const result = new Map<string, string | null>()
    const implEntries = Object.entries(partImpls)
    const positions = implEntries
        .map(([part, impl]) => {
            const pattern = new RegExp(`(?:function\\s+|const\\s+)${impl}\\b`, "u")
            const match = pattern.exec(jsSource)
            return { part, impl, index: match?.index ?? -1 }
        })
        .filter((entry) => entry.index >= 0)
        .sort((a, b) => a.index - b.index)

    for (let i = 0; i < positions.length; i += 1) {
        const current = positions[i]!
        const end = positions[i + 1]?.index ?? jsSource.length
        const slice = jsSource.slice(current.index, end)
        const slotMatch = /["']data-slot["']\s*:\s*["']([^"']+)["']/u.exec(slice)
        result.set(current.part, slotMatch?.[1] ?? null)
    }
    for (const [part] of implEntries) {
        if (!result.has(part)) result.set(part, null)
    }
    return result
}

/** Extract literal ARIA roles emitted by a component's JS source. */
const extractRolesFromSource = (jsSource: string): string[] => {
    const found: string[] = []
    for (const match of jsSource.matchAll(/\brole\s*:\s*["']([a-z]+)["']/gu)) {
        found.push(match[1]!)
    }
    return sortedUnique(found)
}

type TvResult = {
    readonly slots?: Record<string, string>
    readonly variants?: Record<string, Record<string, unknown>>
    readonly defaultVariants?: Record<string, unknown>
}

const loadVariantsMeta = async (stylesDir: string, dir: string): Promise<TvResult> => {
    const styleJs = join(stylesDir, "dist", "components", dir, `${dir}.styles.js`)
    if (!existsSync(styleJs)) return {}
    try {
        const mod = (await import(pathToFileURL(styleJs).href)) as Record<string, unknown>
        for (const value of Object.values(mod)) {
            if (typeof value === "function" || (typeof value === "object" && value !== null)) {
                const candidate = value as TvResult
                if (candidate.slots !== undefined || candidate.variants !== undefined || candidate.defaultVariants !== undefined) {
                    return candidate
                }
            }
        }
    } catch {
        return {}
    }
    return {}
}

const mapPartClasses = (part: string, dir: string, slots: Record<string, string>, cssClasses: readonly string[]): string[] => {
    const lowerPart = part.toLowerCase()
    const matched = new Set<string>()
    for (const [slotKey, classList] of Object.entries(slots)) {
        const keyLower = slotKey.toLowerCase()
        if (
            (part === "Root" && (keyLower === "base" || keyLower === "root")) ||
            keyLower === lowerPart ||
            keyLower.endsWith(lowerPart)
        ) {
            for (const token of String(classList).split(/\s+/u)) {
                if (token.length > 0) matched.add(token)
            }
        }
    }
    if (matched.size === 0 && part === "Root" && cssClasses.includes(dir)) matched.add(dir)
    const kebabPart = part.replace(/([a-z0-9])([A-Z])/gu, "$1-$2").toLowerCase()
    const bem = `${dir}__${kebabPart}`
    if (cssClasses.includes(bem)) matched.add(bem)
    return sortedUnique(matched)
}

/**
 * Load (or generate and cache) HeroUI vendor references from the installed `@heroui/react`,
 * `@heroui/styles`, and `aria-query` packages. Rebuilds automatically whenever the installed
 * package versions change.
 */
export async function loadHeroUiReferences(packageRoot: string): Promise<Record<string, unknown>> {
    const req = createRequire(join(packageRoot, "package.json"))
    const reactPkgPath = req.resolve("@heroui/react/package.json")
    const stylesPkgPath = req.resolve("@heroui/styles/package.json")
    const reactDir = dirname(reactPkgPath)
    const stylesDir = dirname(stylesPkgPath)
    const reactVersion = (JSON.parse(readFileSync(reactPkgPath, "utf8")) as { version: string }).version
    const stylesVersion = (JSON.parse(readFileSync(stylesPkgPath, "utf8")) as { version: string }).version

    const cacheDir = join(packageRoot, ".cache", "vendor", `heroui@${reactVersion}+${stylesVersion}`)
    const cacheFile = join(cacheDir, "references.json")
    if (existsSync(cacheFile)) {
        return JSON.parse(readFileSync(cacheFile, "utf8")) as Record<string, unknown>
    }

    const { css, parity } = await loadHfsHelpers()
    const componentsRoot = join(reactDir, "dist", "components")
    const dirs = readdirSync(componentsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()

    const references: Record<string, unknown> = {}
    const roleCarriers = new Map<string, string[]>()
    const publicApis: string[] = []

    for (const dir of dirs) {
        const indexPath = join(componentsRoot, dir, "index.js")
        if (!existsSync(indexPath)) continue
        const indexSource = readFileSync(indexPath, "utf8")
        const parsed = parseCompoundIndex(dir, indexSource)
        if (parsed === null) continue

        publicApis.push(parsed.component)
        const jsFiles = readdirSync(join(componentsRoot, dir))
            .filter((name) => name.endsWith(".js") && name !== "index.js")
            .map((name) => readFileSync(join(componentsRoot, dir, name), "utf8"))
        const combinedJs = jsFiles.join("\n")

        const detectedRoles = extractRolesFromSource(combinedJs)
        const ownRole = parsed.component.toLowerCase()
        if ((ariaRoles as unknown as ReadonlyMap<string, unknown>).has(ownRole)) detectedRoles.push(ownRole)
        for (const role of sortedUnique(detectedRoles)) {
            const list = roleCarriers.get(role) ?? []
            list.push(`${parsed.component}.Root`)
            roleCarriers.set(role, list)
        }

        const tvMeta = await loadVariantsMeta(stylesDir, dir)
        const slotsRecord: Record<string, string> = {}
        for (const [k, v] of Object.entries(tvMeta.slots ?? {})) {
            if (typeof v === "string") slotsRecord[k] = v
        }

        const cssFile = join(stylesDir, "dist", "components", `${dir}.css`)
        const rules: readonly CssRule[] = existsSync(cssFile) ? css.cssRules(readFileSync(cssFile, "utf8"), `${dir}.css`) : []
        const cssClasses = sortedUnique(rules.flatMap((rule) => rule.selectors.flatMap((sel) => css.selectorClasses(sel))))
        const cssDataSlots = sortedUnique(
            rules.flatMap((rule) =>
                rule.selectors.flatMap((sel) =>
                    css.selectorAttributes(sel)
                        .filter((attr) => attr.name === "data-slot" && typeof attr.value === "string")
                        .map((attr) => attr.value as string),
                ),
            ),
        )

        const slotsByImpl = extractSlotsByImpl(combinedJs, parsed.partImpls)
        const parts: Record<string, unknown> = {}
        for (const [part, impl] of Object.entries(parsed.partImpls)) {
            const dataSlot = slotsByImpl.get(part) ?? null
            const classes = mapPartClasses(part, dir, slotsRecord, cssClasses)
            const paints = sortedUnique(
                rules.flatMap((rule) => {
                    const matches = rule.selectors.some((sel) => {
                        const subj = css.subjectCompound(sel)
                        return (
                            css.selectorClasses(subj).some((cls) => classes.includes(cls)) ||
                            (dataSlot !== null && css.selectorAttributes(subj).some((attr) => attr.name === "data-slot" && attr.value === dataSlot))
                        )
                    })
                    return matches ? css.repaintFamilies(rule) : []
                }),
            )
            parts[part] = { impl, dataSlot, classes, defaults: {}, values: {}, paints }
        }

        const embeds: { slot: string; component: string }[] = []
        if (cssDataSlots.includes("separator")) embeds.push({ slot: "separator", component: "Separator" })

        const variantValues: Record<string, string[]> = {}
        for (const [key, map] of Object.entries(tvMeta.variants ?? {})) {
            if (map !== null && typeof map === "object") variantValues[key] = Object.keys(map)
        }
        const variantDefaults: Record<string, string> = {}
        for (const [key, value] of Object.entries(tvMeta.defaultVariants ?? {})) {
            if (typeof value === "string") variantDefaults[key] = value
        }

        references[dir] = {
            schema: "starci/vendor-heroui",
            id: `vendor.heroui.${dir}`,
            provenance: { package: "@heroui/react", version: reactVersion },
            identity: { package: "@heroui/styles", version: stylesVersion },
            component: parsed.component,
            dir,
            anatomy: {
                root: parsed.root,
                parts: Object.keys(parsed.partImpls).filter((p) => p !== "Root").sort(),
                required: [],
                slots: slotsRecord,
                embeds,
            },
            variants: { defaults: variantDefaults, values: variantValues },
            parts,
            css: {
                files: existsSync(cssFile) ? [`${dir}.css`] : [],
                classes: cssClasses,
                dataSlots: cssDataSlots,
                rules: rules.map((rule) => ({
                    file: rule.file,
                    selectors: [...rule.selectors],
                    wraps: [...rule.wraps],
                    apply: [...rule.apply],
                    declarations: rule.declarations.map((d) => `${d.property}: ${d.value}`),
                })),
            },
        }
    }

    references.roles = {
        schema: "starci/vendor-heroui-roles",
        id: "vendor.heroui.roles",
        provenance: { package: "@heroui/react", version: reactVersion },
        roles: parity.classifyRoleContracts({
            carriers: roleCarriers,
            publicApis,
            ariaRoles: ariaRoles as unknown as ReadonlyMap<string, { superClass: readonly (readonly string[])[] }>,
        }),
    }

    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(cacheFile, JSON.stringify(references, null, 2), "utf8")
    return references
}
