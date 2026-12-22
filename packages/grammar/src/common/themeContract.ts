/**
 * PUBLIC THEME CONTRACT (M20): the closed list of CSS custom properties an app's `fe/apps/<app>/src/app/theme.css`
 * may set at build time on `:root` / `.light` / `.dark`. Runtime tenant brand accent overrides go through
 * `<BrandTheme accent={tenant.brandAccent} />`.
 *
 * No family-private token (`--starci-core-*`, `--grammar-*`, `--offset-pop-*`) belongs here.
 * Soft tone pairs (`--*-soft`, `--*-soft-foreground`, `--*-soft-hover`) are derived automatically by `tones-soft.css`.
 */

export type GrammarThemeTokenKind =
    | "surface"
    | "ink"
    | "border"
    | "brand"
    | "meaning"
    | "field"
    | "typography"
    | "shape"
    | "elevation"
    | "terminal"

export type GrammarThemeToken = {
    readonly name: string
    readonly kind: GrammarThemeTokenKind
    readonly lightDefault: string
    readonly darkDefault: string
    readonly means: string
}

/** Public CSS custom properties supported by every Grammar family (defaults shown for the Core theme). */
export const GRAMMAR_THEME_CONTRACT: readonly GrammarThemeToken[] = [
    // Surfaces & grounds
    {
        name: "--background",
        kind: "surface",
        lightDefault: "oklch(97.02% 0 0)",
        darkDefault: "oklch(12% 0.005 285.823)",
        means: "Page canvas ground; a soft neutral under the raised surfaces in Core, equal to --surface in Offset Pop.",
    },
    {
        name: "--surface",
        kind: "surface",
        lightDefault: "oklch(100% 0.0008 354.13)",
        darkDefault: "oklch(21.03% 0.003 354.13)",
        means: "Primary card, pane, rail, and sheet ground.",
    },
    {
        name: "--surface-secondary",
        kind: "surface",
        lightDefault: "oklch(95.24% 0.0012 354.13)",
        darkDefault: "oklch(25.7% 0.0023 354.13)",
        means: "Subtle hover/pressed fill, count chips, and recessed lanes.",
    },
    {
        name: "--surface-tertiary",
        kind: "surface",
        lightDefault: "oklch(93.73% 0.0012 354.13)",
        darkDefault: "oklch(27.21% 0.0023 354.13)",
        means: "Deepest neutral surface step for active neutral fills.",
    },
    {
        name: "--overlay",
        kind: "surface",
        lightDefault: "var(--surface)",
        darkDefault: "var(--surface)",
        means: "Ground of floating popovers, menus, dialogs, and drawers.",
    },
    {
        name: "--overlay-foreground",
        kind: "ink",
        lightDefault: "var(--foreground)",
        darkDefault: "var(--foreground)",
        means: "Primary text ink inside floating overlays.",
    },
    {
        name: "--backdrop",
        kind: "surface",
        lightDefault: "oklch(0% 0 0 / 0.5)",
        darkDefault: "oklch(0% 0 0 / 0.65)",
        means: "Scrim behind modal dialogs and drawers.",
    },
    {
        name: "--default",
        kind: "surface",
        lightDefault: "color-mix(in oklab, var(--surface-secondary) 98%, var(--foreground))",
        darkDefault: "color-mix(in oklab, var(--surface-secondary) 98%, var(--foreground))",
        means: "Neutral control fill (neutral chips, tabs, secondary plates).",
    },
    {
        name: "--default-foreground",
        kind: "ink",
        lightDefault: "var(--foreground)",
        darkDefault: "var(--foreground)",
        means: "Ink on --default neutral control fills.",
    },
    {
        name: "--segment",
        kind: "surface",
        lightDefault: "var(--surface)",
        darkDefault: "color-mix(in oklab, var(--surface) 76%, var(--foreground))",
        means: "Active pill fill inside segmented controls and filter tabs.",
    },
    {
        name: "--segment-foreground",
        kind: "ink",
        lightDefault: "var(--foreground)",
        darkDefault: "var(--foreground)",
        means: "Ink on --segment active pills.",
    },

    // Ink & links
    {
        name: "--foreground",
        kind: "ink",
        lightDefault: "oklch(21.03% 0.0015 354.13)",
        darkDefault: "oklch(99.11% 0.0015 354.13)",
        means: "Primary body and heading ink.",
    },
    {
        name: "--muted",
        kind: "ink",
        lightDefault: "oklch(52% 0.003 354.13)",
        darkDefault: "oklch(70.5% 0.003 354.13)",
        means: "Secondary helper, metadata, and caption ink.",
    },
    {
        name: "--link",
        kind: "ink",
        lightDefault: "var(--foreground)",
        darkDefault: "var(--foreground)",
        means: "Inline link ink (defaults to --foreground, never accent).",
    },

    // Borders & dividers
    {
        name: "--border",
        kind: "border",
        lightDefault: "oklch(90% 0.0015 354.13)",
        darkDefault: "oklch(28% 0.0015 354.13)",
        means: "Structural boundary of cards, controls, and overlays.",
    },
    {
        name: "--separator",
        kind: "border",
        lightDefault: "oklch(92% 0.0015 354.13)",
        darkDefault: "oklch(25% 0.0015 354.13)",
        means: "Hairline divider between rows, sections, and panes.",
    },

    // Brand & focus
    {
        name: "--accent",
        kind: "brand",
        lightDefault: "#7547ff",
        darkDefault: "#7547ff",
        means: "Primary brand fill (primary actions, selected states, Meter fills).",
    },
    {
        name: "--accent-foreground",
        kind: "brand",
        lightDefault: "oklch(100% 0 0)",
        darkDefault: "oklch(100% 0 0)",
        means: "Readable ink on --accent fills.",
    },
    {
        name: "--focus",
        kind: "brand",
        lightDefault: "#7248ff",
        darkDefault: "#7248ff",
        means: "Keyboard focus ring colour.",
    },

    // Meaning tones
    {
        name: "--success",
        kind: "meaning",
        lightDefault: "oklch(62.8% 0.1941 162.85)",
        darkDefault: "oklch(73.29% 0.1941 162.85)",
        means: "Affirmative / completed semantic tone.",
    },
    {
        name: "--success-foreground",
        kind: "meaning",
        lightDefault: "oklch(21.03% 0.0059 162.85)",
        darkDefault: "oklch(21.03% 0.0059 162.85)",
        means: "Readable ink on --success fills.",
    },
    {
        name: "--warning",
        kind: "meaning",
        lightDefault: "oklch(67% 0.159 84.37)",
        darkDefault: "oklch(82.03% 0.1392 88.38)",
        means: "Caution / attention semantic tone.",
    },
    {
        name: "--warning-foreground",
        kind: "meaning",
        lightDefault: "oklch(21.03% 0.0059 84.37)",
        darkDefault: "oklch(21.03% 0.0059 88.38)",
        means: "Readable ink on --warning fills.",
    },
    {
        name: "--danger",
        kind: "meaning",
        lightDefault: "oklch(55% 0.2 37.78)",
        darkDefault: "oklch(70% 0.17 36.67)",
        means: "Destructive / error semantic tone.",
    },
    {
        name: "--danger-foreground",
        kind: "meaning",
        lightDefault: "oklch(99.11% 0 0)",
        darkDefault: "oklch(21.03% 0.0059 36.67)",
        means: "Readable ink on --danger fills.",
    },
    {
        name: "--info",
        kind: "meaning",
        lightDefault: "oklch(54% 0.18 255)",
        darkDefault: "oklch(72% 0.15 250)",
        means: "Informative / in-progress semantic tone (independent of brand accent).",
    },
    {
        name: "--info-foreground",
        kind: "meaning",
        lightDefault: "oklch(99.11% 0 0)",
        darkDefault: "oklch(21.03% 0.0059 250)",
        means: "Readable ink on --info fills.",
    },
    {
        name: "--informative",
        kind: "meaning",
        lightDefault: "var(--info)",
        darkDefault: "var(--info)",
        means: "Informative notice alias resolving to --info.",
    },
    {
        name: "--informative-soft",
        kind: "meaning",
        lightDefault: "var(--info-soft)",
        darkDefault: "var(--info-soft)",
        means: "Soft informative surface resolving to derived --info-soft.",
    },
    {
        name: "--informative-soft-foreground",
        kind: "meaning",
        lightDefault: "var(--info-soft-foreground)",
        darkDefault: "var(--info-soft-foreground)",
        means: "Ink on soft informative surfaces resolving to derived --info-soft-foreground.",
    },

    // Fields
    {
        name: "--field-background",
        kind: "field",
        lightDefault: "var(--surface)",
        darkDefault: "var(--surface)",
        means: "Ground of text inputs, selects, and textareas.",
    },
    {
        name: "--field-foreground",
        kind: "field",
        lightDefault: "var(--foreground)",
        darkDefault: "var(--foreground)",
        means: "Input value ink inside form fields.",
    },
    {
        name: "--field-placeholder",
        kind: "field",
        lightDefault: "var(--muted)",
        darkDefault: "var(--muted)",
        means: "Placeholder ink inside empty form fields.",
    },
    {
        name: "--field-border",
        kind: "field",
        lightDefault: "transparent",
        darkDefault: "transparent",
        means: "Resting border colour of form fields.",
    },

    // Typography
    {
        name: "--font-sans",
        kind: "typography",
        lightDefault: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        darkDefault: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        means: "Primary UI and reading sans-serif font stack.",
    },
    {
        name: "--font-mono",
        kind: "typography",
        lightDefault: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        darkDefault: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        means: "Monospace font stack for code, IDs, and terminal output.",
    },

    // Shape & elevation
    {
        name: "--radius",
        kind: "shape",
        lightDefault: "0.5rem",
        darkDefault: "0.5rem",
        means: "Single base corner radius from which all Grammar corner roles derive.",
    },
    {
        name: "--surface-shadow",
        kind: "elevation",
        lightDefault: "0 8px 28px oklch(21.03% 0.0059 354.13 / 0.07)",
        darkDefault: "0 8px 28px oklch(21.03% 0.0059 354.13 / 0.07)",
        means: "Elevation shadow for raised cards and popovers.",
    },
    {
        name: "--overlay-shadow",
        kind: "elevation",
        lightDefault: "none",
        darkDefault: "none",
        means: "Shadow applied to overlay panels when overridden by a theme.",
    },

    // Terminal
    {
        name: "--terminal-background",
        kind: "terminal",
        lightDefault: "oklch(20% 0.01 286)",
        darkDefault: "oklch(20% 0.01 286)",
        means: "Background of the Terminal component (dark in both modes in Core).",
    },
    {
        name: "--terminal-foreground",
        kind: "terminal",
        lightDefault: "oklch(92% 0.005 286)",
        darkDefault: "oklch(92% 0.005 286)",
        means: "Primary output ink inside the Terminal component.",
    },
    {
        name: "--terminal-title-foreground",
        kind: "terminal",
        lightDefault: "oklch(72% 0.01 286)",
        darkDefault: "oklch(72% 0.01 286)",
        means: "Title bar ink inside the Terminal component.",
    },
]

/** Fast membership set of every public Grammar theme contract token name. */
export const GRAMMAR_THEME_CONTRACT_NAMES: ReadonlySet<string> = new Set(
    GRAMMAR_THEME_CONTRACT.map((token) => token.name),
)

/** True when `name` is a public CSS custom property in `GRAMMAR_THEME_CONTRACT`. */
export const isGrammarThemeContractToken = (name: string): boolean => GRAMMAR_THEME_CONTRACT_NAMES.has(name)
