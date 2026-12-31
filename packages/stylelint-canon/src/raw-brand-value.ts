/**
 * `starci/raw-brand-value` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`, the CSS half; the TypeScript half is
 * `@starci/eslint-grammar` `no-raw-brand-value`, and both read one set of patterns, `lib/brand-value.ts`).
 *
 * A value written in place where a token stands:
 *   - a raw brand value: a hex, a colour function (`rgb`, `hsl`, `oklch`, `color-mix`, ...), a named colour or a pixel length. It may be written only
 *     in `modules/brand/brand.css`, on the tokens the grammar declares, with a light and a dark value;
 *   - a type value (`font-family: Inter`, `font-weight: 700`, `line-height: 1.5`) that is no token and no neutral keyword;
 *   - a `var()` of a token nobody publishes: a private namespace (`--nv-*`) is a second design system.
 *
 * WHAT IT LEAVES. A length of a padding, margin, gap or scroll inset is `spacing-scale`'s; a length of a corner is `radius-role`'s. `globals.css` is
 * judged whole by `globals-shape`. A declaration of a private token of the grammar is `no-grammar-private-token`'s.
 */
import { findRawBrandValue } from "./lib/brand-value.ts"
import { makeRule } from "./lib/make-rule.ts"
import { fileKind, fileOf } from "./lib/scope.ts"
import { isTypography, strictProblem, unknownVar } from "./lib/values.ts"
import { isPrivateToken } from "./lib/vocabulary.ts"
import { isSpacingProperty, onScale } from "./spacing-scale.ts"
import { isCornerProperty } from "./radius-role.ts"

export const rawBrandValue = makeRule(
  "raw-brand-value",
  {
    color: (value: string, prop: string) =>
      `A raw colour value (\`${value}\`) in \`${prop}\`. Colour values exist only in \`modules/brand/brand.css\`, on the tokens the grammar declares, with a light and a dark value. Use a grammar token: \`var(--...)\`.`,
    length: (value: string, prop: string) =>
      `A raw pixel length (\`${value}\`) in \`${prop}\`. Pixel values exist only in \`modules/brand/brand.css\`; spacing and size come from the grammar's scale so they move with density, zoom and breakpoint.`,
    type: (prop: string, text: string) =>
      `\`${prop}: ${text}\` is a type value written in place. Use a token (\`var(--...)\`) or a neutral keyword.`,
    unknown: (name: string) =>
      `\`var(${name})\` names a token the grammar does not publish. A look comes from the grammar's tokens and the semantic layer; a private token namespace is a second design system.`,
  },
  ({ root, report, options }) => {
    const kind = fileKind(fileOf(root))
    if (kind === "globals") return
    root.walkDecls((decl) => {
      if (isPrivateToken(decl.prop)) return
      const unknown = unknownVar(decl.value, options.appTokens)
      if (unknown) return report(decl, "unknown", [unknown.name], { word: unknown.name })
      if (kind === "brand") return
      const raw = findRawBrandValue(decl.value, decl.prop)
      // a distance is `spacing-scale`'s and a corner `radius-role`'s; a custom property that carries a step is judged here for writing it in pixels
      const distance = raw?.kind === "length" && isSpacingProperty(decl.prop) && (!decl.prop.startsWith("--") || !onScale(Number.parseFloat(raw.value), "px"))
      if (raw && !(raw.kind === "length" && (distance || isCornerProperty(decl.prop)))) {
        return report(decl, raw.kind, [raw.value, decl.prop], { word: raw.value.replace(/\(\.\.\.\)$/, "(") })
      }
      if (!isTypography(decl.prop)) return
      const problem = strictProblem(decl.value)
      if (problem) report(decl, "type", [decl.prop, problem], { word: problem })
    })
  },
  { look: true },
)
