/**
 * `use-intl-formatter`: a date, a number, a list or a relative time is written by the formatter of `next-intl` (`useFormatter`, `getFormatter`), which
 * holds the locale, the time zone and the named formats of the app. The other right way, `Intl` or `toLocaleString` where the value is drawn, is not ours:
 * it takes the locale and the zone of the machine, so the server and the browser write two texts.
 *
 * WHAT IT LETS THROUGH: `Intl.DateTimeFormat().resolvedOptions()`, which asks the browser for its zone and writes nothing; the other `Intl` tools
 * (`Collator`, `Segmenter`); an `Intl` through an alias; specs; a package at the root of the repository (slot `app.packages`), which has no `next-intl` and is
 * handed the locale and the zone by who calls it.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { isGlobalName, memberName } from "@starci/eslint-grammar/lib/names.mjs"
import { defineRule, type Recommended, type Rules } from "../lib/rule.ts"
import { inSlot, isProductSource } from "../lib/scope.ts"

const FORMATTERS: ReadonlySet<string | null> = new Set(["DateTimeFormat", "NumberFormat", "RelativeTimeFormat", "ListFormat", "DurationFormat"])
const TO_LOCALE: ReadonlySet<string | null> = new Set(["toLocaleString", "toLocaleDateString", "toLocaleTimeString"])
const SPEC = /\.spec\.[cm]?tsx?$/

/** Whether what the formatter makes is only asked for its options. */
const asksOptions = (format: TSESTree.MemberExpression): boolean => {
  const made = format.parent
  return (made.type === "CallExpression" || made.type === "NewExpression") && made.parent.type === "MemberExpression" && memberName(made.parent) === "resolvedOptions"
}

/** A value is written in the reader's locale by next-intl. */
export const useIntlFormatter = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Dates, numbers and lists are written by the formatter of `next-intl`, never by `Intl` or `toLocaleString`." },
    schema: [],
    messages: {
      formatter: "`{{what}}` takes the locale and the time zone of the machine it runs on, so the server and the browser write two texts. Use `useFormatter()` of `next-intl` (`getFormatter()` in a server component), which holds the locale, the zone and the formats of the app.",
    },
  },
  create(context) {
    if (!isProductSource(context) || inSlot(context, "app.packages") || SPEC.test(context.filename)) return {}
    return {
      MemberExpression(node: TSESTree.MemberExpression) {
        const name = memberName(node)
        if (FORMATTERS.has(name) && isGlobalName(context, node.object, "Intl") && !asksOptions(node)) context.report({ node, messageId: "formatter", data: { what: `Intl.${name ?? ""}` } })
        else if (TO_LOCALE.has(name) && node.parent.type === "CallExpression" && node.parent.callee === node) context.report({ node, messageId: "formatter", data: { what: `${name ?? ""}()` } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = { "use-intl-formatter": useIntlFormatter } satisfies Rules

/** Every rule is an error. */
export const recommended: Recommended = { "starci-fe/use-intl-formatter": "error" }
