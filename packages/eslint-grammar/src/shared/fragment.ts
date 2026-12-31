/**
 * The Fragment region: the one sanctioned place where anything goes.
 *
 * `<Fragment reason="...">` (from `@starci/grammar`) is a region (it renders no element, only its children) where the app writes any markup, any class name and uses any
 * library (a graph editor, an animation library, a chart toolkit) because no Grammar component fits. The rest of the page still
 * follows the Grammar. No Grammar law and no canon front-end law that judges markup, look or libraries reports anything about
 * code inside a Fragment subtree of the same file; code outside it is judged exactly as before.
 *
 * WHAT COUNTS AS INSIDE.
 * - A node of the `<Fragment>` element: its `reason` attribute and everything it renders as children.
 * - An import (`import { ReactFlow } from "@xyflow/react"`) whose every use sits inside Fragment: the import line is at the top of the
 *   file, but the library is used only there, so it is not judged either. A binding with no use, a side-effect import or a use
 *   outside Fragment keeps the import judged.
 * - A same-file helper that only Fragment reaches: a top-level function, component or `const` value (a class-name string, a `cn(...)` call, an
 *   object or array of class names) that is not exported and whose every use is inside Fragment (or inside another such helper). Its body is Fragment code, so a graph canvas written as a small component and
 *   rendered as `<Fragment reason="..."><Canvas /></Fragment>` may call the library's hooks.
 *
 * WHICH `Fragment`. The element is recognised only when it is the `Fragment` export of `@starci/grammar`, through the local alias
 * (`import { Fragment as GrammarFragment }`) or a namespace (`<G.Fragment>`). React's Fragment, `<>` and an app's own component called
 * `Fragment` open no exemption. A file that needs both names the Grammar's one with the alias.
 *
 * WHAT STAYS JUDGED. The lint-escape-hatch, hygiene, comment, type-safety, translation, transport and project-graph laws are not
 * wrapped: no region switches the repository's own integrity rules off. The audit inventory (`fragment-inventory`) and the reason
 * law (`fragment-has-reason`) judge the `<Fragment>` element itself and are never wrapped.
 */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { isGrammarEntry } from "../families.ts"
import { isNode } from "./ast.ts"
import { importOf } from "./bindings.ts"
import type { AnyContext, Node, Rule } from "./rule.ts"

/** The leftmost identifier of a JSX name (`G` of `G.Fragment`), or null for a namespaced name. */
const rootOf = (name: TSESTree.JSXTagNameExpression): TSESTree.JSXIdentifier | null => {
  if (name.type === "JSXIdentifier") return name
  if (name.type === "JSXMemberExpression") return rootOf(name.object)
  return null
}

/**
 * True for the Grammar's Fragment element, followed through the import: `<Fragment>` of `import { Fragment } from "@starci/grammar"`, its
 * local alias (`import { Fragment as GrammarFragment }`, `<GrammarFragment>`) and `<G.Fragment>` of a Grammar namespace import. React's
 * Fragment (a `Fragment` imported from `react`, or `<>`) and an app's own component called Fragment open no region.
 */
export const isGrammarFragment = (context: AnyContext, element: TSESTree.JSXElement): boolean => {
  const name = element.openingElement.name
  const root = rootOf(name)
  if (root === null) return false
  const origin = importOf(context, root)
  if (origin === null || origin === undefined || !isGrammarEntry(origin.source)) return false
  if (name.type === "JSXIdentifier") return origin.imported === "Fragment"
  return origin.imported === null && name.type === "JSXMemberExpression" && name.object.type === "JSXIdentifier" && name.property.name === "Fragment"
}

/** The `<Fragment>` elements of a file: where its regions are. */
const fragmentElements = (context: AnyContext): readonly TSESTree.JSXElement[] => {
  const found: TSESTree.JSXElement[] = []
  const keys = context.sourceCode.visitorKeys
  const visit = (node: Node): void => {
    if (node.type === "JSXElement" && isGrammarFragment(context, node)) found.push(node)
    for (const key of keys[node.type] ?? []) {
      const value: unknown = Reflect.get(node, key)
      if (Array.isArray(value)) for (const item of value) { if (isNode(item)) visit(item) }
      else if (isNode(value)) visit(value)
    }
  }
  visit(context.sourceCode.ast)
  return found
}

/** What a file's Fragment analysis found: its regions and the same-file helpers only they reach. */
interface Analysis {
  readonly regions: readonly (readonly [number, number])[]
  readonly helpers: readonly (readonly [number, number])[]
}

const analyses = new WeakMap<object, Analysis>()

/** True when `range` lies inside one of `ranges`. */
const within = (range: readonly [number, number], ranges: readonly (readonly [number, number])[]): boolean =>
  ranges.some(([start, end]) => range[0] >= start && range[1] <= end)

/** True for `memo(...)`, `React.memo(...)`, `forwardRef(...)` and `React.forwardRef(...)`: a component wrapped, still a component. */
const isComponentWrapper = (node: Node): boolean => {
  if (node.type !== "CallExpression") return false
  const callee = node.callee
  const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" && callee.property.type === "Identifier" ? callee.property.name : null
  return name === "memo" || name === "forwardRef"
}

/** The top-level function-like declarations of a file that no other file can reach: `function F`, `const F = () =>`, `const F = memo(...)`, not exported. */
const privateCandidates = (program: TSESTree.Program): { readonly name: string; readonly node: Node }[] => {
  const found: { readonly name: string; readonly node: Node }[] = []
  for (const statement of program.body) {
    if (statement.type === "FunctionDeclaration" && statement.id !== null) found.push({ name: statement.id.name, node: statement })
    if (statement.type !== "VariableDeclaration") continue
    for (const declarator of statement.declarations) {
      const init = declarator.init
      if (declarator.id.type !== "Identifier" || init === null || init === undefined) continue
      // a function, a component wrapper, or a value (a class-name string, a `cn(...)` call, an object or array of them) that no other file can read
      if (statement.kind === "const" || init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression" || isComponentWrapper(init)) found.push({ name: declarator.id.name, node: statement })
    }
  }
  return found
}

/** The identifier nodes that refer to a variable. */
const referenceRanges = (variable: TSESLint.Scope.Variable): (readonly [number, number])[] =>
  variable.references.map((reference) => reference.identifier.range)

/** The analysis of the file the context lints. */
const analyse = (context: AnyContext): Analysis => {
  const ast = context.sourceCode.ast
  const cached = analyses.get(ast)
  if (cached !== undefined) return cached
  const regions = fragmentElements(context).map((element): readonly [number, number] => element.range)
  const candidates = privateCandidates(ast)
  const variables = new Map<string, TSESLint.Scope.Variable>()
  const globalScope = context.sourceCode.scopeManager?.globalScope
  const moduleScope = globalScope?.childScopes.find((scope) => scope.type === "module") ?? globalScope
  for (const candidate of candidates) {
    const variable = moduleScope?.set.get(candidate.name)
    if (variable !== undefined) variables.set(candidate.name, variable)
  }
  // The greatest set of helpers each of whose uses is in a region or in another helper of the set.
  let helpers = candidates.filter((candidate) => variables.has(candidate.name))
  for (let changed = true; changed;) {
    changed = false
    const ranges = [...regions, ...helpers.map((helper): readonly [number, number] => helper.node.range)]
    const kept = helpers.filter((candidate) => {
      const variable = variables.get(candidate.name)
      if (variable === undefined) return false
      const own = candidate.node.range
      const uses = referenceRanges(variable).filter((range) => !within(range, [own]))
      return uses.length > 0 && uses.every((range) => within(range, ranges))
    })
    if (kept.length !== helpers.length) {
      helpers = kept
      changed = true
    }
  }
  const analysis: Analysis = { regions, helpers: helpers.map((helper): readonly [number, number] => helper.node.range) }
  analyses.set(ast, analysis)
  return analysis
}

/** True when a node lies inside a Fragment region, or inside a same-file helper that only Fragment reaches. */
export const inFragment = (context: AnyContext, node: Node): boolean => {
  const analysis = analyse(context)
  if (analysis.regions.length === 0) return false
  return within(node.range, analysis.regions) || within(node.range, analysis.helpers)
}

/** The import declaration a node belongs to, or null. */
const importOwner = (node: Node): TSESTree.ImportDeclaration | null => {
  for (let current: Node | null | undefined = node; current !== undefined && current !== null; current = current.parent) {
    if (current.type === "ImportDeclaration") return current
    if (current.type === "Program") return null
  }
  return null
}

/** True for an import whose every binding is used, and used only inside Fragment. */
export const importUsedOnlyInFragment = (context: AnyContext, declaration: TSESTree.ImportDeclaration): boolean => {
  if (declaration.specifiers.length === 0) return false
  const analysis = analyse(context)
  if (analysis.regions.length === 0) return false
  const ranges = [...analysis.regions, ...analysis.helpers]
  for (const variable of context.sourceCode.getDeclaredVariables(declaration)) {
    const uses = variable.references.map((reference) => reference.identifier.range)
    if (uses.length === 0 || !uses.every((range) => within(range, ranges))) return false
  }
  return true
}

/** The node a report descriptor is about: its `node`, or the node at its `loc` start. */
const reportedNode = (context: AnyContext, descriptor: unknown): Node | null => {
  if (typeof descriptor !== "object" || descriptor === null) return null
  const node: unknown = Reflect.get(descriptor, "node")
  if (isNode(node)) return node
  const loc: unknown = Reflect.get(descriptor, "loc")
  const start: unknown = typeof loc === "object" && loc !== null ? Reflect.get(loc, "start") ?? loc : undefined
  if (typeof start !== "object" || start === null) return null
  const line: unknown = Reflect.get(start, "line")
  const column: unknown = Reflect.get(start, "column")
  if (typeof line !== "number" || typeof column !== "number") return null
  const found: unknown = context.sourceCode.getNodeByRangeIndex(context.sourceCode.getIndexFromLoc({ line, column }))
  return isNode(found) ? found : null
}

/** True for a rule context that can read the source (it carries the source code). */
const readsSource = (context: object): context is AnyContext => "sourceCode" in context

/**
 * The context a rule is given: the same context, whose `report` drops a finding about code inside Fragment, and a finding about an import
 * whose every use is inside Fragment. Every other property, and every other finding, is the original's.
 */
export const fragmentContext = <C extends object>(context: C): C => {
  const report: unknown = Reflect.get(context, "report")
  if (typeof report !== "function") return context
  const judged = (descriptor: unknown, ...rest: unknown[]): unknown => {
    if (readsSource(context)) {
      const node = reportedNode(context, descriptor)
      if (node !== null) {
        if (inFragment(context, node)) return undefined
        const owner = importOwner(node)
        if (owner !== null && importUsedOnlyInFragment(context, owner)) return undefined
      }
    }
    return Reflect.apply(report, context, [descriptor, ...rest])
  }
  return Object.create(context, { report: { value: judged, enumerable: true } })
}

/** The rules already wrapped by `exemptFragment`: a rule is wrapped once, whichever law gathers it. */
const wrapped = new WeakSet<object>()

/** Whether a published rule leaves the code of a `<Fragment>` region alone. */
export const isLeavingFragments = (rule: object): boolean => wrapped.has(rule)

/**
 * A canon rule that leaves the code of a Fragment region alone. The wrapping is done on the rule itself (its `create`), so the rule a law
 * module exports, the rule a plugin publishes and the rule a spec runs are one object and all of them leave the region alone.
 */
export const exemptFragment = <M extends string, O extends readonly unknown[]>(rule: Rule<M, O>): Rule<M, O> => {
  if (wrapped.has(rule)) return rule
  wrapped.add(rule)
  const create = rule.create
  rule.create = (context: Readonly<TSESLint.RuleContext<M, O>>) => create.call(rule, fragmentContext(context))
  return rule
}

/** The rules of a law, each leaving the code of a Fragment region alone. */
export const exemptFragmentRules = <R extends Readonly<Record<string, Rule<string, readonly unknown[]>>>>(rules: R): R => {
  for (const rule of Object.values(rules)) exemptFragment(rule)
  return rules
}
