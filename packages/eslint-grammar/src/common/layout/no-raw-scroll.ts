import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import { classTextVisitors } from "../../shared/class-text.ts"
import { underLookalike } from "../boundary/no-hand-built-lookalike.ts"

/**
 * Grammar never shows scrollbars. Every scroll area is drawn by Grammar, which hides the bar and
 * fades the edge where content continues (HeroUI's ScrollShadow behaviour). An app element that makes its own scroll area with
 * an `overflow-y-auto` / `overflow-auto` class (or the `-x-`, `-scroll` forms) has no such edge and, in a browser that draws bars, shows one.
 *
 * WHAT IT READS. In product source, the `className` / `class` attribute of an element (every string in it, a template literal's
 * text included) and a class string declared as a constant, as in a `classNames.ts`, with any variant prefix (`md:overflow-y-auto`).
 *
 * WHAT IT LEAVES ALONE. `overflow-hidden`, `overflow-clip`, `overflow-visible`, a class that only shares a prefix, and non-product source
 * (Grammar's own sources are not product source).
 */

/** `overflow-auto`, `overflow-y-auto`, `overflow-x-scroll` and the like, not part of a longer class name. */
export const RAW_SCROLL = /(?<![\w-])overflow-(?:[xy]-)?(?:auto|scroll)(?![\w-])/

/** An app scroll area is drawn by Grammar's scroller, never by an `overflow-*-auto` class on the app's own element. */
export const noRawScroll: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Grammar never shows scrollbars; a scroll area is a Grammar scroller or `PaneSection scroll`, not an `overflow-y-auto` class." },
    schema: [],
    messages: {
      raw: "`{{token}}` makes a scroll area outside Grammar. Grammar never shows scrollbars: every scroll area fades its edge where content continues and hides the bar. Use the Grammar scroller (`VerticalScrollRegion`, `HorizontalScrollRegion`) or `PaneSection scroll`, which keep wheel and keyboard scrolling.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const report = (node: TSESTree.Node, text: string | null): void => {
      const match = RAW_SCROLL.exec(text ?? "")
      if (match !== null && !underLookalike(context, node)) context.report({ node: node as never, messageId: "raw", data: { token: match[0] } })
    }
    const { VariableDeclarator, Property } = classTextVisitors(context as never, report as never)
    return {
      ...({ VariableDeclarator, Property } as Rule.RuleListener),
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || (node.name.name !== "className" && node.name.name !== "class") || node.value === null) return
        report(node, context.sourceCode.getText(node.value as never))
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-raw-scroll": noRawScroll,
})
