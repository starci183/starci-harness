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

/** Words that name a data status or an open/closed lifecycle, never a drawn shape. */
const DATA_STATUS = new Set([
  "pending", "loading", "failed", "error", "errored", "empty", "forbidden", "unavailable",
  "skeleton", "closed", "idle", "refreshing", "retrying",
])

/** The name of a pure half's shape union: `XShape`. */
const SHAPE_NAME = /^[A-Z][A-Za-z0-9]*Shape$/

/** A surface's `XShape` names drawn shapes only: no data status, no open/closed. */
export const noDataStatusShape = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`XShape` of a pure half (a union, an interface or an inline `shape` object) names drawn shapes, never a data status or open/closed." },
    schema: [],
    messages: {
      status:
        "`{{name}}` lists \"{{value}}\" as a shape. Loading, forbidden, error and empty describe resource status: pass them as data to the owned status renderer. Open/closed is a boolean atom. A shape is a layout the owner approves as one drawing.",
    },
  },
  create(context) {
    if (!pureHalf(context)) return {}
    const checkMembers = (name: string, members: readonly TSESTree.TypeElement[]): void => {
      for (const member of members) {
        const type = memberType(member)
        if (type !== undefined) check(name, type)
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

/** The rules this law contributes to the plugin. */
export const rules: Rules = exemptFragmentRules({
  "no-data-status-shape": noDataStatusShape,
})

/** Every FE canon rule is an error; existing debt is fixed before adoption. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
