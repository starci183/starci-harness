/**
 * starci-grammar/group-gap-order: what stands inside a group is closer together than the group's name is to it.
 *
 * The options of a group (a class that ends in `-options`) laid down a column or a grid stand the inline step (8) apart or less, and the group's name stands
 * the row step (16) above them. As far apart as the name or further, the name reads as one more option.
 * `spacing-scale` judges the number, this rule the relation: 12 is a step of the scale and still too wide here. Options along one line are another relation.
 */
import stylelint from "stylelint"
import type { PostcssResult, RuleBase } from "stylelint"
import type { Root, Rule } from "postcss"

const { createPlugin, utils } = stylelint
const ruleName = "starci-grammar/group-gap-order"

const OPTIONS = /-options(?![\w-])/
const ALONG = /data-grammar-orientation="horizontal"/
const CLOSE: ReadonlySet<string> = new Set(["0", "var(--grammar-inline-gap)", "var(--grammar-identity-gap)"])

const messages = utils.ruleMessages(ruleName, {
    wide: (value: string) => `\`gap: ${value}\` parts the options of a group as far as its name or further. Take var(--grammar-inline-gap), a smaller step, or 0 with a line between them.`,
})

const isColumn = (rule: Rule): boolean => {
    const isNamed = rule.selector.split(",").some((part) => OPTIONS.test(part) && !ALONG.test(part))
    return isNamed && !rule.some((node) => node.type === "decl" && node.prop === "flex-flow" && node.value.startsWith("row"))
}

const groupGapOrder: RuleBase = (primary: unknown) => (root: Root, result: PostcssResult) => {
    if (primary !== true) return
    root.walkRules(OPTIONS, (rule) => {
        if (!isColumn(rule)) return
        rule.walkDecls(/^(?:row-)?gap$/, (node) => {
            const down = /^\S+?\([^)]*\)|^\S+/.exec(node.value.trim())?.[0] ?? node.value
            if (!CLOSE.has(down)) utils.report({ ruleName, result, node, message: messages.wide(node.value) })
        })
    })
}

export default createPlugin(ruleName, Object.assign(groupGapOrder, { ruleName, messages }))
