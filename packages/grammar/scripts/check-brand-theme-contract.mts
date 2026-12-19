import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { brandThemeVariables, deriveBrandAccent } from "../src/common/brand.ts"
import {
    GRAMMAR_THEME_CONTRACT,
    GRAMMAR_THEME_CONTRACT_NAMES,
    isGrammarThemeContractToken,
} from "../src/common/themeContract.ts"

/**
 * Contract check (BrandTheme & public theme contract — M20 / #25.3):
 * 1. `BrandTheme.tsx` writes ZERO `--starci-core-*` / `--grammar-*` / `--offset-pop-*` CSS variables directly,
 *    contains none of the 7 removed surface props, and exposes ONLY `accent`, `scope`, `mode`, `children`.
 * 2. `deriveBrandAccent` + `brandThemeVariables` emit ONLY the 16 internal `--grammar-brand-{light,dark}-*`
 *    accent-derivation bridge variables mapped by `brand.css` (zero `--starci-core-*` / `--offset-pop-*` / non-brand `--grammar-*`).
 * 3. `GRAMMAR_THEME_CONTRACT` has zero family-private tokens (`--starci-core-*`, `--grammar-*`, `--offset-pop-*`),
 *    unique `--*` names, non-empty light/dark defaults and descriptions, and 1:1 parity with `GRAMMAR_THEME_CONTRACT_NAMES`
 *    and `isGrammarThemeContractToken`.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src")
const problems: string[] = []

// (a) BrandTheme.tsx source inspection
const brandThemeSource = readFileSync(resolve(root, "common", "BrandTheme.tsx"), "utf8")
const brandThemeCode = brandThemeSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")

const FORBIDDEN_PREFIX_RE = /--(?:starci-core|grammar|offset-pop)-[a-z0-9-]+/g
for (const match of brandThemeCode.matchAll(FORBIDDEN_PREFIX_RE)) {
    problems.push(`BrandTheme.tsx references forbidden private CSS variable "${match[0]}"`)
}

const REMOVED_IDENTIFIERS = [
    "BrandSurfaceOptions",
    "brandSurfaceVariables",
    "BrandSectionDividers",
    "BrandScheduleToday",
    "BrandFieldRingTone",
    "BrandFieldRingWeight",
    "BrandControlPlate",
    "BrandQuoteSurface",
    "BrandQuoteEdge",
    "sectionDividers",
    "scheduleToday",
    "fieldRingTone",
    "fieldRingWeight",
    "controlPlate",
    "quoteSurface",
    "quoteEdge",
] as const
for (const ident of REMOVED_IDENTIFIERS) {
    if (new RegExp(String.raw`\b${ident}\b`).test(brandThemeCode)) {
        problems.push(`BrandTheme.tsx still references removed surface API "${ident}"`)
    }
}

const propsMatch = /export\s+type\s+BrandThemeProps\s*=\s*\{([\s\S]*?)\n\}/.exec(brandThemeCode)
if (propsMatch === null) {
    problems.push("BrandTheme.tsx must declare `export type BrandThemeProps = { ... }`")
} else {
    const propNames = [...propsMatch[1]!.matchAll(/^\s*(?:readonly\s+)?([a-zA-Z0-9_]+)\s*\??\s*:/gm)]
        .map((m) => m[1]!)
        .sort()
    const expectedProps = ["accent", "children", "mode", "scope"]
    if (JSON.stringify(propNames) !== JSON.stringify(expectedProps)) {
        problems.push(`BrandThemeProps keys [${propNames.join(", ")}] !== expected [${expectedProps.join(", ")}]`)
    }
}

// (b) deriveBrandAccent + brandThemeVariables runtime check
const derived = deriveBrandAccent("#7547FF")
if (derived === undefined) {
    problems.push("deriveBrandAccent('#7547FF') unexpectedly returned undefined")
} else {
    const vars = brandThemeVariables(derived)
    const keys = Object.keys(vars)
    if (keys.length !== 16) {
        problems.push(`brandThemeVariables returned ${keys.length} variables, expected 16`)
    }
    const ALLOWED_BRIDGE_RE = /^--grammar-brand-(?:light|dark)-(?:accent|accent-foreground|accent-hover|line|soft|soft-hover|soft-foreground|dot)$/
    for (const key of keys) {
        if (!ALLOWED_BRIDGE_RE.test(key)) {
            problems.push(`brandThemeVariables emitted unexpected variable "${key}"`)
        }
    }
}

// (c) GRAMMAR_THEME_CONTRACT validation
if (GRAMMAR_THEME_CONTRACT.length === 0) {
    problems.push("GRAMMAR_THEME_CONTRACT must not be empty")
}
const PRIVATE_PREFIX_RE = /^--(?:starci-core|grammar|offset-pop)-/
const seen = new Set<string>()
for (const token of GRAMMAR_THEME_CONTRACT) {
    if (!token.name.startsWith("--")) {
        problems.push(`GRAMMAR_THEME_CONTRACT token "${token.name}" does not start with "--"`)
    }
    if (PRIVATE_PREFIX_RE.test(token.name)) {
        problems.push(`GRAMMAR_THEME_CONTRACT must not expose private token "${token.name}"`)
    }
    if (seen.has(token.name)) {
        problems.push(`GRAMMAR_THEME_CONTRACT lists "${token.name}" more than once`)
    }
    seen.add(token.name)
    if (token.lightDefault.trim().length === 0) {
        problems.push(`GRAMMAR_THEME_CONTRACT token "${token.name}" has empty lightDefault`)
    }
    if (token.darkDefault.trim().length === 0) {
        problems.push(`GRAMMAR_THEME_CONTRACT token "${token.name}" has empty darkDefault`)
    }
    if (token.means.trim().length === 0) {
        problems.push(`GRAMMAR_THEME_CONTRACT token "${token.name}" has empty means`)
    }
    if (!GRAMMAR_THEME_CONTRACT_NAMES.has(token.name) || !isGrammarThemeContractToken(token.name)) {
        problems.push(`GRAMMAR_THEME_CONTRACT_NAMES / isGrammarThemeContractToken missing "${token.name}"`)
    }
}
if (GRAMMAR_THEME_CONTRACT_NAMES.size !== seen.size) {
    problems.push(`GRAMMAR_THEME_CONTRACT_NAMES size (${GRAMMAR_THEME_CONTRACT_NAMES.size}) !== contract size (${seen.size})`)
}
if (isGrammarThemeContractToken("--starci-core-plate") || isGrammarThemeContractToken("--grammar-inset") || isGrammarThemeContractToken("--offset-pop-shadow-ink")) {
    problems.push("isGrammarThemeContractToken must reject private family tokens")
}

if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
}
console.log(`brand-theme contract: BrandTheme exposes 4 props (accent/scope/mode/children), 0 surface hooks; GRAMMAR_THEME_CONTRACT exposes ${GRAMMAR_THEME_CONTRACT.length} public tokens, 0 private tokens`)
