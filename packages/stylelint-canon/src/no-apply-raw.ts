/**
 * `starci/no-apply-raw` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`): `@apply` composes scale utilities, never a raw value.
 *
 * `@apply bg-[#fff] w-[12px]` smuggles a raw brand value past `raw-brand-value` (which reads declarations) and
 * past the grammar's scale. An arbitrary value is allowed only when it is a token reference
 * (`bg-[var(--accent)]`, `bg-(--accent)`); anything else, and any hex, colour function or pixel length written
 * bare, is refused. An `@apply` utility forced with `!` is refused in every sheet, a Fragment's too (a declaration's `!important` is stylelint's own
 * `declaration-no-important`, which the factory turns on).
 */
import { COLOR_FUNCTION, HEX_COLOR, PIXEL_LENGTH } from "./lib/brand-value.ts"
import { makeRule } from "./lib/make-rule.ts"
import { fileKind, fileOf, isFragmentKind } from "./lib/scope.ts"
import { isKnownToken } from "./lib/vocabulary.ts"

/** `[...]` arbitrary value or `(--token)` variable shorthand at the end of a utility. */
const ARBITRARY = /\[([^\]]*)\]/
const VARIABLE_SHORTHAND = /\(\s*(--[\w-]+)\s*\)/

/** The token names a `var(...)` or shorthand reference inside an arbitrary value uses, or null when it is not one. */
const tokenOf = (inner: string): string | null => {
  const match = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(inner.trim().replace(/^[\w-]+:/, ""))
  return match?.[1] ?? null
}

export const noApplyRaw = makeRule(
  "no-apply-raw",
  {
    important: (utility: string) => `\`@apply ${utility}\` forces importance. Remove the \`!\`; fix the cascade instead.`,
    arbitrary: (utility: string) =>
      `\`@apply ${utility}\` applies an arbitrary value. Arbitrary values are raw values by another name; use a scale utility, or a token reference such as \`[var(--accent)]\`.`,
    raw: (utility: string) =>
      `\`@apply ${utility}\` writes a raw colour or pixel value. Apply a scale utility from the grammar instead.`,
  },
  ({ root, report, options }) => {
    const fragment = isFragmentKind(fileKind(fileOf(root)))
    root.walkAtRules("apply", (rule) => {
      for (const utility of rule.params.split(/\s+/).filter(Boolean)) {
        if (/^!|!$|!important/i.test(utility)) {
          report(rule, "important", [utility], { word: utility })
          continue
        }
        // a region's look is the app's own
        if (fragment) continue
        const variable = VARIABLE_SHORTHAND.exec(utility)
        if (variable) {
          if (!isKnownToken(variable[1] ?? "", options.appTokens)) report(rule, "arbitrary", [utility], { word: utility })
          continue
        }
        const arbitrary = ARBITRARY.exec(utility)
        if (arbitrary) {
          const token = tokenOf(arbitrary[1] ?? "")
          if (token === null || !isKnownToken(token, options.appTokens)) {
            report(rule, "arbitrary", [utility], { word: utility })
          }
          continue
        }
        if (HEX_COLOR.test(utility) || COLOR_FUNCTION.test(utility) || PIXEL_LENGTH.test(utility)) {
          report(rule, "raw", [utility], { word: utility })
        }
      }
    })
  },
)
