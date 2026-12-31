/**
 * The rules that hold the shape and the slot of a front-end unit (contexts/code/fe.md): the three axes of a unit are named shape, slot and error, and the code uses those words.
 *
 * SHAPE. The pure half switches on `props.shape` (or a destructured `shape`) over its `XShape` union, and the switch is
 * exhaustive: a member nobody draws is a drawing the owner approved and the screen never shows.
 *
 * SLOT. A read is a `DataSlot<T>` built in the connected half and rendered through `SlotView` in the pure half; no unit
 * below the view takes a hand-written status prop, and a branch or leaf never reads data itself.
 *
 * Every rule reads one file. The shape union is read from the program's types when typed linting is on, else from the
 * union this file declares.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { inSplitTier } from "../lib/drawing-scope.ts"
import { hfsOf } from "../lib/hfs.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { fileOf, inSlot, kindOfFile, roleOfFile } from "../lib/scope.ts"

/** The folder name of the unit the linted file belongs to (`HandoffBlock` for `.../HandoffBlock/index.tsx`). */
const unitName = (context: AnyContext): string => hfsOf(context).relative(fileOf(context)).split("/").slice(-2)[0] ?? ""

/** The name of an identifier or a string-literal key; undefined for anything else. */
const nameOfKey = (key: Node): string | undefined =>
  key.type === "Identifier" ? key.name : key.type === "Literal" && typeof key.value === "string" ? key.value : undefined

/** The callee name of a call: `useX` for `useX()` and for `React.useX()`. */
const calleeNameOf = (call: TSESTree.CallExpression): string | undefined => {
  const callee = call.callee
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") return callee.property.name
  return undefined
}

// -- contexts/code/fe.md ------------------------------------------------------

/** The data-status props only SlotView takes; a lower unit gets `isLoading` (the one flag a leaf, branch or composite knows) and nothing else. */
const STATUS_PROPS = new Set(["isError", "isForbidden", "isEmpty", "isValidating", "isFailed", "failure"])

/** The units that own the status recipe: the status view itself and a route's loading page. */
const isStatusOwner = (name: string): boolean => name === "SlotView" || /LoadingPage$/.test(name)

/** A unit below the status view takes no data-status prop. */
export const noDataStatusProp = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A unit other than SlotView (and a route LoadingPage) takes no `isError`, `isForbidden`, `isEmpty`, `isValidating`, `isFailed` or `failure` prop; a leaf, branch or composite takes only `isLoading`." },
    schema: [],
    messages: {
      status:
        "`{{key}}` is a data status handed to `{{unit}}`. A read's status is a DataSlot rendered through SlotView in the region's place; the parts below it take `isLoading` and rest as themselves.",
      leaf:
        "`{{key}}` is a data status handed to the leaf `{{unit}}`. A leaf takes only `isLoading`: SlotView passes it while the region waits.",
    },
  },
  create(context) {
    const unit = inSlot(context, "fe.components", "fe.package.ui", "fe.feature") && kindOfFile(context) !== null ? unitName(context) : null
    if (unit === null || isStatusOwner(unit)) return {}
    const leaf = kindOfFile(context) === "leaves"
    return {
      TSPropertySignature(node) {
        const key = nameOfKey(node.key)
        if (key === undefined || !STATUS_PROPS.has(key)) return
        context.report({ node, messageId: leaf ? "leaf" : "status", data: { key, unit } })
      },
    }
  },
})

// -- contexts/code/fe.md -------------------------------------------------

/** A data hook of `hooks/swr`: `useQueryOrdersSwr`, `useGetHandoffSwr`. */
const SWR_HOOK = /^use[A-Za-z0-9]*Swr$/

/** The builders that fold a read into a DataSlot (`hooks/slot/slot.shared.ts`). */
const SLOT_BUILDER = /^(?:slotOfSwr|slotOfReads|useSlotOfReads|mapSlot|loadingSlot|toSlot)$/

/** A region that reads data hands its Base a DataSlot, and the Base renders it through SlotView. */
export const regionReadsThroughSlot = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A connected half that calls an `*Swr` hook folds the read into a DataSlot for its Base; a pure half that takes a DataSlot renders it through SlotView." },
    schema: [],
    messages: {
      slot:
        "`{{hook}}(...)` is read here but never folded into a DataSlot. Build the slot with `slotOfSwr` (or `mapSlot`) and hand it to the Base, which renders it through SlotView.",
      view:
        "This pure half takes a DataSlot but never renders `<SlotView>`. Render the slot through `components/composites/SlotView` in the region's place, with a same-shape placeholder.",
    },
  },
  create(context) {
    if (!inSplitTier(context)) return {}
    const role = roleOfFile(context)
    if (role === "entry") {
      const reads: TSESTree.CallExpression[] = []
      let folds = false
      return {
        CallExpression(node) {
          const name = calleeNameOf(node)
          if (name === undefined) return
          if (SWR_HOOK.test(name)) reads.push(node)
          else if (SLOT_BUILDER.test(name)) folds = true
        },
        "Program:exit"() {
          const [first] = reads
          if (folds || first === undefined) return
          context.report({ node: first, messageId: "slot", data: { hook: calleeNameOf(first) ?? "" } })
        },
      }
    }
    if (role !== "drawing") return {}
    let slotType: TSESTree.TSTypeReference | undefined
    let rendersView = false
    return {
      TSTypeReference(node) {
        if (slotType === undefined && node.typeName.type === "Identifier" && node.typeName.name === "DataSlot") slotType = node
      },
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "SlotView") rendersView = true
      },
      "Program:exit"() {
        if (slotType !== undefined && !rendersView) context.report({ node: slotType, messageId: "view" })
      },
    }
  },
})

/** The effect hooks whose body must not fetch in a branch. */
const EFFECT_HOOKS = new Set(["useEffect", "useLayoutEffect"])

/** True when a function body fetches: a `fetch(...)` call, an `await`, or a `.then(...)`. */
const fetchesIn = (root: Node, sourceCode: AnyContext["sourceCode"]): boolean => {
  let found = false
  const visit = (node: Node): void => {
    if (found) return
    if (node.type === "AwaitExpression") found = true
    if (node.type === "CallExpression") {
      const name = calleeNameOf(node)
      if (name === "fetch" || (name === "then" && node.callee.type === "MemberExpression")) found = true
    }
    for (const key of sourceCode.visitorKeys[node.type] ?? []) {
      const child: unknown = Reflect.get(node, key)
      for (const item of Array.isArray(child) ? child : [child]) {
        if (typeof item === "object" && item !== null && "type" in item && typeof item.type === "string") visit(item)
      }
    }
  }
  visit(root)
  return found
}

/** A branch keeps only interaction state; a leaf holds no hook. */
export const branchIntrinsicState = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A branch keeps only interaction state (no data hook, no `@/hooks` import, no fetching effect); a leaf calls no hook." },
    schema: [],
    messages: {
      hooks:
        "A branch imports `{{source}}`. A branch keeps only its own interaction state; product state and reads live in the connected block above it, which passes them down as atoms.",
      data:
        "A branch reads data through `{{name}}(...)`. Reads live in the connected block: fold them into a DataSlot there and pass the branch atoms.",
      fetch:
        "A branch effect fetches. A branch keeps only interaction state; the read belongs to the connected block, through a hook of `hooks/swr`.",
      leaf:
        "A leaf calls `{{name}}(...)`. A leaf is drawn from its props alone: move the state to the branch or block that owns the interaction.",
    },
  },
  create(context) {
    if (!inSlot(context, "fe.components", "fe.package.ui")) return {}
    const kind = kindOfFile(context)
    if (kind === "leaves") {
      return {
        CallExpression(node) {
          const name = calleeNameOf(node)
          if (name !== undefined && /^use[A-Z]/.test(name)) context.report({ node, messageId: "leaf", data: { name } })
        },
      }
    }
    if (kind !== "branches") return {}
    return {
      ImportDeclaration(node) {
        const source = node.source.value
        if (source === "@/hooks" || source.startsWith("@/hooks/")) context.report({ node, messageId: "hooks", data: { source } })
      },
      CallExpression(node) {
        const name = calleeNameOf(node)
        if (name === undefined) return
        if (SWR_HOOK.test(name)) {
          context.report({ node, messageId: "data", data: { name } })
          return
        }
        const [effect] = node.arguments
        if (EFFECT_HOOKS.has(name) && effect !== undefined && fetchesIn(effect, context.sourceCode)) context.report({ node, messageId: "fetch" })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-data-status-prop": noDataStatusProp,
  "region-reads-through-slot": regionReadsThroughSlot,
  "branch-intrinsic-state": branchIntrinsicState,
} satisfies Rules

/** Every FE canon rule is an error; existing debt is fixed before adoption. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
