/**
 * The rules that hold `next-conventions.md` (HFS `FE_NEXT_CONVENTIONS`, with the lead's locale
 * decision: ONE locale pattern everywhere - `next-intl`, a `[locale]` segment, default `vi`,
 * `localePrefix: "as-needed"`, and `proxy.ts` on Next 16).
 *
 * WHY ONE PATTERN. Three repositories held three spellings of the same thing: a `[lang]` segment in
 * the standard's own example, two i18n stacks in one app so that `/` redirected into a 404, and a
 * `middleware.ts` that Next 16 no longer accepts under that name. Each is invisible to a type
 * check and each is found by a reader hitting the wrong page. The rules below hold the spellings a
 * single file can show; whether `routing.ts` carries `localePrefix: "as-needed"` is the
 * architecture machine's read of `modules/i18n`.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { attribute, attributeValue, calleeName, leadingTextOf, stringOf } from "../lib/ast.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { inSlot, } from "../lib/scope.ts"

// -- contexts/code/fe.md --------------------------------------------------------

// -- contexts/code/fe.md -----------------------------------------------

/** A Suspense boundary shows something while it waits. */
export const noNullSuspenseFallback = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`<Suspense>` has a fallback that renders something; `fallback={null}` is forbidden." },
    schema: [],
    messages: {
      nullFallback:
        "`<Suspense>` with a `null` (or missing) fallback: while the subtree loads the reader sees a hole where content will jump in, with no sign anything is happening. Render the loading state of the thing that is loading (the block's skeleton).",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node: TSESTree.JSXOpeningElement) {
        const name = node.name
        const isSuspense =
          (name.type === "JSXIdentifier" && name.name === "Suspense") ||
          (name.type === "JSXMemberExpression" && name.property.name === "Suspense")
        if (!isSuspense) return
        const fallback = attribute(node, "fallback")
        const value = attributeValue(fallback)
        const empty =
          !fallback ||
          !value ||
          (value.type === "Literal" && value.value === null) ||
          (value.type === "Identifier" && value.name === "undefined")
        if (empty) context.report({ node, messageId: "nullFallback" })
      },
    }
  },
})

// -- contexts/code/fe.md ---------------------------------------------------------

/** An href that leaves the app: a scheme, a protocol-relative URL, or an in-page anchor. */
const isExternalHref = (text: string): boolean => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(text)

/** No hand-drawn `<a>` for an internal route; an external one opens safely. */
export const noNativeAnchor = defineRule({
  meta: {
    type: "problem",
    docs: { description: "An internal link uses the locale-aware public navigation entry." },
    schema: [],
    messages: {
      internal:
        "`<a href=\"{{href}}\">` for a route of this app reloads the page, skips prefetch and drops the locale prefix. Use the locale-aware Link with an href built by modules/routes.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node: TSESTree.JSXOpeningElement) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "a") return
        const href = stringOf(attributeValue(attribute(node, "href")))
        if (href !== null && href !== "" && !isExternalHref(href)) context.report({ node, messageId: "internal", data: { href } })
      },
    }
  },
})

// -- contexts/code/fe.md ---------------------------------------------------------

/** The functions whose first argument is a route: the router's methods and the two redirects. */
const isNavigation = (name: string): boolean =>
  name === "redirect" || name === "permanentRedirect" || /(?:^|\.)router\.(?:push|replace|prefetch)$/.test(name)

/** True for `/x`, `/x/y`; false for `//host` and for `/` alone, which every app owns. */
const isInternalPath = (text: string): boolean => text.startsWith("/") && !text.startsWith("//") && text.length > 1

/** The places that may write a route: the routes module (`fe.modules.routes`) and the i18n module (`fe.modules.i18n`). */
const isRoutesModule = (context: AnyContext): boolean => inSlot(context, "fe.modules.routes", "fe.modules.i18n")

/** No route written by hand outside `modules/routes`. */
export const noHardcodedRoute = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A route path is built by `modules/routes`, never written as a literal at a link or a navigation call." },
    schema: [],
    messages: {
      route:
        "`{{path}}` is a route written by hand. When the route moves, every copy of it silently points at a 404, and nothing type-checks the difference. Build it with the href builder in `modules/routes` and use that one function everywhere.",
    },
  },
  create(context) {
    if (isRoutesModule(context)) return {}
    const source = context.sourceCode
    const report = (node: Node, text: string): void => context.report({ node, messageId: "route", data: { path: text } })
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "href") return
        const value = attributeValue(node)
        const lead = leadingTextOf(value)
        if (lead !== null && isInternalPath(lead)) report(node, source.getText(value ?? undefined))
      },
      CallExpression(node: TSESTree.CallExpression) {
        const name = calleeName(node.callee)
        if (!name || !isNavigation(name)) return
        const first = node.arguments[0]
        const lead = leadingTextOf(first)
        if (first && lead !== null && isInternalPath(lead)) report(first, source.getText(first))
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "no-null-suspense-fallback": noNullSuspenseFallback,
  "no-native-anchor": noNativeAnchor,
  "no-hardcoded-route": noHardcodedRoute,
}

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
