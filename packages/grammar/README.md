# `@starci/grammar`

`@starci/grammar` splits a UI kit into one shared contract and several visual families. The
contract has no business logic. Common owns the typed props, semantics, renderer anatomy, universal
states and scales, and the family registry. Core and Offset Pop are sibling families.
Each one implements the same contract with its own scoped visual DNA. The package contains no
routes, domain entities, product decisions or feature-named shells.

Common publishes its renderers through `COMMON_GRAMMAR_COMPONENTS`. Every family renders all of them. A family changes presentation
only: props, DOM, ARIA and keyboard behaviour stay the same.

## Install

```sh
npm install @starci/grammar @heroui/react react react-dom
```

The package needs Node.js 22 or newer. Its peer dependencies are React 19+, `react-aria-components` and `@heroui/react`
3.2+. Mermaid (for `MermaidDiagram`) is a pinned dependency, imported lazily on the first diagram. Load the HeroUI stylesheet once in the app, as HeroUI's own setup describes. Then import
exactly one Grammar family stylesheet, and after it, if you want one, that family's optional `theme.css` followed by your
own tokens. Each family sheet already imports Common anatomy first.

| Entry point | Root component | Stylesheet |
| --- | --- | --- |
| `@starci/grammar/common` | `GrammarRoot` (neutral) | `@starci/grammar/common/styles.css` (`common.css`) |
| `@starci/grammar/core` | `CoreGrammarRoot` | `@starci/grammar/core/styles.css` (`core.css`) |
| `@starci/grammar/offset-pop` | `OffsetPopGrammarRoot` | `@starci/grammar/offset-pop/styles.css` (`offset-pop.css`) |

The Core and Offset Pop entry points re-export all of Common, so an app imports its components and
its root from one place.

## The root per family

### Common (neutral structure only)

```tsx
import { Button, GrammarRoot, Page, SurfaceCard } from "@starci/grammar/common"
import "@starci/grammar/common/styles.css"

export const App = () => (
  <GrammarRoot>
    <Page>
      <SurfaceCard label="Welcome"><Button variant="primary">Start</Button></SurfaceCard>
    </Page>
  </GrammarRoot>
)
```

### Core

```tsx
import { CoreGrammarRoot, Grid, Page, SurfaceCard } from "@starci/grammar/core"
import "@starci/grammar/core/styles.css"
import "@starci/grammar/core/theme.css" // optional: Core's default palette; skip it to use your own

export const ProductSurface = () => (
  <CoreGrammarRoot>
    <Page>
      <Grid
        kind="main-rail"
        primary={<SurfaceCard ariaLabel="Main">…</SurfaceCard>}
        rail={<SurfaceCard ariaLabel="Progress">…</SurfaceCard>}
      />
    </Page>
  </CoreGrammarRoot>
)
```

Core is HeroUI as it comes: an app on Core sets the accent (in `theme.css`, or `<BrandTheme accent>` for a tenant's colour)
and no other colour token of HeroUI. The app also loads the Inter file behind `--font-sans`; without it the system face stands in.

`STARCI_CORE_DNA` exposes the immutable design values. `STARCI_CORE_SPACING_SCALE` exposes the
4px spacing steps. `STARCI_CORE_TOKEN_NAMES` lists the CSS variables, and
`STARCI_CORE_TOKEN_DEFAULTS` / `STARCI_CORE_DARK_TOKEN_DEFAULTS` hold their exact packaged values.
Core's DNA declares a shadow without a border at top surface depth, and a soft fill with neither
at nested depth.

### Offset Pop

```tsx
import { Button, OffsetPopGrammarRoot, SurfaceCard, Toaster } from "@starci/grammar/offset-pop"
import "@starci/grammar/offset-pop/styles.css"
import "@starci/grammar/offset-pop/theme.css" // optional: the pastel default palette; skip it to use your own

export const App = () => (
  <OffsetPopGrammarRoot>
    <SurfaceCard label="Today"><Button variant="primary">Play</Button></SurfaceCard>
    <Toaster label="Notifications" dismissLabel="Dismiss" />
  </OffsetPopGrammarRoot>
)
```

## One root, one mode, one theme

An app mounts one family root around itself and imports that family's stylesheet once. Light or dark is the app's: the class
`.dark` on `html`, which `useSystemColorScheme` writes for an app that follows the system. What an app may set is the closed
list `GRAMMAR_THEME_CONTRACT`; `--starci-core-*`, `--grammar-*` and `--offset-pop-*` are the package's own.

## Client-side navigation

Every Grammar root (`GrammarRoot`, `CoreGrammarRoot`, `OffsetPopGrammarRoot`) accepts `navigate(path)` and `useHref(href)` and
mounts react-aria's `RouterProvider`. Pass your router's functions once at the root and every Grammar `Link`, `Button href`,
`Breadcrumbs` item, `ListBox`/`Menu` item `href` `href` navigates inside the app without a reload.

```tsx
import { useHref, useNavigate } from "react-router-dom"
import { CoreGrammarRoot } from "@starci/grammar/core"

export const Root = ({ children }: { children: React.ReactNode }) => {
  const navigate = useNavigate()
  return <CoreGrammarRoot navigate={(path) => navigate(path)} useHref={useHref}>{children}</CoreGrammarRoot>
}
```

Mount the root inside the router. Without `navigate` the links behave as plain anchors.

## Family scope, layering and the overlay portal rule

The package keeps three stylesheet layers in one fixed cascade order:
`@layer starci-grammar-theme, starci-grammar-common, starci-grammar-core, starci-grammar-offset-pop`.

- **`common`** (`@starci/grammar/common/styles.css`) is the shared structural base and de-facto core look: typed props, semantics, renderer anatomy, universal scales, ramps, and shared component rules (including the pill radius on `Button`).
- **`core`** (`@starci/grammar/core/styles.css`) holds only real core-family deltas over `common` (the Core root ground, ink and font family).
- **`offset-pop`** (`@starci/grammar/offset-pop/styles.css`) layers its playful family deltas (2px ink outlines, hard offset shadows, token rebinds) on top of `common`.

A family paints only inside its root. Each family stylesheet is scoped to
`.grammar-common-root[data-grammar-family="<id>"]` inside its own cascade layer:
`starci-grammar-common` comes first, then `-core` and `-offset-pop`. No family sheet
imports a sibling family's sheet. So two families can share a page, each inside its own root, and
nested roots resolve to the innermost one.

Enter in the only typed field of a `Dialog` presses its footer's one primary button (story `Overlays/Dialog enter`): not while that button is locked or
busy, not from a `Textarea`, not with a second typed field, and not where the body is a `Form`, which submits itself.

Overlays follow the same rule. `Dialog`, `AlertDialog`, `Drawer`, `Popover`, `DropdownMenu`, and
the list and calendar popovers of `Select`, `ComboBox`, `DatePicker` and `DateRangePicker` portal
into the **nearest** `.grammar-common-root`, not into `document.body`
(`resolveOverlayContainer`, `GRAMMAR_ROOT_SELECTOR`). Because of this, family selectors, tokens,
and the forced-colours mapping still reach the overlay surface. Two things
follow for apps:

- Render overlay triggers inside the family root. An overlay opened from outside every root falls
  back to `document.body` and loses the family styling.
- Mount one `<Toaster>` **inside** the family root, usually as the root's last child. Push toasts
  with `toastQueue.add({ title, tone, action, timeout })`, or give the Toaster its own
  `createToastQueue()`. A Toaster outside the root renders unstyled.

## Optional peers of the extensions

A heavy library is an optional peer of one extension. Install it only when the app imports that entry. An extension's job
is never drawn by hand and its library never imported by the app; an app builds its own rich text editor or PDF viewer from
public Grammar parts, and no animation library is used anywhere.

| Entry | Its job | Stylesheet | Install |
| --- | --- | --- | --- |
| `@starci/grammar/core/ext/graph` | a structure the reader follows: a run's flow, a data map, a knowledge map, Mermaid source | `core/ext/graph.css` | `@xyflow/react`, `elkjs`, `d3-force`, `beautiful-mermaid` |
| `@starci/grammar/core/ext/markdown` | a long authored document | `core/ext/markdown.css` | `unified`, `remark-parse`, `remark-gfm`, `remark-directive`, `mdast-util-directive`, `shiki` |
| `@starci/grammar/core/ext/recharts` | charts, sparklines, donuts | | `recharts` |
| `@starci/grammar/core/ext/dropzone` | files and folders from the reader (one picture is `FileDropzone`) | | `react-dropzone` |
| `@starci/grammar/core/ext/chat` | a chat between one reader and an assistant | `core/ext/chat.css` | `@assistant-ui/react` |
| `@starci/grammar/core/ext/demo` | a choreographed product walkthrough | `core/ext/demo.css` | nothing |
| `@starci/grammar/core/ext/remotion` | a moving picture drawn by code | `core/ext/remotion.css` | `@remotion/player`, `remotion` |

## Package checks

`npm test` runs these; the package has no spec, test or screenshot.

| Command | Refuses |
| --- | --- |
| `npm run typecheck` | a type error in the sources, the stories or the scripts |
| `npm run lint` | a literal look, a broken tier, a stylesheet out of the rules |
| `npm run check:loading` | a region without its loading state |
| `npm run check:client`, `check:directives` | a client boundary or directive in the wrong place |
| `npm run check:tones`, `check:type` | a tone token or a type role outside the contract |
| `npm run check:brand-contract` | a theme token outside the public contract |
| `npm run check:libraries` | a graph, motion or app-owned library outside its extension |
| `npm run check:page-document`, `check:landing-apis` | a broken page or landing API |
| `npm run check:examples` | a page example that differs from its story |
| `npm run check:parity` | a HeroUI wrapper that differs from the vendor without a reason |
| `npm run build` | a build that fails or a directive lost in `dist/` |

`dist/` is not tracked: run `npm run build` here after pulling a change.

## Changes

[CHANGELOG.md](CHANGELOG.md) says what each version changes and what an app does to take it. What each component is, and when to
use it, stands in its JSDoc beside its types. Who changes the package reads
[MAINTAINING.md](MAINTAINING.md).
