/** The data-status flag a test reads by hand: what `starci-fe/region-reads-through-slot` reports, and `no-hand-skeleton` leaves to it. */
import type { TSESTree } from "@typescript-eslint/utils"

/** The flags a pure half does not branch on: `SlotView` does. */
const STATUS_FLAG = /^(?:isLoading|isError|isForbidden|isPending|isValidating|isEmpty)$/

/** The status flag a test reads, or null. */
export const statusFlagOf = (node: TSESTree.Node): string | null => {
  if (node.type === "UnaryExpression") return statusFlagOf(node.argument)
  if (node.type === "ChainExpression") return statusFlagOf(node.expression)
  if (node.type === "Identifier") return STATUS_FLAG.test(node.name) ? node.name : null
  if (node.type === "MemberExpression") return node.property.type === "Identifier" && STATUS_FLAG.test(node.property.name) ? node.property.name : null
  return node.type === "LogicalExpression" || node.type === "BinaryExpression" ? statusFlagOf(node.left) ?? statusFlagOf(node.right) : null
}
