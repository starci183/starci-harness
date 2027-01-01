/**
 * `no-public-frame-css-props`: a component offers no CSS prop. It draws its own distances, colours and parts, and a caller chooses among the named
 * variants it offers. The other right way, a `className` handed down, is not ours: each caller would then paint the component anew.
 *
 * Looked at: the members of every props type of a component file, the fields of its interfaces included, and the `Omit` and `Pick` that hand a CSS
 * prop on by its name. A leaf may offer `gap`, `padding`, `align` and `justify`: it is the one place that turns a word into a class.
 *
 * WHAT IT LETS THROUGH: a `style` typed as words (`"primary" | "danger"`), which is a variant; a CSS prop taken over whole from a type of another file (`type Props = BoxProps`), since this file does not say what it holds.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule } from "../../shared/rule.ts"
import { isComponentFile, kindOfFile } from "../../shared/scope.ts"
import { keyText } from "../../shared/names.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"

/** Names that hand styling to the caller. */
const STYLE_PROP = /^(?:className|classNames|style|[a-z][A-Za-z0-9]*ClassName)$/
/** Names that hand a distance or a direction to the caller. */
const FRAME_PROPS: ReadonlySet<string> = new Set(["gap", "padding", "align", "justify", "inline", "nested"])
const PICKING_TYPES: ReadonlySet<string> = new Set(["Omit", "Pick"])

/** The names a type spells: `"a"` and each part of `"a" | "b"`. */
const spelledNames = (type: TSESTree.TypeNode | undefined): readonly string[] => {
  if (type?.type === "TSUnionType") return type.types.flatMap(spelledNames)
  return type?.type === "TSLiteralType" && type.literal.type === "Literal" && typeof type.literal.value === "string" ? [type.literal.value] : []
}

/** Whether a type is words alone: `"a"`, or a union of such. */
const namesWordsOnly = (type: TSESTree.TypeNode): boolean => spelledNames(type).length === (type.type === "TSUnionType" ? type.types.length : 1)

/** A component offers named variants, never CSS. */
export const noPublicFrameCssProps = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A component offers no CSS prop: no class name, no style, no distance." },
    schema: [],
    messages: { css: "`{{prop}}` lets each caller paint this component anew. Offer a named variant (`tone`, `size`, a slot) and draw it here." },
  },
  create(context) {
    if (!isComponentFile(context)) return {}
    const isLeaf = kindOfFile(context) === "leaves"
    const judge = (node: TSESTree.Node, prop: string | null): void => {
      if (prop !== null && (STYLE_PROP.test(prop) || (!isLeaf && FRAME_PROPS.has(prop)))) context.report({ node, messageId: "css", data: { prop } })
    }
    return {
      TSPropertySignature(node) {
        const prop = keyText(node.key)
        // `style: "primary" | "danger"` names a variant by words, and a stored record may well call it so; a CSS `style` is an object
        if (prop === "style" && node.typeAnnotation !== undefined && namesWordsOnly(node.typeAnnotation.typeAnnotation)) return
        judge(node, prop)
      },
      TSTypeReference(node) {
        if (node.typeName.type !== "Identifier" || !PICKING_TYPES.has(node.typeName.name)) return
        for (const name of spelledNames(node.typeArguments?.params[1])) judge(node, name)
      },
    }
  },
})

export const rules: Readonly<Record<string, EslintRule.RuleModule>> = eslintRules(exemptFragmentRules({
  "no-public-frame-css-props": noPublicFrameCssProps,
}))
