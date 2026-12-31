/**
 * `no-raw-brand-value`: a look comes from the Grammar, as a prop, a token class or a token; a colour value stands in `modules/brand/brand.css` alone, with
 * a light and a dark value. The other right ways, a value written where it is used and a `style` on an element, are not ours: they do not follow the
 * brand, the theme or the density.
 *
 * Everywhere, inside a `<Fragment>` too: the JSX `style` attribute, a style written on a DOM node, a hex and a colour function. A region's own look stands
 * in its `*.fragment.css`, moved by `data-*` attributes. Outside a `<Fragment>` also: a palette class, a colour by name, a pixel length.
 *
 * WHAT IT LETS THROUGH: a component's colour word (`tone="danger"`), a fragment link or an id (`href="#fee"`), a `data:` or http URL, a pixel length in the
 * brackets of a class (`no-arbitrary-value` says it), and the content files.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import type { Rule as EslintRule } from "eslint"
import { defineFamilyRules } from "../../lib/rule-contract.ts"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { inFragment } from "../../shared/fragment.ts"
import { isGlobalName, keyText, memberName, unwrapped } from "../../shared/names.ts"
import { defineRule, type Node } from "../../shared/rule.ts"
import { isContentFile } from "../../shared/scope.ts"

/** A hex colour: 3, 4, 6 or 8 digits, not a longer word and not part of an identifier or a path. */
const HEX_COLOR = /(?<![\w&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/

/** A functional colour notation. */
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i

/** The CSS named colours (not `transparent`, `currentcolor` or a system colour, which carry no brand value). */
const NAMED_COLORS = "aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen"

/** A Tailwind arbitrary value that is a named colour: `bg-[red]`, `text-[color:navy]`. A `var(--token)` or a length is not one. */
const ARBITRARY_NAMED_COLOR = new RegExp(String.raw`-\[(?:color:)?(?:${NAMED_COLORS})\](?![\w-])`, "i")

/** A Tailwind default-palette class (`bg-red-500`, `text-slate-900`): a raw colour that skipped the brand tokens. */
const PALETTE_CLASS = /(?<![\w-])(?:bg|text|border|border-[xytrblse]|ring|ring-offset|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|shadow|placeholder)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-(?:50|100|200|300|400|500|600|700|800|900|950)(?![\w-])/

/** A pixel length, not inside an arbitrary-value bracket and not part of a longer number or word. */
const PIXEL_LENGTH = /(?<![\w.#[-])-?(?:\d+\.?\d*|\.\d+)px\b/

/** Attributes whose value is a fragment or an id, where a `#abc` is not a colour. */
const NON_COLOR_ATTRS: ReadonlySet<string | null> = new Set(["href", "id", "htmlFor", "to", "name", "aria-controls", "aria-labelledby", "aria-describedby"])

/** SVG paint attributes: a named colour here is a raw brand value. */
const PAINT_ATTRS: ReadonlySet<string | null> = new Set(["fill", "stroke", "stopColor", "floodColor", "lightingColor"])

const NAMED_PAINT = new RegExp(`^(?:${NAMED_COLORS})$`, "i")

/** The text of a string or an expression-free template, else null. */
const staticString = (node: Node | null | undefined): string | null => {
  if (node?.type === "Literal") return typeof node.value === "string" ? node.value : null
  return node?.type === "TemplateLiteral" && node.expressions.length === 0 ? node.quasis[0]?.value.cooked ?? "" : null
}

/** The name of the JSX attribute a text is the value of; null for any other text. */
const attributeOfText = (node: Node): string | null => {
  let parent = node.parent
  if (parent?.type === "TemplateLiteral") parent = parent.parent
  if (parent?.type === "JSXExpressionContainer") parent = parent.parent
  return parent?.type === "JSXAttribute" && parent.name.type === "JSXIdentifier" ? parent.name.name : null
}

const isModuleSpecifier = ({ parent }: Node): boolean =>
  parent?.type === "ImportDeclaration" || parent?.type === "ExportAllDeclaration" || parent?.type === "ExportNamedDeclaration"

/** `<node>.style`. */
const isStyleMember = (node: Node): boolean => memberName(unwrapped(node)) === "style"

/** A look comes from the Grammar: no style, no raw colour, no pixel length. */
export const noRawBrandValue = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No `style`, hex, colour function, named or palette colour and no px length in TypeScript; tokens only." },
    schema: [],
    messages: {
      style:
        "`style` on an element is a look beside the Grammar's. Use a prop of the Grammar component; inside a `<Fragment>`, a class of its `*.fragment.css`, moved by a `data-*` attribute.",
      domStyle:
        "`{{what}}` writes a look the Grammar cannot follow. Set a prop or a `data-*` attribute and let the stylesheet read it.",
      color:
        "A raw colour (`{{value}}`). A colour value stands in `modules/brand/brand.css`, on a token the Grammar declares, with a light and a dark value. Use the token; a drawing in a `<Fragment>` keeps its colours in its `*.fragment.css`.",
      length:
        "A raw pixel length (`{{value}}`). Spacing and size come from the Grammar's scale, so they move with density, zoom and breakpoint. Use a role prop or a token class.",
    },
  },
  create(context) {
    if (isContentFile(context)) return {}
    const scan = (node: Node, text: string | null | undefined): void => {
      if (!text || text.startsWith("data:") || /^https?:\/\//i.test(text) || isModuleSpecifier(node) || NON_COLOR_ATTRS.has(attributeOfText(node))) return
      const outside = !inFragment(context, node)
      const color = HEX_COLOR.exec(text) ?? COLOR_FUNCTION.exec(text) ?? (outside ? ARBITRARY_NAMED_COLOR.exec(text) ?? PALETTE_CLASS.exec(text) : null)
      if (color !== null) return context.report({ node, messageId: "color", data: { value: color[0].replace(/\($/, "(...)").replace(/^-/, "") } })
      const length = outside ? PIXEL_LENGTH.exec(text) : null
      if (length !== null) context.report({ node, messageId: "length", data: { value: length[0] } })
    }
    const domStyle = (node: Node, what: string): void => context.report({ node, messageId: "domStyle", data: { what } })
    return {
      Literal(node: TSESTree.Literal) {
        scan(node, staticString(node))
      },
      TemplateElement(node: TSESTree.TemplateElement) {
        scan(node, node.value.cooked)
      },
      JSXAttribute(node: TSESTree.JSXAttribute) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : null
        if (name === "style") return context.report({ node, messageId: "style" })
        if (!PAINT_ATTRS.has(name) || inFragment(context, node)) return
        const paint = staticString(node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value)
        if (paint !== null && NAMED_PAINT.test(paint)) context.report({ node, messageId: "color", data: { value: paint } })
      },
      JSXSpreadAttribute(node: TSESTree.JSXSpreadAttribute) {
        const spread = unwrapped(node.argument)
        if (spread.type !== "ObjectExpression") return
        for (const property of spread.properties) {
          if (property.type === "Property" && !property.computed && keyText(property.key) === "style") context.report({ node: property, messageId: "style" })
        }
      },
      AssignmentExpression(node: TSESTree.AssignmentExpression) {
        const target = unwrapped(node.left)
        if (target.type === "MemberExpression" && isStyleMember(target.object)) domStyle(node, `style.${memberName(target) ?? "[name]"} = ...`)
      },
      CallExpression(node: TSESTree.CallExpression) {
        const callee = unwrapped(node.callee)
        if (callee.type !== "MemberExpression") return
        const method = memberName(callee)
        const [first] = node.arguments
        if ((method === "setProperty" || method === "removeProperty") && isStyleMember(callee.object)) domStyle(node, `style.${method}(...)`)
        else if (method === "setAttribute" && staticString(first)?.toLowerCase() === "style") domStyle(node, 'setAttribute("style", ...)')
        else if (method === "assign" && first !== undefined && isStyleMember(first) && isGlobalName(context, callee.object, "Object")) domStyle(node, "Object.assign(element.style, ...)")
      },
    }
  },
})

/** Not wrapped: a style and a raw colour are judged inside a Fragment region too, and the rule itself leaves the rest of a region alone. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules({
  "no-raw-brand-value": noRawBrandValue,
}), "packages/eslint-grammar/docs/brand-values.md")
