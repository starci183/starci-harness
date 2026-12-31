import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { attributeOf, elementNameOf, grammarName, hasSpread, nameOf, renderedChildren, stringProp } from "../../lib/grammar-jsx.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import { isSiteFile } from "../../lib/site-scope.ts"
import type { Context, Node } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
/**
 * A card is one object (CARD-OBJECT): a customer, an agent, a provider, a plan, a message, an approval, a dialog or an overlay. A collection (a list, a
 * table, facts, figures, disclosures, a choice), a form and a placeholder stand flat, in a `Section` or on their own, never in a card.
 *
 * WHAT IT READS. In product source, a Grammar `SurfaceCard` of the body kind (no `kind`, or `kind="body"`) whose ONLY content is one of:
 *   - a table: `DataTable`
 *   - a section: `Section` of any kind (a list, a region or a figures ribbon)
 *   - rows: `DescriptionList`, `Accordion`
 *   - a form or a lone field: `Form`, `Fieldset`, `Input`, `Textarea`, `Select`, `ComboBox`, `SearchField`, `NumberField`, `RadioGroup`, `CheckboxGroup`
 *   - a placeholder: `EmptyNotice`
 *   - markdown: `Markdown`
 *   - a chart: `BarChart`, `LineChart`, `Sparkline`, `ProportionBar`, `MermaidDiagram`
 * The body is read through fragments, `cond && <x/>`, `cond ? <x/> : <y/>` and `.map`, and through the layout wrappers `Stack`, `Cluster`, `Inline`, `Grid`
 * and a plain `div` that hold that one content.
 *
 * A card (any kind but `tile`) whose body holds MORE than one collection, form or chart, at any depth, is refused too (`many`): the second is no part of the
 * object and stands flat in its own `Section`.
 *
 * WHAT IT LEAVES ALONE. A card with `measure="formCompact"` (the sign-in form with no page around it), a `kind="tile"` card, a body card with more than one
 * content (an object's name or facts beside a control is an object), a card with a JSX spread, a non-Grammar `SurfaceCard`, and non-product source.
 * On the public site (`isSiteFile`), a card whose one content is a `Form` that sends (it holds a Grammar `Button type="submit"`) is the site's
 * request: a contact, sign-up or quote request standing beside its pitch, which the visitor fills and sends as one message (CARD-OBJECT case-2).
 * A console form, a site form that sends nothing, a lone field, a `Fieldset` and every collection stay refused on the site too.
 *
 * NO AUTOFIX. The move changes the structure (the card's `label` becomes the `Section` title), which the author reads.
 */

/** The layout wrappers read through, so a card holding one `Stack` of one table is a card holding a table. */
const WRAPPERS: ReadonlySet<string> = new Set(["Stack", "Cluster", "Inline", "Grid"])

type Replacement = { readonly content: string; readonly fix: string }

const TABLE: Replacement = {
  content: "a `DataTable`",
  fix: "Put the table flat under its Section (`<Section title ...><DataTable .../></Section>`).",
}
const FORM: Replacement = {
  content: "a form",
  fix: "Put the form flat under a Section (`<Section title ...><Form .../></Section>`); a sign-in form with no page around it keeps `measure=\"formCompact\"`.",
}
const FIELD: Replacement = {
  content: "one field",
  fix: "Put the field in a Section (`<Section title ...><Form><Input .../></Form></Section>`); a sign-in form with no page around it keeps `measure=\"formCompact\"`.",
}
const CHART: Replacement = {
  content: "a chart",
  fix: "Put the chart flat under a Section (`<Section title ...><BarChart .../></Section>`).",
}
const DISCLOSURES: Replacement = {
  content: "disclosures",
  fix: "Put the disclosures flat under a Section (`<Section title ...><Accordion items={...} /></Section>`).",
}

/** What each lone content is, in the words the message uses, and where it stands instead. */
const CONTENT: ReadonlyMap<string, Replacement> = new Map<string, Replacement>([
  ["DataTable", TABLE],
  ["DescriptionList", { content: "a `DescriptionList`", fix: "Put the facts flat under a Section (`<Section title ...><DescriptionList isDivided items={...} /></Section>`); the facts of ONE object stay in that object's card beside its name or a control." }],
  ["Accordion", DISCLOSURES],
  ["Form", FORM],
  ["Fieldset", FORM],
  ["Input", FIELD],
  ["Textarea", FIELD],
  ["Select", FIELD],
  ["ComboBox", FIELD],
  ["SearchField", FIELD],
  ["NumberField", FIELD],
  ["RadioGroup", FIELD],
  ["CheckboxGroup", FIELD],
  ["EmptyNotice", { content: "an `EmptyNotice`", fix: "An empty state stands on its own: drop the card and keep the `EmptyNotice`." }],
  ["Markdown", { content: "`Markdown`", fix: "Put the text flat under a Section (`<Section title ...><Markdown .../></Section>`)." }],
  ["BarChart", CHART],
  ["LineChart", CHART],
  ["Sparkline", CHART],
  ["ProportionBar", CHART],
  ["MermaidDiagram", CHART],
])

/** The contents a card holds one of: what `CONTENT` names but a lone field, and the row and diagram parts that only stand beside another content. */
const COUNTED: ReadonlySet<string | null> = new Set([
  "ListBox", "ItemList", "ListRow", "DescriptionList", "DataTable", "BarChart", "ProportionBar", "Sparkline", "Timeline", "Accordion",
  "MermaidDiagram", "Form", "FormGrid", "Fieldset", "Gallery", "ScheduleGrid", "Board", "Stepper",
])

/** The counted contents below a node, in source order, not looking into one of them. */
const countedIn = (context: Context, node: Node): string[] => {
  if (node.type === "JSXElement") {
    const name = grammarName(context, node.openingElement)
    const kind = name === "Section" ? stringProp(node.openingElement, "kind") : null
    if (name !== null && COUNTED.has(name)) return [name]
    if (kind === "list" || kind === "figures") return [`Section ${kind}`]
  }
  return (context.sourceCode.visitorKeys[node.type] ?? []).flatMap((key) => {
    const child: unknown = Reflect.get(node, key)
    return (Array.isArray(child) ? child : [child]).flatMap((entry: unknown) => (entry !== null && typeof entry === "object" && "range" in entry ? countedIn(context, entry as Node) : []))
  })
}

/** What a `Section` of this kind is and where it stands instead. */
const sectionContent = (kind: string | null): Replacement => {
  if (kind === "list") return { content: "a `Section kind=\"list\"`", fix: "A list is flat: drop the card and keep `<Section kind=\"list\" title ... items={...} />`, which titles itself." }
  if (kind === "figures") return { content: "a `Section kind=\"figures\"`", fix: "A ribbon is flat: drop the card and keep `<Section kind=\"figures\" items={...} />`." }
  return { content: "a `Section`", fix: "A section stands flat on the page: drop the card and keep the `Section`; its title is the card's `label`." }
}

/** True when the card is a body card: no `kind`, or `kind="body"`. A `kind` that is not a literal is left to the compiler. */
const isBodyCard = (opening: TSESTree.JSXOpeningElement): boolean => {
  const attribute = attributeOf(opening, "kind")
  return attribute === undefined || stringProp(opening, "kind") === "body"
}

/** The lone content found: what it is, and its element. */
type Lone = Replacement & { readonly element: TSESTree.JSXElement }

/** The one content a list of rendered children holds, looked through the layout wrappers, or null when it holds none or more than one. */
const loneContent = (context: Context, children: readonly Node[]): Lone | null => {
  if (children.length !== 1) return null
  const child = children[0]
  if (child === undefined || child.type !== "JSXElement") return null
  const opening = child.openingElement
  if (elementNameOf(child) === null || hasSpread(opening)) return null
  const grammar = grammarName(context, opening)
  if (grammar === "Section") return { ...sectionContent(stringProp(opening, "kind")), element: child }
  if (grammar !== null && WRAPPERS.has(grammar)) return loneContent(context, renderedChildren(child.children))
  if (opening.name.type === "JSXIdentifier" && opening.name.name === "div") return loneContent(context, renderedChildren(child.children))
  if (grammar === null) return null
  const found = CONTENT.get(nameOf(opening.name) ?? "")
  return found === undefined ? null : { ...found, element: child }
}

/** True when a Grammar `Button type="submit"` stands anywhere inside the element: the form sends. */
const sends = (context: Context, root: TSESTree.JSXElement): boolean => {
  const visit = (node: Node): boolean => {
    if (node.type === "JSXElement") {
      const opening = node.openingElement
      if (grammarName(context, opening) === "Button" && stringProp(opening, "type") === "submit") return true
      return node.children.some(visit)
    }
    if (node.type === "JSXFragment") return node.children.some(visit)
    if (node.type === "JSXExpressionContainer") return node.expression.type !== "JSXEmptyExpression" && visit(node.expression)
    if (node.type === "LogicalExpression") return visit(node.right)
    if (node.type === "ConditionalExpression") return visit(node.consequent) || visit(node.alternate)
    return false
  }
  return root.children.some(visit)
}

/** CARD-OBJECT case-2: on the public site, a card whose one content is a `Form` that sends is the site's request, one object. */
const isSiteRequest = (context: Context, lone: Lone): boolean =>
  grammarName(context, lone.element.openingElement) === "Form" && isSiteFile(context, context.filename) && sends(context, lone.element)

/** What `card-is-object` says of an element, or null. The rules that stand silent inside a card it reports ask here. */
export const cardFindingOf = (context: Context, element: TSESTree.JSXElement): { readonly messageId: "collection" | "many"; readonly data: Record<string, string> } | null => {
  const opening = element.openingElement
  if (grammarName(context, opening) !== "SurfaceCard") return null
  const counted = stringProp(opening, "kind") === "tile" ? [] : element.children.flatMap((child) => countedIn(context, child))
  if (counted.length > 1) return { messageId: "many", data: { count: String(counted.length), names: counted.join(", ") } }
  if (hasSpread(opening) || !isBodyCard(opening)) return null
  if (stringProp(opening, "measure") === "formCompact") return null
  const found = loneContent(context, renderedChildren(element.children))
  if (found === null || isSiteRequest(context, found)) return null
  return { messageId: "collection", data: { content: found.content, fix: found.fix } }
}

/** A card is one object: a collection, a form or a placeholder is never its only content. */
export const cardIsObject: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "CARD-OBJECT: a body SurfaceCard is one object; a card whose only content is a table, a list, facts, disclosures, a form, a field, an empty notice, markdown or a chart is refused (the public site's request form that sends is one object)." },
    schema: [],
    messages: {
      collection: "SurfaceCard holds only {{content}}: a card is one object (a customer, an agent, a plan, a message). {{fix}}",
      many: "This `SurfaceCard` holds {{count}} contents ({{names}}). A card is one object. Put each further list, table, form or chart flat in its own `Section` (a ribbon is `Section kind=\"figures\"`); items of the same kind stay in one list.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXElement(element) {
        const finding = cardFindingOf(context, element)
        if (finding !== null) context.report({ node: element.openingElement, ...finding })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "card-is-object": cardIsObject,
})
