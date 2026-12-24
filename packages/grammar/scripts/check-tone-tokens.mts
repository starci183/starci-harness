import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import postcss from "postcss"

/**
 * Contract check (app-added tones): no Core or Common rule reads a tone token that is not HeroUI's. A tone x has
 * four tokens, `--x`, `--x-foreground`, `--x-soft`, `--x-soft-foreground`; Core and Common may read them for HeroUI's tones (accent,
 * default, success, warning, danger) and Grammar's own built-in `info` (common/tones-info.css, 0.55.0) and for the one optional app alias `--informative*`. Any other tone name (for instance `--info`) is an
 * app's to declare: it reaches the Grammar only through `customToneProps`, as `--grammar-tone*`. Offset Pop and the other families are free
 * to choose their own palette and are not scanned.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src")
const BUILT_IN = new Set(["accent", "default", "info", "success", "warning", "danger", "informative", "surface", "background", "overlay", "field", "segment", "scrollbar", "grammar", "starci", "terminal"])
const SUFFIXED = /var\(\s*--([a-z]+)-(?:soft-foreground|soft-hover|soft|foreground)\b/g
const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = resolve(dir, name)
        if (statSync(path).isDirectory()) return name === "stories" ? [] : walk(path)
        return /\.(css|ts|tsx)$/.test(name) && !name.endsWith(".d.ts") ? [path] : []
    })
/*
 * THE GROUND DECIDES A TONE'S TOKEN (contexts/grammar/rule/paint/tone.by-ground.yaml), in every family: on an `x-soft` ground the content
 * reads `x-soft-foreground`, anywhere else `x`. A rule that lays its own soft ground shows it; a rule whose ground is laid by another rule
 * is declared here, once, with that ground.
 */
const SOFT_GROUNDS: ReadonlyArray<readonly [RegExp, string]> = [
    [/graded-option/, "the option row of a graded answer lies on success-soft or danger-soft"],
    [/data-table-(row|list-row|card)\[data-ground-tone/, "a toned table row or card lies on its tone's soft ground"],
    [/starci-core-(alert|meter|alert-dialog|toast)(\[|:)|:is\(\.starci-core-alert, \.starci-core-toast/, "the variables of a notice, read where the soft ground is laid"],
    [/surface\[data-grammar-surface-ground/, "a surface with a tone ground"],
    [/list-row\[data-grammar-diff/, "a changed line of a list lies on its tone's soft ground"],
    [/badge-count/, "a toned count lies on its tone's soft ground"],
    [/sidebar-item(\[data-selected|\[data-grammar-current)|menu-item\]\[data-grammar-current/, "the current navigation item lies on accent-soft"],
    [/schedule-item-why/, "the reason stands in an item in error, on danger-soft"],
    [/graph-diagram-tag/, "the cache tag lies on a soft mix of danger"],
    [/erd-row\[data-link="true"\]\[data-selected/, "a selected ERD row lies on accent-soft"],
    [/conflict-side/, "the proposed side of a conflict lies on warning-soft"],
    [/graph-diagram-(node|group)|knowledge-graph-node/, "a toned graph node is filled with its tone's soft ground"],
    [/menu-item\]\[data-selected\]:is\(/, "a selected menu item under the pointer lies on accent-soft"],
]

const TONE = /var\(\s*--(accent|danger|success|warning|info|grammar-tone)(-soft-foreground)?\s*[,)]/g
const GROUND = /^(background(-color)?|--[\w-]*(ground|soft))$/

/** The declarations of one stylesheet that paint a tone with the token of the other ground. */
const toneGroundProblems = (css: string, file: string): string[] => {
    const found: string[] = []
    postcss.parse(css).walkDecls((declaration) => {
        const rule = declaration.parent
        if (rule === undefined || rule.type !== "rule" || /^--[\w-]+-soft-foreground$/.test(declaration.prop)) return
        const selector = (rule as postcss.Rule).selector.replace(/\s+/g, " ")
        for (const [, tone, ink] of declaration.value.matchAll(TONE)) {
            let isSoft = SOFT_GROUNDS.some(([pattern]) => pattern.test(selector))
            rule.each((node) => {
                if (node.type === "decl" && GROUND.test(node.prop) && node.value.includes(`--${tone}-soft`) && !node.value.includes(`--${tone}-soft-foreground`)) isSoft = true
            })
            const at = `${file}:${declaration.source?.start?.line ?? 0}`
            if (ink !== undefined && !isSoft) found.push(`${at}: ${declaration.prop} reads --${tone}-soft-foreground off a soft ground; read --${tone}, or declare the parent that lays --${tone}-soft in SOFT_GROUNDS`)
            if (ink === undefined && isSoft && /^(color|--[\w-]*ink)$/.test(declaration.prop)) found.push(`${at}: ${declaration.prop} reads --${tone} on a soft ground; read --${tone}-soft-foreground`)
        }
    })
    return found
}

/*
 * A status or a line of Text stands on grounds it does not paint (a filled chip, a toned row, a refused drop zone). The ground declares its ink
 * in `--starci-core-soft-ink` and every tone of InlineStatus and Text reads it first; one selector alone cannot show this, so the two halves are held here.
 */
const HOSTED_TONE = /\.starci-core-(inline-status|text)\[data-tone="(accent|info|success|warning|danger|pink|neutral)"\]$/
const HOSTING_GROUND = /\[data-ground-tone="[a-z]+"\]|\.starci-core-dropzone-zone\[data-grammar-dropzone-state="[a-z]+"\]$/
const CHIP = '[data-component="Badge"][data-tier="leaf"]'
const CHIP_INKS: ReadonlyArray<readonly [string, string]> = [[`${CHIP}:not([data-tone="muted"])`, "currentcolor"], [`${CHIP}[data-tone="neutral"]`, "initial"]]

const softInkProblems = (css: string, file: string): string[] => {
    const found: string[] = []
    postcss.parse(css).walkRules((rule) => {
        const selector = rule.selector.replace(/\s+/g, " ").trim()
        const declarations = rule.nodes.filter((node) => node.type === "decl")
        const at = `${file}:${rule.source?.start?.line ?? 0}`
        const color = declarations.find((node) => node.prop === "color")
        if (HOSTED_TONE.test(selector) && color !== undefined && !color.value.startsWith("var(--starci-core-soft-ink,")) found.push(`${at}: ${selector} paints its tone on any ground; read var(--starci-core-soft-ink, ${color.value})`)
        const laysSoft = declarations.some((node) => /-soft-foreground\)/.test(node.value))
        if (HOSTING_GROUND.test(selector) && laysSoft && !declarations.some((node) => node.prop === "--starci-core-soft-ink")) found.push(`${at}: ${selector} lays a soft ground under other components; declare --starci-core-soft-ink`)
    })
    return found
}

/** A filled chip is painted by HeroUI, so no rule of ours shows its ground: the two declarations of its ink are required by name. */
const chipInkProblems = (css: string, file: string): string[] => {
    const declared = new Set<string>()
    postcss.parse(css).walkDecls("--starci-core-soft-ink", (declaration) => {
        const rule = declaration.parent as postcss.Rule
        declared.add(`${rule.selector} ${declaration.value}`)
    })
    return CHIP_INKS.filter(([selector, value]) => !declared.has(`${selector} ${value}`)).map(([selector, value]) => `${file}: ${selector} must declare --starci-core-soft-ink: ${value}`)
}

const check = (): void => {
    const problems: string[] = []
    let checked = 0
    for (const dir of ["common", "core"]) {
        for (const file of walk(resolve(root, dir))) {
            checked += 1
            const text = readFileSync(file, "utf8")
            const seen = new Set<string>()
            for (const match of text.matchAll(SUFFIXED)) seen.add(match[1] ?? "")
            // A bare `var(--info)` is the tone itself; flag the known non-HeroUI tone names that appear bare too.
            for (const match of text.matchAll(/var\(\s*--(brand|primary|secondary|tertiary|neutral|highlight)\b/g)) seen.add(match[1] ?? "")
            for (const name of seen) {
                if (!BUILT_IN.has(name)) problems.push(`${relative(root, file).replaceAll("\\", "/")}: reads --${name}*, a tone HeroUI does not define (an app declares it in GrammarToneRegistry; Core reads it only through --grammar-tone*)`)
            }
        }
    }
    for (const file of walk(root).filter((path) => path.endsWith(".css") && !/(tones-soft|brand)\.css$/.test(path))) {
        const name = relative(root, file).replaceAll("\\", "/")
        const css = readFileSync(file, "utf8")
        problems.push(...toneGroundProblems(css, name), ...softInkProblems(css, name))
    }
    problems.push(...chipInkProblems(readFileSync(resolve(root, "common", "styles.css"), "utf8"), "common/styles.css"))
    if (problems.length > 0) {
        console.error(problems.join("\n"))
        process.exit(1)
    }
    console.log(`tone tokens: ${checked} modules, no Core or Common rule reads a tone token outside HeroUI's palette and --informative*, and every tone reads the token of its ground`)
}

check()
