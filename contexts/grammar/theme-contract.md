# Public Theme Contract

`@starci/grammar` exposes a single, closed public theme contract (`GRAMMAR_THEME_CONTRACT` in `@starci/grammar/common`)
so every app knows exactly which CSS custom properties it may override and where each override belongs.

## The two-place override rule

An app changes Grammar's paint in **at most two places** — never anywhere else:

1. **Build time (`fe/apps/<app>/src/app/theme.css`)**: sets public contract tokens from `GRAMMAR_THEME_CONTRACT` on
   `:root`, `.light` / `[data-theme="light"]`, and `.dark` / `[data-theme="dark"]`. An app that wants a family's
   default palette skips overriding those tokens and imports `@starci/grammar/<family>/theme.css`.
2. **Runtime (`<BrandTheme accent={tenant.brandAccent} />`)**: overrides a tenant's brand accent from a single stored
   `#RGB` / `#RRGGBB` hex. `BrandTheme` derives every light and dark accent token (`--accent`, `--accent-foreground`,
   `--accent-hover`, `--accent-soft*`, `--focus`, `--grammar-dot-accent`) with guaranteed WCAG contrast. `BrandTheme`
   accepts ONLY `accent`, `scope`, `mode`, and `children` — never surface or component-look props.

### Hard boundaries

- **Zero family-private tokens in app CSS:** `--starci-core-*`, `--grammar-*`, and `--offset-pop-*` are private to
  `@starci/grammar` and never part of `GRAMMAR_THEME_CONTRACT` (`isGrammarThemeContractToken` returns `false`).
- **Derived soft pairs:** `--default-soft*`, `--accent-soft*`, `--success-soft*`, `--warning-soft*`, `--danger-soft*`,
  and `--info-soft*` are computed automatically by `tones-soft.css` from the base tones and declared `!important` in
  `@layer starci-grammar-theme`; apps never hand-author soft pairs.
- **Single corner knob:** `--radius` is the only corner token an app sets; every Grammar corner role derives from it.
- **Meaning tones stay fixed:** `--info`, `--success`, `--warning`, and `--danger` never fall back to `--accent`.

## Who sets a value

An app sets HeroUI's tokens in its own CSS and every part of the grammar follows it. It writes no grammar-private
name and may set nothing and take a family's default. Choice `theme.choose.owner`: who sets a value.

| Row | Value | Owner | Where |
|---|---|---|---|
| palette | every colour role of the contract `tokens.colour`, light and dark | the app, else the family's default | `:root`, `.light`, `.dark` in the app's CSS, else `@starci/grammar/<family>/theme.css` (optional, first layer) |
| mode | light or dark | the app | `.dark` on `html`; `GrammarRoot` sets none |
| status pair | `x`, `x-foreground` of each tone; its soft pair `x-soft`, `x-soft-foreground`, `x-soft-hover` | the tone: the app, else the family; the soft pair: Common, never an app or a family | the soft pair is derived from `x` by `src/common/tones-soft.css` (a solid ground at the tone's lightest stop, words at its darkest readable stop, neutral from its own ramp, mirrored in dark, declared `!important` so an app's own soft lines never decide it); read by name (`tone.choose.pair` in [presentation](../ui/presentation.md#type)) |
| radius | `--radius` (the one corner knob) | the app, else the family | the six corner roles of Common (`--grammar-radius-*`, and HeroUI's `--field-radius` as the surface role) derive from it by `calc`; an app sets no other corner |
| type family | `--font-sans`, `--font-mono` | the app; how it loads the face: [PROJECT-BRAND-5](../project/brand.md#project-brand-5-one-module-loads-the-typeface-body-carries-it-and-the-app-serves-it) | sizes, weights and tracking are Common's ramp (`src/common/ramps.css`) |
| motion, opacity, scrollbar | `--disabled-opacity`, `--tooltip-delay`, `--skeleton-animation`, `--scrollbar*` | the app, else HeroUI's | honoured by the grammar; durations are a Common token |
| spacing, control height, target, rhythm | `--grammar-*` | Common | never an app's and never a family's |
| avatar initials | the seed palette | the grammar | identity art, not a theming violation |

No gate judges an app's colours; a family's defaults are drawn by the package's own stories and read in review ([proof](../ui/proof.md) GRAMMAR-NO-TESTS).

## Public token table (`GRAMMAR_THEME_CONTRACT`)

Defaults below are from Core (`@starci/grammar/core/theme.css`) and `tones-info.css`. Families such as Offset Pop
(`@starci/grammar/offset-pop/theme.css`) supply their own defaults for the same public names (for example
`--radius: 1rem`, `--accent: #ff3593`, `--border: #1c1524`).

| Token | Kind | Light default (Core) | Dark default (Core) | Meaning |
|---|---|---|---|---|
| `--background` | surface | `var(--surface)` | `var(--surface)` | Page canvas ground; equals `--surface` in Core and Offset Pop |
| `--surface` | surface | `oklch(100% 0.0008 354.13)` | `oklch(21.03% 0.003 354.13)` | Primary card, pane, rail, and sheet ground |
| `--surface-secondary` | surface | `oklch(95.24% 0.0012 354.13)` | `oklch(25.7% 0.0023 354.13)` | Subtle hover/pressed fill, count chips, and recessed lanes |
| `--surface-tertiary` | surface | `oklch(93.73% 0.0012 354.13)` | `oklch(27.21% 0.0023 354.13)` | Deepest neutral surface step for active neutral fills |
| `--overlay` | surface | `var(--surface)` | `var(--surface)` | Ground of floating popovers, menus, dialogs, and drawers |
| `--overlay-foreground` | ink | `var(--foreground)` | `var(--foreground)` | Primary text ink inside floating overlays |
| `--backdrop` | surface | `oklch(0% 0 0 / 0.5)` | `oklch(0% 0 0 / 0.65)` | Scrim behind modal dialogs and drawers |
| `--default` | surface | `color-mix(in oklab, var(--surface-secondary) 98%, var(--foreground))` | `color-mix(in oklab, var(--surface-secondary) 98%, var(--foreground))` | Neutral control fill |
| `--default-foreground` | ink | `var(--foreground)` | `var(--foreground)` | Ink on `--default` neutral control fills |
| `--segment` | surface | `var(--surface)` | `color-mix(in oklab, var(--surface) 76%, var(--foreground))` | Active pill fill inside segmented controls and filter tabs |
| `--segment-foreground` | ink | `var(--foreground)` | `var(--foreground)` | Ink on `--segment` active pills |
| `--foreground` | ink | `oklch(21.03% 0.0015 354.13)` | `oklch(99.11% 0.0015 354.13)` | Primary body and heading ink |
| `--muted` | ink | `oklch(52% 0.003 354.13)` | `oklch(70.5% 0.003 354.13)` | Secondary helper, metadata, and caption ink |
| `--link` | ink | `var(--foreground)` | `var(--foreground)` | Inline link ink (defaults to `--foreground`, never accent) |
| `--border` | border | `oklch(90% 0.0015 354.13)` | `oklch(28% 0.0015 354.13)` | Structural boundary of cards, controls, and overlays |
| `--separator` | border | `oklch(92% 0.0015 354.13)` | `oklch(25% 0.0015 354.13)` | Hairline divider between rows, sections, and panes |
| `--accent` | brand | `#7547ff` | `#7547ff` | Primary brand fill (primary actions, selected states, `Meter` fills) |
| `--accent-foreground` | brand | `oklch(100% 0 0)` | `oklch(100% 0 0)` | Readable ink on `--accent` fills |
| `--focus` | brand | `#7248ff` | `#7248ff` | Keyboard focus ring colour |
| `--success` | meaning | `oklch(62.8% 0.1941 162.85)` | `oklch(73.29% 0.1941 162.85)` | Affirmative / completed semantic tone |
| `--success-foreground` | meaning | `oklch(21.03% 0.0059 162.85)` | `oklch(21.03% 0.0059 162.85)` | Readable ink on `--success` fills |
| `--warning` | meaning | `oklch(67% 0.159 84.37)` | `oklch(82.03% 0.1392 88.38)` | Caution / attention semantic tone |
| `--warning-foreground` | meaning | `oklch(21.03% 0.0059 84.37)` | `oklch(21.03% 0.0059 88.38)` | Readable ink on `--warning` fills |
| `--danger` | meaning | `oklch(55% 0.2 37.78)` | `oklch(70% 0.17 36.67)` | Destructive / error semantic tone |
| `--danger-foreground` | meaning | `oklch(99.11% 0 0)` | `oklch(21.03% 0.0059 36.67)` | Readable ink on `--danger` fills |
| `--info` | meaning | `oklch(54% 0.18 255)` | `oklch(72% 0.15 250)` | Informative / in-progress semantic tone |
| `--info-foreground` | meaning | `oklch(99.11% 0 0)` | `oklch(21.03% 0.0059 250)` | Readable ink on `--info` fills |
| `--informative` | meaning | `var(--info)` | `var(--info)` | Informative notice alias resolving to `--info` |
| `--informative-soft` | meaning | `var(--info-soft)` | `var(--info-soft)` | Soft informative surface resolving to derived `--info-soft` |
| `--informative-soft-foreground` | meaning | `var(--info-soft-foreground)` | `var(--info-soft-foreground)` | Ink on soft informative surfaces resolving to derived `--info-soft-foreground` |
| `--field-background` | field | `var(--surface)` | `var(--surface)` | Ground of text inputs, selects, and textareas |
| `--field-foreground` | field | `var(--foreground)` | `var(--foreground)` | Input value ink inside form fields |
| `--field-placeholder` | field | `var(--muted)` | `var(--muted)` | Placeholder ink inside empty form fields |
| `--field-border` | field | `transparent` | `transparent` | Resting border colour of form fields |
| `--font-sans` | typography | `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` | same | Primary UI and reading sans-serif font stack, set by the app's font module ([PROJECT-BRAND-5](../project/brand.md#project-brand-5-one-module-loads-the-typeface-body-carries-it-and-the-app-serves-it)) |
| `--font-mono` | typography | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | same | Monospace font stack for code, IDs, and terminal output |
| `--radius` | shape | `0.5rem` | `0.5rem` | Base corner radius from which all Grammar corner roles derive |
| `--surface-shadow` | elevation | `0 8px 28px oklch(21.03% 0.0059 354.13 / 0.07)` | `0 8px 28px oklch(21.03% 0.0059 354.13 / 0.07)` | Elevation shadow for raised cards and popovers |
| `--overlay-shadow` | elevation | `none` | `none` | Shadow applied to overlay panels when overridden by a theme |
| `--terminal-background` | terminal | `oklch(20% 0.01 286)` | `oklch(20% 0.01 286)` | Background of `Terminal` |
| `--terminal-foreground` | terminal | `oklch(92% 0.005 286)` | `oklch(92% 0.005 286)` | Primary output ink inside `Terminal` |
| `--terminal-title-foreground` | terminal | `oklch(72% 0.01 286)` | `oklch(72% 0.01 286)` | Title bar ink inside `Terminal` |

## Runtime API (`@starci/grammar/common`)

- `GRAMMAR_THEME_CONTRACT`: readonly array of `{ name, kind, lightDefault, darkDefault, means }`.
- `GRAMMAR_THEME_CONTRACT_NAMES`: `ReadonlySet<string>` of every public token name.
- `isGrammarThemeContractToken(name: string): boolean`: checks whether a CSS custom property belongs to the public theme contract.
