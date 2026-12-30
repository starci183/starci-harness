import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../shared/scope.ts"
import { variableOf } from "../shared/bindings.ts"
import { attributeOf, FORM_CONTROLS, grammarName } from "../lib/grammar-jsx.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import type { Context, FunctionNode, Node } from "../lib/types.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"

/**
 * THE FOLD SHAPE (FOLD-SHAPE; `contexts/ui/structure/fold/`). Only the parts of
 * the law that the source states are judged:
 *
 *   - `summary`: an item of a Grammar `Accordion` with no `summary`, or a statically empty one (`null`, `undefined`,
 *     `false`, `""`). The one exception is a FAQ, which says so: `<Accordion kind="faq">`. Nothing else exempts an item.
 *   - `faq`: an item of a `kind="faq"` Accordion whose static `title` is not a question (no closing `?`), so the kind is
 *     no way around `summary`.
 *   - `level`: an `Accordion` inside an Accordion item's `content`; an `Accordion`, `Dialog` or `Drawer` inside `Dialog`
 *     content; a `Disclosure` inside a `Disclosure`. One `Disclosure` inside an item, a Dialog or a Drawer, one `Accordion`
 *     inside a `Drawer`, and an `AlertDialog` anywhere are no third level. A second `Disclosure` in the same item, Dialog or
 *     Drawer is reported too, when both are written as JSX in that content, always drawn.
 *   - `hidden`: an `Alert` of tone `negative` (danger) or `cautionary` (warning) inside an Accordion item's `content` or a
 *     `Disclosure` `body`; a `Dialog` or `Drawer` inside them starts its own surface and is not read. The one alert allowed
 *     there is the answer to an action of that content: its render is guarded by a condition AND the same folded content
 *     holds a form control or a `Form`.
 *   - `trigger`: an item `title` or a `Disclosure` `title` that only says "more", "details" or "other".
 *
 * WHAT IT READS. The JSX of the file, a same-file `const`, component or helper one step away, `.map`, conditions, spreads of
 * arrays, `useMemo`. What it cannot read (an import, a parameter, a prop, a hook result, a spread that may bring the value) is
 * never reported.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`).
 */

/** The words a trigger may not consist of, compared trimmed and lower-cased. */
const EMPTY_TRIGGERS: ReadonlySet<string> = new Set(["xem thêm", "chi tiết", "khác", "thêm", "more", "details", "other", "see more", "show more"])
/** The `Alert` tones that say something is wrong: `negative` draws danger, `cautionary` draws warning. */
const WRONG_TONES: ReadonlySet<string> = new Set(["negative", "cautionary"])
/** What makes folded content a form: an alert there may answer it. `CopyField` is read-only and is no form. */
const FORMS: ReadonlySet<string> = new Set([
  ...[...FORM_CONTROLS].filter((name) => name !== "CopyField"),
  "Form", "Fieldset", "SchemaForm", "Checkbox", "OtpInput", "FileDropzone", "ColorPicker", "DateRangePicker",
])
const NATIVE_FORMS: ReadonlySet<string> = new Set(["form", "input", "select", "textarea"])
/** Array methods that keep (some of) the receiver's entries. */
const KEEPS_ENTRIES: ReadonlySet<string> = new Set(["filter", "slice", "sort", "toSorted", "reverse", "toReversed", "concat"])

/** How many same-file names (a const, a component, a helper) a reader follows from where it starts. */
const STEPS = 1

/** An expression a function returns, and whether only some runs reach it. */
type Returned = { readonly node: TSESTree.Node; readonly guarded: boolean }

/** True when a spread on the element may bring the prop: anything but object literals, in every branch, without it. */
const spreadMayBring = (opening: TSESTree.JSXOpeningElement, name: string): boolean => {
  const may = (node: TSESTree.Node): boolean => {
    if (node.type === "ObjectExpression") return propertyOf(node, name) !== "absent"
    if (node.type === "ConditionalExpression") return may(node.consequent) || may(node.alternate)
    if (node.type === "LogicalExpression") return may(node.right)
    return true
  }
  return opening.attributes.some((entry) => entry.type === "JSXSpreadAttribute" && may(entry.argument))
}

/**
 * The Grammar `Disclosure` elements written as JSX in the content itself and always drawn: through elements and fragments
 * only, never through a condition, a `.map`, a const or a component, and not into another fold or surface.
 */
const writtenDisclosures = (context: Context, contents: readonly TSESTree.Node[]): TSESTree.JSXOpeningElement[] => {
  const found: TSESTree.JSXOpeningElement[] = []
  const go = (node: TSESTree.Node): void => {
    if (node.type === "JSXFragment") {
      for (const child of node.children) go(child)
      return
    }
    if (node.type !== "JSXElement") return
    const name = grammarName(context, node.openingElement)
    if (name === "Disclosure") found.push(node.openingElement)
    if (name === "Disclosure" || name === "Accordion" || name === "Dialog" || name === "Drawer" || name === "AlertDialog") return
    for (const child of node.children) go(child)
  }
  for (const content of contents) go(content)
  return found
}

const unwrapped = (node: TSESTree.Node): TSESTree.Node => {
  if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" || node.type === "TSNonNullExpression" || node.type === "ChainExpression") return unwrapped(node.expression)
  return node
}

const isFunction = (node: TSESTree.Node): node is FunctionNode =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression" || node.type === "FunctionDeclaration"

/** The same-file `const` value or function a name stands for, or null (an import, a parameter, a `let`, a destructured name). */
const localOf = (context: Context, name: TSESTree.Identifier | TSESTree.JSXIdentifier): TSESTree.Node | null => {
  const definition = variableOf(context, name)?.defs[0]
  if (definition === undefined) return null
  if (definition.type === "FunctionName") return definition.node as TSESTree.Node
  if (definition.type !== "Variable") return null
  const declarator = definition.node as TSESTree.VariableDeclarator
  if (declarator.id.type !== "Identifier" || declarator.init === null || declarator.init === undefined) return null
  if ((definition.parent as TSESTree.VariableDeclaration).kind !== "const") return null
  return unwrapped(declarator.init)
}

/** What a function returns. A return behind `if`, `switch` or `catch`, or after such a return, is guarded. */
const returnsOf = (fn: FunctionNode): Returned[] => {
  if (fn.body.type !== "BlockStatement") return [{ node: fn.body, guarded: false }]
  const found: Returned[] = []
  let left = false
  const visit = (statement: TSESTree.Statement, guarded: boolean): void => {
    switch (statement.type) {
      case "ReturnStatement":
        if (statement.argument) found.push({ node: statement.argument, guarded: guarded || left })
        if (guarded) left = true
        return
      case "BlockStatement":
        for (const entry of statement.body) visit(entry, guarded)
        return
      case "IfStatement":
        visit(statement.consequent, true)
        if (statement.alternate) visit(statement.alternate, true)
        return
      case "SwitchStatement":
        for (const branch of statement.cases) for (const entry of branch.consequent) visit(entry, true)
        return
      case "TryStatement":
        visit(statement.block, guarded)
        if (statement.handler) visit(statement.handler.body, true)
        return
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
      case "WhileStatement":
        visit(statement.body, true)
        return
      default:
    }
  }
  for (const statement of fn.body.body) visit(statement, false)
  return found
}

/** The function a call argument names: written in place, or a same-file function one step away. */
const callbackOf = (context: Context, node: TSESTree.Node | undefined, steps: number): { readonly fn: FunctionNode; readonly steps: number } | null => {
  if (node === undefined) return null
  if (isFunction(node)) return { fn: node, steps }
  if (node.type !== "Identifier" || steps === 0) return null
  const local = localOf(context, node)
  return local !== null && isFunction(local) ? { fn: local, steps: steps - 1 } : null
}

/** The expressions a call evaluates to, as far as the source shows: `.map`, list methods, `useMemo`, a same-file helper. */
const resultsOf = (context: Context, call: TSESTree.CallExpression, steps: number): (Returned & { readonly steps: number })[] => {
  const callee = call.callee
  const from = (found: { readonly fn: FunctionNode; readonly steps: number } | null) =>
    found === null ? [] : returnsOf(found.fn).map((entry) => ({ ...entry, steps: found.steps }))
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    const method = callee.property.name
    if (method === "map" || method === "flatMap") return from(callbackOf(context, call.arguments[0], steps))
    if (!KEEPS_ENTRIES.has(method)) return []
    const kept = [callee.object, ...(method === "concat" ? call.arguments : [])]
    return kept.map((node) => ({ node, guarded: false, steps }))
  }
  if (callee.type !== "Identifier") return []
  if (callee.name === "useMemo") return from(callbackOf(context, call.arguments[0], steps))
  return from(callbackOf(context, callee, steps))
}

/** Sees one rendered element; returning `"stop"` leaves its inside unread. */
type Visit = (name: string | null, opening: TSESTree.JSXOpeningElement, guarded: boolean) => "stop" | void

/** Every element an expression renders: attributes and children, objects, arrays, conditions and same-file names one step. */
const walk = (context: Context, root: TSESTree.Node, visit: Visit): void => {
  const seen = new Set<TSESTree.Node>()
  const go = (node: TSESTree.Node, guarded: boolean, steps: number): void => {
    switch (node.type) {
      case "JSXElement": {
        const opening = node.openingElement
        const name = grammarName(context, opening)
        if (visit(name, opening, guarded) === "stop") return
        const tag = opening.name
        if (name === null && tag.type === "JSXIdentifier" && /^[A-Z]/.test(tag.name) && steps > 0) {
          const local = localOf(context, tag)
          if (local !== null && isFunction(local) && !seen.has(local)) {
            seen.add(local)
            for (const entry of returnsOf(local)) go(entry.node, guarded || entry.guarded, steps - 1)
            seen.delete(local)
          }
        }
        for (const attribute of opening.attributes) {
          if (attribute.type !== "JSXAttribute" || attribute.value === null) continue
          if (attribute.name.type === "JSXIdentifier" && (/^on[A-Z]/.test(attribute.name.name) || attribute.name.name === "key")) continue
          go(attribute.value, guarded, steps)
        }
        for (const child of node.children) go(child, guarded, steps)
        return
      }
      case "JSXFragment":
        for (const child of node.children) go(child, guarded, steps)
        return
      case "JSXExpressionContainer":
        if (node.expression.type !== "JSXEmptyExpression") go(node.expression, guarded, steps)
        return
      case "ConditionalExpression":
        go(node.consequent, true, steps)
        go(node.alternate, true, steps)
        return
      case "LogicalExpression":
        go(node.left, guarded, steps)
        go(node.right, true, steps)
        return
      case "ArrayExpression":
        for (const element of node.elements) if (element !== null) go(element, guarded, steps)
        return
      case "ObjectExpression":
        for (const property of node.properties) {
          if (property.type === "SpreadElement") go(property.argument, guarded, steps)
          else if (!(property.key.type === "Identifier" && /^on[A-Z]/.test(property.key.name))) go(property.value, guarded, steps)
        }
        return
      case "SpreadElement":
        go(node.argument, guarded, steps)
        return
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSNonNullExpression":
      case "ChainExpression":
        go(node.expression, guarded, steps)
        return
      case "ArrowFunctionExpression":
      case "FunctionExpression":
        for (const entry of returnsOf(node)) go(entry.node, guarded || entry.guarded, steps)
        return
      case "CallExpression":
        for (const entry of resultsOf(context, node, steps)) go(entry.node, guarded || entry.guarded, entry.steps)
        return
      case "Identifier": {
        if (steps === 0) return
        const local = localOf(context, node)
        if (local === null || seen.has(local)) return
        seen.add(local)
        go(local, guarded, steps - 1)
        seen.delete(local)
        return
      }
      default:
    }
  }
  go(root, false, STEPS)
}

/** The object literals an `items` expression is made of; an entry the source does not show is left out. */
const itemsOf = (context: Context, root: TSESTree.Node): TSESTree.ObjectExpression[] => {
  const found: TSESTree.ObjectExpression[] = []
  const seen = new Set<TSESTree.Node>()
  const go = (node: TSESTree.Node, steps: number): void => {
    if (seen.has(node)) return
    seen.add(node)
    switch (node.type) {
      case "ObjectExpression":
        found.push(node)
        return
      case "ArrayExpression":
        for (const element of node.elements) if (element !== null) go(element, steps)
        return
      case "SpreadElement":
        go(node.argument, steps)
        return
      case "ConditionalExpression":
        go(node.consequent, steps)
        go(node.alternate, steps)
        return
      case "LogicalExpression":
        if (node.operator !== "&&") go(node.left, steps)
        go(node.right, steps)
        return
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSNonNullExpression":
      case "ChainExpression":
        go(node.expression, steps)
        return
      case "CallExpression":
        for (const entry of resultsOf(context, node, steps)) go(entry.node, entry.steps)
        return
      case "Identifier": {
        const local = steps === 0 ? null : localOf(context, node)
        if (local !== null) go(local, steps - 1)
        return
      }
      default:
    }
  }
  go(root, STEPS)
  return found
}

/** The expression an attribute carries, or null when the attribute is absent or bare. */
const valueOf = (opening: TSESTree.JSXOpeningElement, name: string): TSESTree.Node | null => {
  const value = attributeOf(opening, name)?.value
  if (value === undefined || value === null) return null
  if (value.type !== "JSXExpressionContainer") return value
  return value.expression.type === "JSXEmptyExpression" ? null : value.expression
}

/** One property of an object literal: its value, `"absent"`, or `"unknown"` when a spread or computed key may bring it. */
const propertyOf = (object: TSESTree.ObjectExpression, name: string): TSESTree.Node | "absent" | "unknown" => {
  let found: TSESTree.Node | "absent" | "unknown" = "absent"
  for (const property of object.properties) {
    if (property.type === "SpreadElement") {
      found = "unknown"
      continue
    }
    const key = property.key
    const written = key.type === "Literal" ? String(key.value) : !property.computed && key.type === "Identifier" ? key.name : null
    if (written === null) found = "unknown"
    else if (written === name) found = property.value
  }
  return found
}

/** The string the source spells: a literal, a template with no substitution, or a same-file const of one. */
const staticString = (context: Context, node: TSESTree.Node, steps: number = STEPS): string | null => {
  const inner = unwrapped(node)
  if (inner.type === "Literal") return typeof inner.value === "string" ? inner.value : null
  if (inner.type === "TemplateLiteral") return inner.expressions.length === 0 ? (inner.quasis[0]?.value.cooked ?? null) : null
  if (inner.type !== "Identifier" || steps === 0) return null
  const local = localOf(context, inner)
  return local === null ? null : staticString(context, local, steps - 1)
}

/** True when every run of the expression draws nothing: `null`, `undefined`, `false`, `""`. */
const isEmpty = (context: Context, node: TSESTree.Node, steps: number = STEPS): boolean => {
  const inner = unwrapped(node)
  if (inner.type === "Literal") return inner.value === null || inner.value === false || inner.value === ""
  if (inner.type === "UnaryExpression") return inner.operator === "void"
  if (inner.type === "TemplateLiteral") return inner.expressions.length === 0 && inner.quasis[0]?.value.cooked === ""
  if (inner.type === "ConditionalExpression") return isEmpty(context, inner.consequent, steps) && isEmpty(context, inner.alternate, steps)
  if (inner.type !== "Identifier") return false
  if (inner.name === "undefined") return true
  const local = steps === 0 ? null : localOf(context, inner)
  return local !== null && isEmpty(context, local, steps - 1)
}

/** True when the tone the source spells, in every branch, says something is wrong. */
const isWrongTone = (context: Context, node: TSESTree.Node): boolean => {
  if (node.type === "ConditionalExpression") return isWrongTone(context, node.consequent) && isWrongTone(context, node.alternate)
  const tone = staticString(context, node)
  return tone !== null && WRONG_TONES.has(tone)
}

/** True when the content holds a form control or a `Form` of its own surface. */
const holdsForm = (context: Context, content: TSESTree.Node): boolean => {
  let found = false
  walk(context, content, (name, opening) => {
    if (name === "Dialog" || name === "Drawer" || name === "AlertDialog") return "stop"
    if (name !== null && FORMS.has(name)) found = true
    if (opening.name.type === "JSXIdentifier" && NATIVE_FORMS.has(opening.name.name)) found = true
    return undefined
  })
  return found
}

/** The fold states its answer, goes two levels at most, never hides what is wrong, and its trigger names the thing. */
export const foldShape: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FOLD-SHAPE (contexts/ui/structure/fold/): an Accordion item states its summary, folding stops at two levels, a danger or warning Alert is never folded and a trigger names the thing." },
    schema: [],
    messages: {
      summary:
        "This `Accordion` item has no `summary`: a closed row must already say its answer (\"5 mốc, mới nhất 10:12\"). State the count, the value or the state in `summary`. A FAQ needs none and says so on the accordion: `<Accordion kind=\"faq\">`, every title a question.",
      faq:
        "This `Accordion kind=\"faq\"` item is titled \"{{words}}\", which is no question. Every title of a FAQ ends in \"?\"; otherwise drop `kind=\"faq\"` and give each item a `summary`.",
      level:
        "This `{{inner}}` is one level too many: {{where}}. Folding goes two levels at most (the page, then one accordion, dialog or drawer, then a single `Disclosure`). Draw it open, or give it a page of its own.",
      hidden:
        "This `Alert` of tone `{{tone}}` is folded inside {{outer}}: what is wrong is never folded. Stand it open at the top with its one action, and state its count or state in the `summary`.",
      trigger:
        "The trigger \"{{words}}\" names nothing: the reader cannot tell what is behind it. Name the thing and its answer (\"Lịch sử thay đổi\", with a `summary`).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const reported = new Set<string>()
    const report = (node: TSESTree.Node, messageId: "summary" | "faq" | "level" | "hidden" | "trigger", data: Record<string, string> = {}): void => {
      const key = `${messageId}:${node.range[0]}:${node.range[1]}`
      if (reported.has(key)) return
      reported.add(key)
      context.report({ node: node as Node, messageId, data })
    }

    /** Refuses each named component inside the content; its inside is judged by its own visit. */
    const levels = (content: TSESTree.Node, refused: ReadonlySet<string>, outer: string): void => {
      walk(context, content, (name, opening) => {
        if (name === null || !refused.has(name)) return undefined
        report(opening, "level", { inner: name, where: `it stands inside ${outer}` })
        return "stop"
      })
    }

    /** Refuses every `Disclosure` after the first of one content. */
    const single = (contents: readonly TSESTree.Node[], outer: string): void => {
      for (const extra of writtenDisclosures(context, contents).slice(1)) report(extra, "level", { inner: "Disclosure", where: `${outer} already holds one \`Disclosure\`` })
    }

    /** Refuses a danger or warning Alert in folded content, unless it answers a form of that content. */
    const hidden = (content: TSESTree.Node, outer: string): void => {
      let form: boolean | null = null
      walk(context, content, (name, opening, guarded) => {
        // a Dialog or Drawer is its own surface; a nested fold judges its own content
        if (name === "Dialog" || name === "Drawer" || name === "AlertDialog" || name === "Accordion" || name === "Disclosure") return "stop"
        if (name !== "Alert") return undefined
        const tone = valueOf(opening, "tone")
        if (tone === null || !isWrongTone(context, tone)) return undefined
        if (guarded && (form ??= holdsForm(context, content))) return undefined
        report(opening, "hidden", { tone: staticString(context, tone) ?? "negative or cautionary", outer })
        return undefined
      })
    }

    const trigger = (node: TSESTree.Node, value: TSESTree.Node): void => {
      const words = staticString(context, value)?.trim()
      if (words !== undefined && EMPTY_TRIGGERS.has(words.normalize("NFC").toLowerCase())) report(node, "trigger", { words })
    }

    const accordion = (opening: TSESTree.JSXOpeningElement): void => {
      const items = valueOf(opening, "items")
      if (items === null) return
      const kind = valueOf(opening, "kind")
      const spelled = kind === null ? null : staticString(context, kind)
      const isFaq = spelled === "faq"
      // a kind the source does not spell may be "faq": neither side of the law is read then
      const isUnread = kind === null ? spreadMayBring(opening, "kind") : spelled === null
      for (const item of itemsOf(context, items)) {
        const title = propertyOf(item, "title")
        const summary = propertyOf(item, "summary")
        const content = propertyOf(item, "content")
        if (typeof title !== "string") trigger(title, title)
        const words = typeof title === "string" ? null : staticString(context, title)?.trim()
        if (isFaq) {
          if (typeof title !== "string" && typeof words === "string" && !words.endsWith("?")) report(title, "faq", { words })
        } else if (!isUnread && summary !== "unknown" && (summary === "absent" || isEmpty(context, summary))) report(item, "summary")
        if (typeof content === "string") continue
        levels(content, new Set(["Accordion"]), "an `Accordion` item")
        hidden(content, "an `Accordion` item")
        single([content], "this `Accordion` item")
      }
    }

    const disclosure = (opening: TSESTree.JSXOpeningElement): void => {
      const title = valueOf(opening, "title")
      if (title !== null) trigger(opening, title)
      const body = valueOf(opening, "body")
      if (body === null) return
      levels(body, new Set(["Disclosure"]), "a `Disclosure`")
      hidden(body, "a `Disclosure`")
    }

    const dialog = (opening: TSESTree.JSXOpeningElement): void => {
      const element = opening.parent as TSESTree.JSXElement
      const attributes = ["children", "description", "footer"].map((name) => valueOf(opening, name)).filter((value) => value !== null)
      for (const content of [...element.children, ...attributes]) levels(content, new Set(["Accordion", "Dialog", "Drawer"]), "a `Dialog`")
      single(element.children, "this `Dialog`")
    }

    return {
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        const name = grammarName(context, opening)
        if (name === "Accordion") accordion(opening)
        else if (name === "Disclosure") disclosure(opening)
        else if (name === "Dialog") dialog(opening)
        else if (name === "Drawer") single((opening.parent as TSESTree.JSXElement).children, "this `Drawer`")
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "fold-shape": foldShape,
})

defineFamilyRules(rules, "contexts/ui/structure/fold/closed-row.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
