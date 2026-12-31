/**
 * The rules that hold the drawing law (the `drawing` slot role: a surface's pure `component.tsx`).
 *
 * TWO AXES, AND ONLY ONE IS DRAWN. A surface's `shape` is its SHAPE: a layout the owner approves as
 * one drawing. A slot's data status (loading, forbidden, error, empty) is not a shape; it is a
 * status recipe applied per resource, and it is never a drawn shape. Mixing the two is what made
 * every block ship four hand-drawn variants that disagreed with each other.
 *
 * THE PURE HALF TAKES ATOMS. `component.tsx` receives `{ shape?, props, on? }`: `props` is data
 * (strings, numbers, booleans, arrays, plain objects), `on` is actions whose arguments are data,
 * and feature composition may also take named `render` callbacks inside `props` to render supplied
 * blocks. A layout takes the router's `children`; the proven one-level connected root of a route Page and its Base take that owner's children into the Page body.
 *
 * Every rule reads one file. Types imported from elsewhere are trusted as data; only names this
 * file declares are followed, which is exact for the tree the convention produces and silent,
 * never wrong, beyond it.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Rules, type Recommended } from "../lib/rule.ts"
import { inSlot, tierOfFile } from "../lib/scope.ts"
import { pureHalf } from "../lib/drawing-scope.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** The printed name of a type reference, qualified names included. */
/** The declared type of a member of an object type, or undefined. */
const memberType = (member: TSESTree.TypeElement): TSESTree.TypeNode | undefined =>
  "typeAnnotation" in member ? member.typeAnnotation?.typeAnnotation : undefined

/** The key a property signature declares. */
const keyOf = (member: TSESTree.TypeElement): unknown => {
  const key = "key" in member ? member.key : undefined
  return key?.type === "Identifier" ? key.name : key !== undefined && "value" in key ? key.value : undefined
}

// -- contexts/code/fe.md -----------------------------------------------------

// -- contexts/code/fe.md -----------------------------------------------------------

/** Words that name a data status or an open/closed lifecycle, never a drawn shape. */
const DATA_STATUS = new Set([
  "pending", "loading", "failed", "error", "errored", "empty", "forbidden", "unavailable",
  "skeleton", "closed", "idle", "refreshing", "retrying",
])

/** The name of a pure half's shape union: `XShape`. */
const SHAPE_NAME = /^[A-Z][A-Za-z0-9]*Shape$/

/** A boolean member that names a status or an open/closed lifecycle: `isOpen`, `isLoading`, `isRenewing`. */
const STATUS_FLAG = /^is[A-Z]/

/** A surface's `XShape` names drawn shapes only: no data status, no open/closed, no status flag. */
export const noDataStatusShape = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`XShape` of a pure half (a union, an interface or an inline `shape` object) names drawn shapes, never a data status, open/closed or a status flag." },
    schema: [],
    messages: {
      status:
        "`{{name}}` lists \"{{value}}\" as a shape. Loading, forbidden, error and empty describe resource status: pass them as data to the owned status renderer. Open/closed is a boolean atom. A shape is a layout the owner approves as one drawing.",
      flag:
        "`{{name}}` carries the flag `{{key}}`. A shape names a drawing, never a status or open/closed flag: a read's status goes through its DataSlot and SlotView, a pending mutation is a prop of its control, and open/closed is a boolean atom in `props`.",
    },
  },
  create(context) {
    if (!pureHalf(context)) return {}
    const checkMembers = (name: string, members: readonly TSESTree.TypeElement[]): void => {
      for (const member of members) {
        const key = keyOf(member)
        const type = memberType(member)
        if ((typeof key === "string" && STATUS_FLAG.test(key)) || type?.type === "TSBooleanKeyword") {
          context.report({ node: member, messageId: "flag", data: { name, key: String(key) } })
        } else if (type !== undefined) {
          check(name, type)
        }
      }
    }
    const check = (name: string, node: TSESTree.TypeNode): void => {
      if (node.type === "TSTypeLiteral") {
        checkMembers(name, node.members)
        return
      }
      const members = node.type === "TSUnionType" ? node.types : [node]
      for (const member of members) {
        if (member.type === "TSTypeLiteral") {
          checkMembers(name, member.members)
          continue
        }
        const value = member.type === "TSLiteralType" && "value" in member.literal ? member.literal.value : undefined
        if (typeof value === "string" && DATA_STATUS.has(value)) {
          context.report({ node: member, messageId: "status", data: { name, value } })
        }
      }
    }
    return {
      TSTypeAliasDeclaration(node) {
        if (SHAPE_NAME.test(node.id.name)) check(node.id.name, node.typeAnnotation)
      },
      TSInterfaceDeclaration(node) {
        if (SHAPE_NAME.test(node.id.name)) checkMembers(node.id.name, node.body.body)
      },
      TSPropertySignature(node) {
        const type = node.typeAnnotation?.typeAnnotation
        if (keyOf(node) !== "shape" || type === undefined || type.type === "TSTypeReference") return
        check("shape", type)
      },
    }
  },
})

// -- contexts/code/fe.md --------------------------------------------------------

/** The words of a READ status: what a `DataSlot` flag already names (`isLoading`, `isError`, `isForbidden`, `isEmpty`). */
const READ_STATUS = new Set(["loading", "failed", "error", "errored", "empty", "forbidden"])

/** The view-type properties that carry a status: `state`, `status`, `shape`. */
const VIEW_STATUS_KEY = new Set(["state", "status", "shape"])

/** The string literals of a union (or one literal), or undefined when a member is not a string literal. */
const stringMembers = (type: TSESTree.TypeNode): readonly string[] | undefined => {
  const members = type.type === "TSUnionType" ? type.types : [type]
  const values: string[] = []
  for (const member of members) {
    const value = member.type === "TSLiteralType" && "value" in member.literal ? member.literal.value : undefined
    if (typeof value !== "string") return undefined
    values.push(value)
  }
  return values
}

/**
 * A view type's `state` / `status` / `shape` property is never a read status written as a string union.
 *
 * TRIGGER: the union lists `loading`, or at least two distinct read-status words. `loading` is the first-load status of a read
 * and no domain status of the back end is named so (an order is `pending`, `paid`, `failed`, a user `active`, `retired`), so a
 * union that holds it is a read status; the other words are ambiguous alone (`failed` is a payment outcome, `empty` a cart)
 * and are refused only as a pair. The alias a property references in the same file is followed.
 */
export const noViewDataStatus = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A view type in `modules/types` or a hook never carries a read status (`loading`, `failed`, `error`, `empty`, `forbidden`) as a string union on `state`, `status` or `shape`." },
    schema: [],
    messages: {
      status:
        "`{{key}}` lists the read status \"{{values}}\" as a string union. A region's data status is a `DataSlot<T>` (`isLoading`, `isError`, `isForbidden`, `isEmpty` or `items`, built by `slotOfSwr` / `mapSlot` / `slotOfReads`) drawn through `SlotView`, never a string union a block branches on (contexts/code/fe.md).",
    },
  },
  create(context) {
    if (!inSlot(context, "fe.modules.types") && tierOfFile(context) !== "hooks") return {}
    const aliases = new Map<string, TSESTree.TypeNode>()
    const resolve = (type: TSESTree.TypeNode): TSESTree.TypeNode => {
      let current = type
      for (let depth = 0; depth < 4 && current.type === "TSTypeReference"; depth += 1) {
        const target = current.typeName.type === "Identifier" ? aliases.get(current.typeName.name) : undefined
        if (target === undefined) break
        current = target
      }
      return current
    }
    return {
      Program(node) {
        for (const statement of node.body) {
          const declaration = statement.type === "ExportNamedDeclaration" && statement.declaration ? statement.declaration : statement
          if (declaration.type === "TSTypeAliasDeclaration") aliases.set(declaration.id.name, declaration.typeAnnotation)
        }
      },
      TSPropertySignature(node) {
        const key = keyOf(node)
        const type = node.typeAnnotation?.typeAnnotation
        if (typeof key !== "string" || !VIEW_STATUS_KEY.has(key) || type === undefined) return
        const values = stringMembers(resolve(type))
        if (values === undefined) return
        const found = [...new Set(values.filter((value) => READ_STATUS.has(value)))]
        if (found.includes("loading") || found.length >= 2) {
          context.report({ node, messageId: "status", data: { key, values: found.join('", "') } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = exemptFragmentRules({
  "no-data-status-shape": noDataStatusShape,
  "no-view-data-status": noViewDataStatus,
})

/** Every FE canon rule is an error; existing debt is fixed before adoption. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
