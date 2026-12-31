/**
 * The status of a read, and the state a unit may hold.
 *
 *   - `region-reads-through-slot`: the connected half folds a read into a `DataSlot` and the pure half draws it through `SlotView`. The other right way,
 *     status flags as props and a branch on them where the data is drawn, is not ours: every region then waits, fails and is empty in its own manner.
 *   - `branch-intrinsic-state`: a branch holds only the state of its interaction, and a leaf holds none.
 *
 * WHAT THEY LET THROUGH: `isLoading` as a prop, by which a part rests as itself; `SlotView` and a route's loading page, which own the status; a status
 * under another name.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { inSplitTier } from "../lib/drawing-scope.ts"
import { inFragment } from "../lib/fragment.ts"
import { hfsOf } from "../lib/hfs.ts"
import { defineRule, type AnyContext, type Listener, type Node, type Recommended, type Rules } from "../lib/rule.ts"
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

/** The data-status props only SlotView takes; a lower unit gets `isLoading` (the one flag a leaf, branch or composite knows) and nothing else. */
const STATUS_PROPS = new Set(["isError", "isForbidden", "isEmpty", "isValidating", "isFailed", "failure"])

/** The units that own the status recipe: the status view itself and a route's loading page. */
const isStatusOwner = (name: string): boolean => name === "SlotView" || /LoadingPage$/.test(name)

/** A data hook of `hooks/swr`: `useQueryOrdersSwr`, `useGetHandoffSwr`. */
const SWR_HOOK = /^use[A-Za-z0-9]*Swr$/

/** The builders that fold a read into a DataSlot (`hooks/slot/slot.shared.ts`). */
const SLOT_BUILDER = /^(?:slotOfSwr|slotOfReads|useSlotOfReads|mapSlot|loadingSlot|toSlot)$/

/** The flags a pure half does not branch on: `SlotView` does. */
const STATUS_FLAG = /^(?:isLoading|isError|isForbidden|isPending|isValidating|isEmpty)$/

/** The status flag a test reads, or null. */
const statusFlagOf = (node: Node): string | null => {
  if (node.type === "UnaryExpression") return statusFlagOf(node.argument)
  if (node.type === "ChainExpression") return statusFlagOf(node.expression)
  if (node.type === "Identifier") return STATUS_FLAG.test(node.name) ? node.name : null
  if (node.type === "MemberExpression") return node.property.type === "Identifier" && STATUS_FLAG.test(node.property.name) ? node.property.name : null
  return node.type === "LogicalExpression" || node.type === "BinaryExpression" ? statusFlagOf(node.left) ?? statusFlagOf(node.right) : null
}

/** The visitors that refuse a status prop on the props of a unit; none for a file that is no unit or owns the status. */
const statusProps = (context: AnyContext, report: (node: Node, key: string, unit: string) => void): Listener => {
  const unit = unitName(context)
  if (!inSlot(context, "fe.components", "fe.package.ui", "fe.feature") || kindOfFile(context) === null || isStatusOwner(unit)) return {}
  return {
    TSPropertySignature(node: TSESTree.TSPropertySignature) {
      const key = nameOfKey(node.key)
      if (key !== undefined && STATUS_PROPS.has(key)) report(node, key, unit)
    },
  }
}

/** A region that reads data hands its Base a DataSlot, and the Base renders it through SlotView. */
export const regionReadsThroughSlot = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A connected half folds a read into a DataSlot; a pure half renders it through SlotView; no unit takes or branches on a data status." },
    schema: [],
    messages: {
      slot:
        "`{{hook}}(...)` is read here but never folded into a DataSlot. Build the slot with `slotOfSwr` (or `mapSlot`) and hand it to the Base, which renders it through SlotView.",
      view:
        "This pure half takes a DataSlot but never renders `<SlotView>`. Render the slot through `components/composites/SlotView` in the region's place, with a same-shape placeholder.",
      status: "`{{key}}` is a data status handed to `{{unit}}`. The status of a read is a DataSlot drawn by SlotView in the region's place; the parts below it take `isLoading` and rest as themselves.",
      branch: "This branches on `{{key}}` by hand. SlotView draws the waiting, failed, forbidden and empty region, once for the app: hand it the slot.",
    },
  },
  create(context) {
    const props = statusProps(context, (node, key, unit) => context.report({ node, messageId: "status", data: { key, unit } }))
    if (!inSplitTier(context)) return props
    const role = roleOfFile(context)
    if (role === "entry") {
      const reads: TSESTree.CallExpression[] = []
      let folds = false
      return {
        ...props,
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
    if (role !== "drawing") return props
    const isBlock = kindOfFile(context) === "blocks"
    const checkBranch = (node: Node, test: Node): void => {
      const key = isBlock && !inFragment(context, node) ? statusFlagOf(test) : null
      if (key !== null) context.report({ node, messageId: "branch", data: { key } })
    }
    let slotType: TSESTree.TSTypeReference | undefined
    let rendersView = false
    return {
      ...props,
      ConditionalExpression(node) {
        checkBranch(node, node.test)
      },
      IfStatement(node) {
        checkBranch(node, node.test)
      },
      LogicalExpression(node) {
        if (node.operator === "&&" && node.parent.type === "JSXExpressionContainer") checkBranch(node, node.left)
      },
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
    docs: { description: "A branch keeps only interaction state (no data hook, no fetching effect); a leaf calls no hook." },
    schema: [],
    messages: {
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
  "region-reads-through-slot": regionReadsThroughSlot,
  "branch-intrinsic-state": branchIntrinsicState,
} satisfies Rules

/** Every FE canon rule is an error; existing debt is fixed before adoption. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
