/**
 * The "why" of each rule of this canon, in the same shape as `@starci/eslint-canon-fe`'s `lib/why.mjs`.
 *
 * A stylelint message is written for the developer at the terminal, in English. The agent that reads a failed land
 * gate needs the catalogue's sentence instead: the finding code (a key of `modules/kernel/failure-codes.yaml`), an
 * English headline (`en`) with `<file>` / `<what>` placeholders the reader fills from the stylelint location, and one
 * sentence "what do I do now" (`fix`). The owner reads both in Vietnamese through the declared message catalog: the
 * `en` and `fix` strings are the keys of `modules/i18n/messages/canon.yaml` (`translator('vi')(entry.en)` hands back the
 * Vietnamese of the same sentence). Every rule has an entry; the twin test refuses a rule with none and an entry for
 * a rule that does not exist.
 */

/** The finding code, the English headline and the one-sentence next step of a rule. */
export interface Why {
  code: string
  en: string
  fix: string
}

export const why: Record<string, Why> = {
  "token-only": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "CSS in `<file>` uses `<what>`, which is not a grammar token. Colour, spacing, radius and type come only from grammar tokens; a private variable name is a second design system.",
    fix: "Replace it with a grammar `var(--...)` (`--grammar-*`, a family token, a semantic token) or a neutral keyword.",
  },
  "raw-brand-value": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "CSS in `<file>` writes a raw colour/length value (`<what>`: hex, rgb, hsl, oklch or px). Raw values may live only in `modules/brand/brand.css`, with both a light and a dark value.",
    fix: "Use a grammar token; for a brand colour declare it in `modules/brand/brand.css` for both light and dark.",
  },
  "no-apply-raw": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`@apply <what>` in `<file>` applies an arbitrary value or a raw value. An arbitrary value is a raw value renamed, slipping past the grammar scale.",
    fix: "Use a utility from the scale, or a token reference of the form `[var(--...)]`.",
  },
  "no-important": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`!important` in `<file>` (`<what>`). It wins the priority fight by making the next one unwinnable, and lets a grammar override survive a rebrand.",
    fix: "Drop `!important`; fix the cascade order (grammar's layers already decide who wins).",
  },
  "radius-role": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` sets a corner of its own (`<what>`): a px or rem border-radius, a radius property other than `--radius`, or a corner token the Grammar's six roles replaced. Every corner is a Grammar role derived from the one knob `--radius`.",
    fix: "Delete the corner; set only `--radius` in `modules/brand/brand.css` and let the Grammar part draw its role.",
  },
  "globals-shape": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`globals.css` (`<file>`) contains `<what>`. The global stylesheet holds only `@import`, `@source` and token declaration blocks.",
    fix: "Move the styling into grammar utilities; inside `globals.css` keep only `@import`/`@source` and tokens that alias `var(--...)`.",
  },
  "no-token-redefinition": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` redeclares a grammar token (`<what>`). A grammar token may be assigned only in `modules/brand/brand.css`; a CSS module or `globals.css` redeclaring one makes a component leave the family and unrebrandable.",
    fix: "Delete the declaration; to change the value, change it in `modules/brand/brand.css`, for both light and dark.",
  },
  "no-grammar-private-token": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` reads or writes a private token of the grammar (`<what>`). `--grammar-*`, `--starci-core-*` and `--offset-pop-*` are the grammar's own plumbing.",
    fix: "Theme through HeroUI's tokens in `modules/brand/brand.css` and compose through the grammar's props; delete the private token.",
  },
  "theme-layer-shape": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`brand.css` (`<file>`) has the wrong shape (`<what>`). The brand layer declares only HeroUI tokens (and the grammar's own, and the colour tokens of the app palette its package declares), in light blocks (`:root`, `.light`) and dark blocks (`.dark`).",
    fix: "Keep only token declarations in `:root`, `.light` and `.dark` (or `@media (prefers-color-scheme: dark)`), on HeroUI's token names.",
  },
  "palette-owner": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` defines an app palette token (`<what>`). The palette a brand package declares by its `starci.brand.prefix` is defined only in that package's `modules/brand/brand.css`; every other stylesheet reads it with `var()`.",
    fix: "Delete the declaration here; define the token in the brand package's `modules/brand/brand.css`, as a colour, for light and dark, and read it with `var(--...)`.",
  },
  "no-inline-lint-config": {
    code: "HFS_INLINE_SUPPRESSION",
    en: "A comment disabling a rule sits at `<file>:<line>`. HFS does not allow in-place suppression - fix the code, or propose a rule change.",
    fix: "Remove `stylelint-disable` and fix the cause.",
  },
  "no-css-module": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "`<file>` is a CSS module. HFS forbids `*.module.css`: a private stylesheet per component is where a second design system begins.",
    fix: "Delete the file; style with grammar components and tokens, and extend grammar where it falls short.",
  },
  "no-class-selector": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "CSS in `<file>` has a class selector (`<what>`). App CSS does not define components; styling flows through grammar components and tokens.",
    fix: "Remove the rule; use a grammar component or token instead of a private class.",
  },
  "fragment-scope": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "The Fragment stylesheet `<file>` has `<what>` outside its region: a selector, keyframes name or custom property without the file's prefix, a `:root`, `html`, `body` or Grammar-stamp selector, or no declared prefix for `fragment.css`.",
    fix: "Prefix every top-level class, `@keyframes` and custom property with the file's kebab name (`site-hero.fragment.css` uses `.site-hero...`), or with a prefix of `starci.fragmentPrefixes` for `fragment.css`; delete the global selector.",
  },
  "no-hand-built-lookalike": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "The Fragment stylesheet `<file>` hand-builds a Grammar component lookalike (`<what>`). App code composes Grammar components instead of redrawing tiles, badges, avatars, cards, tabs, quotes or tables in fragment CSS.",
    fix: "Delete the lookalike rule and compose the corresponding Grammar component (`IconTile`, `Badge`, `Avatar`, `SurfaceCard`, `Tabs`, `Quote` or `DataTable`) instead.",
  },
  "breakpoint-scale": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "A `@media` in `<file>` uses breakpoint `<what>` outside the grammar scale, so the layout changes at a width different from the other components.",
    fix: "Use a breakpoint of the grammar scale (30rem, 40rem, 48rem, 70rem), or the px equivalent at 16px/rem.",
  },
  "spacing-scale": {
    code: "FE_SPACING_OFF_SCALE",
    en: "CSS in `<file>` spaces content with `<what>`, which is not a step of the spacing scale (0 4 8 12 24 32), or with a fluid value.",
    fix: "Use the Grammar token of the role (`--grammar-inset`, `--grammar-row-gap`, `--grammar-section-gap`, ...); a value between steps belongs to the nearer step.",
  },
  "source-resolves": {
    code: "FE_STYLE_SOURCE_UNRESOLVED",
    en: "`@source` in `<file>` points at a path that does not exist (`<what>`). Tailwind scans no file and silently drops the utilities the components use.",
    fix: "Fix the `@source` path so it points at a real directory, resolved from the CSS file itself.",
  },
  "component-owns-look": {
    code: "FE_STYLE_TOKEN_ONLY",
    en: "A Grammar rule in `<file>` styles `<what>` outside its owning component section or through a foreign component ancestor.",
    fix: "Move the look declaration into the component's own `/* @grammar-owner: <Component> */` section and drive contextual differences via React context or a fact prop.",
  },
}
