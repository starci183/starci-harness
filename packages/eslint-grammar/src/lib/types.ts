/**
 * The AST and rule-context types this package's rules are written against.
 *
 * Every rule runs under `@typescript-eslint/parser` (`grammarConfig` sets it), so the nodes it receives are the
 * typescript-eslint tree (`TSESTree`: ESTree plus JSX and TypeScript nodes, each with its `parent`). ESLint's own
 * declarations describe plain ESTree, so the rule context is restated here with the node type the parser produces.
 */
import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/utils"
import type { AnyContext, SourceCode } from "../shared/rule.ts"

/** Any node of the typescript-eslint tree. */
export type Node = TSESTree.Node

/** The function-shaped nodes the readers follow. */
export type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

/** The source-code object of a linted (or independently parsed) file: the shared readers' own type. */
export type SourceView = SourceCode

/** The parts of a rule context a reader needs; an independently parsed file offers the same. */
export type ReaderContext = AnyContext

/** The rule context of a rule that reports. */
export type Context = AnyContext

/** The visitor of a rule: a handler per node type, each receiving that node type. */
export type Listener = { [K in Node["type"]]?: (node: Extract<Node, { type: K }>) => void }

/** A rule whose `create` is written against the parser's node type. */
export interface RuleDefinition {
  readonly meta: Rule.RuleMetaData
  create(context: Context): Listener
}

/**
 * A member access the readers synthesize for a destructured binding (`const { A: B } = ns` reads as `ns.A`) or a JSX member
 * name (`<ns.A />`): it has no source position and no parent, so it is not a node of the parsed tree.
 */
export interface SyntheticMember {
  readonly type: "MemberExpression"
  readonly object: Node | null
  readonly property: Node
  readonly computed: boolean
}

/** What resolving a local expression yields: a real node, or a synthesized member access. */
export type Resolved = Node | SyntheticMember

/** True for a node of the parsed tree; a synthesized member has no source range. */
export const isNode = (value: Resolved): value is Node => "range" in value

