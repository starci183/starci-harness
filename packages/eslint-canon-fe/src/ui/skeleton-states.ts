/**
 * The rules that keep a loading state honest (`fe-swr-default-array`). A skeleton is drawn from what the page knows about its own reads, so the
 * defects are all one kind: the page believes it has data when it has only a default, or believes it is loading from the wrong
 * read.
 *
 *   no-swr-default-array       a hook folds a read to `[]` and never says whether that read is still loading;
 *   no-foreign-slot-status     a slot takes its loading or error from another slot's read;
 *   no-validating-as-loading   a background refresh (`isValidating`) drives a loading flag or a status;
 *   no-placeholder-object      a `*Placeholder` object is the ready tree with its data stripped to `[]`;
 *   no-hand-skeleton           an app draws a skeleton by hand (the Grammar derives it from `isLoading`);
 *   no-placeholder-as-data     a `Text` or `Heading` in a loading region prints a value and takes no `isLoading` of its own.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { importOf, patternPath, someValue, unwrap, variableOf } from "../lib/bindings.ts"
import { projectedReads, returnsLoading, slotProtectsFold } from "../lib/slot-read-origin.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

const pathOf = (context: AnyContext): string => context.filename.replaceAll("\\", "/")

/** A hook that reads data for a view: under `hooks/`, and not the SWR layer that makes the reads (`hooks/swr`). */
const isViewHook = (context: AnyContext): boolean => {
  const path = pathOf(context)
  return /\/hooks\//.test(path) && !/\/hooks\/swr\//.test(path) && !/\.(?:spec|test)\.[cm]?tsx?$/.test(path)
}

const isApp = (context: AnyContext): boolean => /\/(?:components|features|hooks)\//.test(pathOf(context)) && !/\.(?:spec|test|stories)\.[cm]?tsx?$/.test(pathOf(context))

/** The identifier at the root of `a.b?.c()` style access, or null. */
const rootOf = (input: Node | null | undefined): TSESTree.Identifier | null => {
  let node = unwrap(input)
  while (node) {
    if (node.type === "Identifier") return node
    if (node.type === "MemberExpression") node = unwrap(node.object)
    else if (node.type === "CallExpression") node = unwrap(node.callee)
    else return null
  }
  return null
}

/**
 * The outermost function around a node: the hook itself. A fold inside a `useMemo` callback or a `slotOfReads` projector is judged by what the
 * hook returns of the read's status and by the slot it builds, not by the callback alone, which holds neither.
 */
const hookFunction = (node: Node): Node | null => {
  let found: Node | null = null
  for (let current: Node | undefined = node.parent; current; current = current.parent) {
    if (current.type === "ArrowFunctionExpression" || current.type === "FunctionDeclaration" || current.type === "FunctionExpression") found = current
  }
  return found
}

const nameOfKey = (key: Node): string | null => (key.type === "Identifier" ? key.name : key.type === "Literal" && typeof key.value === "string" ? key.value : null)

// -- no-swr-default-array -----------------------------------------------------------------------------------

/** Whether an identifier is bound to the result of a hook call (`const read = useX()`, `const { data } = useX()`): a read, not a plain value. */
const isHookResult = (context: AnyContext, node: Node, identifier: TSESTree.Identifier): boolean => {
  for (let scope: ReturnType<AnyContext["sourceCode"]["getScope"]> | null = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name)
    if (!variable) continue
    return variable.defs.some((definition) => {
      const declarator = definition.node
      if (declarator.type !== "VariableDeclarator" || !declarator.init) return false
      const init = unwrap(declarator.init)
      const callee = init?.type === "CallExpression" ? unwrap(init.callee) : null
      const imported = callee?.type === "Identifier" ? importOf(context, callee) : callee?.type === "MemberExpression" && callee.object.type === "Identifier" ? importOf(context, callee.object) : null
      if (imported?.source === "react" && imported.imported !== "useMemo") return false
      const name = imported?.source === "react" ? imported.imported : callee?.type === "Identifier" ? callee.name : callee?.type === "MemberExpression" && callee.property.type === "Identifier" ? callee.property.name : null
      return name !== null && /^use[A-Z]/.test(name)
    })
  }
  return false
}

const noSwrDefaultArray = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a hook that folds a read to [] says whether that read is still loading." },
    schema: [],
    messages: {
      fold: "FE_SWR_DEFAULT_ARRAY: `{{read}}` is folded to `[]` and this hook never returns `{{read}}.isLoading`, so the view cannot tell \"still loading\" from \"none\" and draws its empty state while the read is in flight (and a failed read as empty). Return the read's isLoading and error with the list, or return the read itself.",
    },
  },
  create(context) {
    if (!isViewHook(context)) return {}
    const source = context.sourceCode
    return {
      LogicalExpression(node) {
        if (node.operator !== "??" || node.right.type !== "ArrayExpression" || node.right.elements.length > 0) return
        const root = rootOf(node.left)
        if (!root || !isHookResult(context, node, root)) return
        const fn = hookFunction(node)
        if (!fn) return
        const projections = projectedReads(context, root)
        if (projections?.length === 0) return
        if (returnsLoading(context, fn, node, projections ?? [root]) || slotProtectsFold(context, node, fn)) return
        context.report({ node, messageId: "fold", data: { read: source.getText(node.left).slice(0, 40) } })
      },
    }
  },
})

// -- no-foreign-slot-status ---------------------------------------------------------------------------------

const SLOT_NAME = /slot$/i

const noForeignSlotStatus = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a slot takes its loading and error from its own reads, never from another slot's." },
    schema: [],
    messages: {
      foreign: "FE_FOREIGN_SLOT_STATUS: this slot copies `{{from}}` from another slot, so a region shows another read's loading or error (a list skeleton on a thread read, an error notice in the wrong pane). Build the slot from every read it draws with the one `slotOfReads(...)` helper of hooks/slot.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    const source = context.sourceCode
    return {
      Property(node) {
        const key = nameOfKey(node.key)
        if (key !== "isLoading" && key !== "isError" && key !== "error") return
        const value = unwrap(node.value as Node)
        if (!value || value.type !== "MemberExpression") return
        const property = value.property.type === "Identifier" ? value.property.name : null
        const ownerNode = unwrap(value.object)
        const owner = ownerNode?.type === "Identifier" ? ownerNode.name : ownerNode?.type === "MemberExpression" && ownerNode.property.type === "Identifier" ? ownerNode.property.name : null
        if (!property || !owner || !SLOT_NAME.test(owner) || (property !== "isLoading" && property !== "isError" && property !== "error")) return
        if (node.parent.type === "ObjectPattern") return
        context.report({ node, messageId: "foreign", data: { from: source.getText(value).slice(0, 40) } })
      },
    }
  },
})

// -- no-validating-as-loading -------------------------------------------------------------------------------

const LOADING_NAME = /^(?:isLoading|loading|isPending|status)$/

const mentionsValidating = (context: AnyContext, input: Node): boolean => someValue(context, input, node => {
    if (node.type === "MemberExpression") return (!node.computed || node.property.type === "Literal") && nameOfKey(node.property) === "isValidating"
    if (node.type !== "Identifier") return false
    const definition = variableOf(context, node)?.defs.find(def => def.type === "Variable")?.node
    if (definition?.type === "VariableDeclarator" && definition.id.type === "ObjectPattern") return patternPath(definition.id, node.name)?.at(-1) === "isValidating"
    return node.name === "isValidating"
})

const noValidatingAsLoading = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a background refresh never drives a loading flag or a status." },
    schema: [],
    messages: {
      validating: "FE_VALIDATING_AS_LOADING: `isValidating` is a background refresh, and it drives `{{name}}`, so the screen returns to its skeleton while the content it already has is being revalidated. A skeleton is `isLoading` (no data yet) alone; a refresh keeps the content.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      Property(node) {
        const key = nameOfKey(node.key)
        if (key === null || !LOADING_NAME.test(key) || node.parent.type === "ObjectPattern") return
        if (mentionsValidating(context, node.value)) context.report({ node, messageId: "validating", data: { name: key } })
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !LOADING_NAME.test(node.id.name) || !node.init) return
        if (mentionsValidating(context, node.init)) context.report({ node, messageId: "validating", data: { name: node.id.name } })
      },
    }
  },
})

// -- no-placeholder-object ----------------------------------------------------------------------------------

const PLACEHOLDER = /Placeholder$/

const hasEmptyArray = (node: TSESTree.ObjectExpression): boolean =>
  node.properties.some((property) => property.type === "Property" && ((property.value.type === "ArrayExpression" && property.value.elements.length === 0)))

const noPlaceholderObject = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a loading placeholder is not the ready data with its lists emptied." },
    schema: [],
    messages: {
      placeholder: "FE_PLACEHOLDER_OBJECT: `{{name}}` is the ready tree with its data stripped to `[]`: a second description of the real shape that drifts from it (a missing chip, a different row count). Let the component rest as itself with a loading flag.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      Property(node) {
        const key = nameOfKey(node.key)
        if (key === null || !PLACEHOLDER.test(key) || node.parent.type === "ObjectPattern") return
        const value = unwrap(node.value as Node)
        if (value?.type === "ObjectExpression" && hasEmptyArray(value)) context.report({ node, messageId: "placeholder", data: { name: key } })
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !PLACEHOLDER.test(node.id.name)) return
        const init = unwrap(node.init)
        if (init?.type === "ObjectExpression" && hasEmptyArray(init)) context.report({ node, messageId: "placeholder", data: { name: node.id.name } })
      },
    }
  },
})

// -- no-hand-skeleton ---------------------------------------------------------------------------------------

const HAND_SKELETONS = new Set(["Skeleton", "ChatBubbleSkeletons", "MessageBubbleSkeletons"])

/** Published with the Grammar `isLoading` flag: the Grammar components draw their own loading structure. */
export const noHandSkeleton = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: an app draws no skeleton by hand; the Grammar derives it from the ready structure." },
    schema: [],
    messages: {
      hand: "FE_HAND_SKELETON: `<{{name}}>` is a skeleton drawn by hand, so its shape is a guess the ready screen will not keep. Pass the loading flag to the Grammar component and let it derive the skeleton from the structure it draws.",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      JSXOpeningElement(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : null
        if (name !== null && HAND_SKELETONS.has(name)) context.report({ node, messageId: "hand", data: { name } })
      },
    }
  },
})

// -- no-placeholder-as-data ----------------------------------------------------------------------------------

/** The Grammar regions that tell what is inside them that the first load is still running. */
const LOADING_REGIONS = new Set(["Section", "PaneSection", "SurfaceCard", "Form"])
/** The two that keep their words while the region loads: copy is real, so a value says so itself. */
const KEEPS_WORDS = new Set(["Text", "Heading"])
/** An object of words: what is read from it is copy, known before any read. */
const COPY_NAME = /^(?:copy|text|texts|labels?|strings|messages|words)$|(?:Copy|Labels?|Strings|Messages)$/
const LOADING_TEST = /loading/i

const isGrammarElement = (context: AnyContext, opening: TSESTree.JSXOpeningElement, names: ReadonlySet<string>): boolean => {
  if (opening.name.type !== "JSXIdentifier") return false
  const imported = importOf(context, opening.name as unknown as TSESTree.Identifier)
  return imported !== null && /^@starci\/grammar(?:\/|$)/.test(imported.source) && names.has(imported.imported ?? opening.name.name)
}

/** Whether the element states `isLoading` itself, or a spread may bring it. */
const statesLoading = (opening: TSESTree.JSXOpeningElement): boolean =>
  opening.attributes.some((entry) => entry.type === "JSXSpreadAttribute" || (entry.name.type === "JSXIdentifier" && entry.name.name === "isLoading"))

/** The first field an expression prints that is a value of a read: `lead.name`, never `copy.title`, a prop or a `CONSTANT.key`. */
const printedValue = (input: Node | null | undefined): TSESTree.MemberExpression | null => {
  const node = unwrap(input)
  if (!node) return null
  switch (node.type) {
    case "MemberExpression": {
      if (node.computed) return null
      const root = rootOf(node)
      if (root === null || /^[A-Z]/.test(root.name) || COPY_NAME.test(root.name)) return null
      for (let part: Node | null = unwrap(node.object); part?.type === "MemberExpression"; part = unwrap(part.object)) {
        if (part.property.type === "Identifier" && COPY_NAME.test(part.property.name)) return null
      }
      return root.name === "props" && unwrap(node.object)?.type === "Identifier" ? null : node
    }
    case "TemplateLiteral":
      return node.expressions.map(printedValue).find((found) => found !== null) ?? null
    case "ConditionalExpression":
      return printedValue(node.consequent) ?? printedValue(node.alternate)
    case "LogicalExpression":
      return printedValue(node.right) ?? (node.operator === "&&" ? null : printedValue(node.left))
    default:
      return null
  }
}

/**
 * The region draws its own rows and slots as geometry, but a `Text` child keeps its words, because most of them are copy. A
 * value printed there is the placeholder read as real data. Only what the file states is judged: a Grammar region with
 * `isLoading`, and a Grammar `Text` or `Heading` among its CHILDREN (a prop such as `items` or `empty` is drawn by the region).
 */
export const noPlaceholderAsData = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`fe-swr-default-array`: a value printed by a Text or Heading in a loading region takes the region's isLoading." },
    schema: [],
    messages: {
      value: "FE_PLACEHOLDER_AS_DATA: `{{value}}` is a value, and this `<{{name}}>` keeps its words while the region loads, so the reader takes the placeholder for real data. Pass the same flag, `<{{name}} isLoading={isLoading}>`, or give the value to a component that hides it (`DescriptionList`, a list row, a figure).",
    },
  },
  create(context) {
    if (!isApp(context)) return {}
    return {
      JSXElement(node) {
        const opening = node.openingElement
        if (!isGrammarElement(context, opening, KEEPS_WORDS) || statesLoading(opening)) return
        let value: TSESTree.MemberExpression | null = null
        for (const child of node.children) if (child.type === "JSXExpressionContainer") value ??= printedValue(child.expression)
        if (value === null) return
        for (let current: Node | undefined = node.parent; current; current = current.parent) {
          // a prop of a component: that component draws it
          if (current.type === "JSXAttribute") return
          // drawn only when a loading flag says so
          if ((current.type === "ConditionalExpression" || current.type === "LogicalExpression") && LOADING_TEST.test(context.sourceCode.getText(current.type === "LogicalExpression" ? current.left : current.test))) return
          if (current.type !== "JSXElement" || !isGrammarElement(context, current.openingElement, LOADING_REGIONS)) continue
          const flag = current.openingElement.attributes.find((entry) => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === "isLoading")
          if (flag?.type !== "JSXAttribute") continue
          if (flag.value?.type === "JSXExpressionContainer" && flag.value.expression.type === "Literal" && flag.value.expression.value === false) return
          context.report({ node, messageId: "value", data: { name: opening.name.type === "JSXIdentifier" ? opening.name.name : "Text", value: context.sourceCode.getText(value) } })
          return
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "no-swr-default-array": noSwrDefaultArray,
  "no-foreign-slot-status": noForeignSlotStatus,
  "no-validating-as-loading": noValidatingAsLoading,
  "no-placeholder-object": noPlaceholderObject,
  "no-hand-skeleton": noHandSkeleton,
  "no-placeholder-as-data": noPlaceholderAsData,
} satisfies Rules)

/**
 * The level this law asks for: every rule at error. `no-hand-skeleton` joined when the Grammar took the loading shape (`isLoading` on
 * Section, the cards, ListBox, Timeline, DataTable, MessageBubble and PaneSection, with the `error` slot).
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
