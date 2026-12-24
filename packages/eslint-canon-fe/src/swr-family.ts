/**
 * R285: API operations are wrapped by the SWR family before product code calls them. One other place may read an operation, on the server and
 * as a guest: `hooks/<domain>/<name>.server.ts`, whose answer only makes the document head and the preview image of a page.
 */
import { hfsOf } from "./lib/hfs.ts"
import { readFileSync, readdirSync, type Dirent } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { isBoundsExport } from "@starci/hfs/runtime/scripts/hfs/architecture/contract-bounds.mjs"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { stringOf, walk } from "./lib/ast.ts"
import { functionOf, isFn, type FunctionNode, type Variable } from "./lib/bindings.ts"
import { defineRule, type AnyContext, type Context, type Node, type Recommended, type Rules, type SourceCode } from "./lib/rule.ts"
import { baseName, classOf, fileOf, globalReferences, inSlot, isApiLayer, isProductSource, resolveImport } from "./lib/scope.ts"
import { isServerReaderPath } from "./lib/server-reader.ts"
import { why } from "./lib/why.ts"

/** The SWR family names its wrapper files; entries and side-effect components are not wrappers. */
const isSwrHook = (context: AnyContext): boolean => {
  const found = classOf(context)
  return found.slot === "fe.hooks.swr" && !found.role && hfsOf(context).allows(fileOf(context))?.allowed === true
}

/** Cache providers and revalidation may be used by consumers; only request hooks own operations. */
const isRequestHook = (name: unknown): boolean => /^useSWR(?:Immutable|Infinite|Mutation|Subscription)?$/.test(String(name)) || name === "default"
const swrSource = (value: string): boolean => value === "swr" || value.startsWith("swr/")
const propertyName = (node: TSESTree.MemberExpression): unknown =>
  node.computed ? (node.property.type === "Literal" ? node.property.value : undefined) : node.property.name

/** The name a module export specifier spells: an identifier, or a string such as `"a-b"`. */
const exportName = (node: TSESTree.Identifier | TSESTree.StringLiteral): string => (node.type === "Identifier" ? node.name : node.value)

/** True for a specifier written `type x` inside a value import or export. */
const isTypeSpecifier = (specifier: TSESTree.ImportClause | TSESTree.ExportSpecifier): boolean =>
  (specifier.type === "ImportSpecifier" && specifier.importKind === "type") || (specifier.type === "ExportSpecifier" && specifier.exportKind === "type")

/** The parent of a reference's identifier; a reference always sits inside an expression or a declaration. */
const parentOfReference = (identifier: TSESTree.Identifier | TSESTree.JSXIdentifier): Node => {
  const parent = identifier.parent
  if (parent === undefined) throw new TypeError("Cannot read properties of undefined (reading 'type')")
  return parent
}

/** The module of the declaration holding an import binding; an import-equals declaration has none, which stops the run as it always has. */
const declarationSource = (parent: TSESTree.ImportDeclaration | TSESTree.TSImportEqualsDeclaration): unknown => {
  if (parent.type !== "ImportDeclaration") throw new TypeError("Cannot read properties of undefined (reading 'value')")
  return parent.source.value
}

/** Runtime imports of the request hooks (including aliases) are confined to named SWR wrappers. */
export const swrOnlyInFamily = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_SWR_OUTSIDE_FAMILY: request hooks belong to fe.hooks.swr." },
    schema: [],
    messages: { outside: "FE_SWR_OUTSIDE_FAMILY: SWR request hooks belong in hooks/swr/. Call the operation's wrapper hook here; cache providers and revalidation remain available to consumers." },
  },
  create(context) {
    if (!isProductSource(context) || isSwrHook(context)) return {}
    const namespaces = new Set<TSESTree.ImportNamespaceSpecifier>()
    const report = (node: Node): void => context.report({ node, messageId: "outside" })
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type" || !swrSource(String(node.source.value))) return
        const runtime = node.specifiers.filter((s) => !isTypeSpecifier(s))
        if (runtime.some((s) => s.type === "ImportDefaultSpecifier" ||
          (s.type === "ImportSpecifier" && isRequestHook(exportName(s.imported))))) report(node)
        for (const specifier of runtime) if (specifier.type === "ImportNamespaceSpecifier") namespaces.add(specifier)
      },
      ExportNamedDeclaration(node) {
        if (!node.source || node.exportKind === "type" || !swrSource(String(node.source.value))) return
        if (node.specifiers.some((s) => s.exportKind !== "type" && isRequestHook(exportName(s.local)))) report(node)
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type" && swrSource(String(node.source.value))) report(node)
      },
      ImportExpression(node) {
        if (node.source.type === "Literal" && swrSource(String(node.source.value))) report(node)
      },
      CallExpression(node) {
        const [first] = node.arguments
        if (node.callee.type === "Identifier" && node.callee.name === "require" && first?.type === "Literal" &&
          swrSource(String(first.value)) && globalReferences(context, new Set(["require"])).includes(node.callee)) report(node)
      },
      "Program:exit"() {
        const source = context.sourceCode
        for (const specifier of namespaces) {
          const variable = source.getDeclaredVariables(specifier.parent).find((v) => v.name === specifier.local.name)
          for (const reference of variable?.references ?? []) {
            const id = reference.identifier
            const member = parentOfReference(id)
            // Passing or destructuring the namespace also makes its request hooks available outside the family.
            if (member.type !== "MemberExpression" || member.object !== id || member.computed && member.property.type !== "Literal" ||
              isRequestHook(propertyName(member))) report(id)
          }
        }
      },
    }
  },
})

/** The slot of the stream reader: only a stream operation of the API layer imports it, never an SWR hook, even inside a fetcher. */
const STREAM_READER_SLOT = "fe.transport.stream"

/** The slots of the result vocabulary: types, never operations. */
const OUTCOME_SLOTS: readonly (string | undefined)[] = ["fe.transport.outcome", "fe.package.api.outcome"]

/** The slots that hold API operations. */
const OPERATION_SLOTS: readonly (string | undefined)[] = ["fe.modules.api", "fe.package.api", "fe.transport.client", "fe.transport.stream", "fe.package.api.client"]

/** The `name` of a parsed package.json; reading it from `null` throws, as it always has. */
const manifestName = (manifest: unknown): unknown => {
  if (manifest === null || manifest === undefined) throw new TypeError("Cannot read properties of null (reading 'name')")
  return typeof manifest === "object" && "name" in manifest ? manifest.name : undefined
}

/** Type imports stay available; the API layer may compose its own operations and helpers. */
const isOperationSource = (context: AnyContext, value: unknown, only?: string): boolean => {
  if (typeof value !== "string") return false
  const hfs = hfsOf(context)
  let target = resolveImport(context, value)
  if (target === null) {
    // Workspace package names are read from their actual manifests, never inferred from a suffix.
    let folders: Dirent[]
    try { folders = readdirSync(join(hfs.repoRoot, "packages"), { withFileTypes: true }) } catch { return false }
    for (const folder of folders) {
      if (!folder.isDirectory()) continue
      const root = join(hfs.repoRoot, "packages", folder.name)
      if (hfs.slotOf(join(root, "src", "index.ts")) !== "fe.package.api") continue
      let name: unknown
      try { name = manifestName(JSON.parse(readFileSync(join(root, "package.json"), "utf8"))) } catch { continue }
      if (typeof name !== "string" || !(value === name || value.startsWith(`${name}/`))) continue
      target = value === name ? join(root, "src", "index.ts") : join(root, "src", value.slice(name.length + 1))
      break
    }
    if (target === null) return false
  }
  // Prefer the actual file before a hypothetical barrel: outcome types have a more specific slot.
  const candidates = /\.[cm]?[jt]sx?$/.test(target) ? [target] : [`${target}.ts`, `${target}.tsx`, `${target}/index.ts`, `${target}/index.tsx`, target]
  const found = candidates.map((file) => hfs.classify(file)).filter((entry) => entry.status === "owned")
  if (found.some((entry) => OUTCOME_SLOTS.includes(entry.slot))) return false
  if (only !== undefined) return found.some((entry) => entry.slot === only)
  return found.some((entry) => OPERATION_SLOTS.includes(entry.slot))
}

/** A node that can bring a module in: an import, a re-export, a dynamic import or a `require` call. */
type InspectedNode = TSESTree.ImportDeclaration | TSESTree.ExportNamedDeclaration | TSESTree.ExportAllDeclaration | TSESTree.ImportExpression | TSESTree.CallExpression

/** A module brought in from the API layer, and whether it is the stream reader. */
interface Inspected {
  readonly node: InspectedNode
  readonly value: unknown
  readonly reader: boolean
}

/** The specifiers of an import or a re-export; the other inspected nodes have none. */
const specifiersOf = (node: InspectedNode): readonly (TSESTree.ImportClause | TSESTree.ExportSpecifier)[] | undefined =>
  node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" ? node.specifiers : undefined

/** An import of named values that all come from a generated input-bounds module is data, not an operation. */
const importsOnlyBounds = (context: AnyContext, node: InspectedNode, value: unknown): boolean => {
  const specifiers = specifiersOf(node)?.filter((s) => !isTypeSpecifier(s)) ?? []
  if (!specifiers.length || typeof value !== "string") return false
  const target = resolveImport(context, value)
  if (target === null) return false
  const hfs = hfsOf(context)
  const owner = hfs.ownerOf(target)
  const ownsGenerated = (file: string): boolean => {
    const found = hfs.classify(file)
    return owner !== null && hfs.ownerOf(file) === owner && found.status === "owned" &&
      (found.slot === "fe.transport.generated" || found.slot === "fe.package.api")
  }
  return specifiers.every((s) => {
    const name = s.type === "ImportSpecifier" ? exportName(s.imported) : s.type === "ExportSpecifier" ? exportName(s.local) : undefined
    return name !== undefined && isBoundsExport(ts, target, name, ownsGenerated)
  })
}

const unwrap = (start: Node | null | undefined): Node | null | undefined => {
  let node = start
  while (node && (node.type === "ChainExpression" || node.type === "TSAsExpression" || node.type === "TSNonNullExpression" || node.type === "TSInstantiationExpression")) node = node.expression
  return node
}

/** Resolve lexical bindings so renamed imports and constant aliases keep their provenance. */
const bindingOf = (source: SourceCode, node: TSESTree.Identifier): Variable | null => {
  for (let scope: TSESLint.Scope.Scope | null = source.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name)
    if (variable !== undefined) return variable
  }
  return null
}

const requestOrigin = (source: SourceCode, input: Node | null | undefined, seen = new Set<Variable>()): "request" | "namespace" | null => {
  const node = unwrap(input)
  if (node?.type === "MemberExpression") return isRequestHook(propertyName(node)) && requestOrigin(source, node.object, seen) === "namespace" ? "request" : null
  if (node?.type !== "Identifier") return null
  const variable = bindingOf(source, node)
  if (!variable || seen.has(variable) || variable.defs.length !== 1) return null
  const [definition] = variable.defs
  if (definition === undefined) return null
  if (definition.type === "ImportBinding" && definition.parent.importKind !== "type" && swrSource(String(declarationSource(definition.parent)))) {
    const specifier = definition.node
    if ((specifier.type === "ImportSpecifier" || specifier.type === "TSImportEqualsDeclaration") && specifier.importKind === "type") return null
    if (specifier.type === "ImportNamespaceSpecifier") return "namespace"
    return specifier.type === "ImportDefaultSpecifier" || isRequestHook(specifier.type === "ImportSpecifier" ? exportName(specifier.imported) : "") ? "request" : null
  }
  if (definition.type !== "Variable" || definition.parent.kind !== "const") return null
  return requestOrigin(source, definition.node.init, new Set([...seen, variable]))
}

/** Every value reference to the operation must belong to an SWR fetcher, including a named local fetcher. */
const wrappedOperations = (context: AnyContext, program: TSESTree.Program, imports: readonly Inspected[]): Set<InspectedNode> => {
  const source = context.sourceCode
  const fetchers: Node[] = []
  walk(source, program, (node) => {
    if (node.type !== "CallExpression" || requestOrigin(source, node.callee) !== "request") return
    const argument = node.arguments[1]
    if (!argument) return
    let fetcher: Node = unwrap(argument) ?? argument
    if (fetcher.type === "Identifier") {
      const definition = bindingOf(source, fetcher)?.defs[0]
      if (definition?.type === "Variable" && definition.parent.kind === "const") fetcher = unwrap(definition.node.init) ?? fetcher
      else if (definition?.node.type === "FunctionDeclaration") fetcher = definition.node
    }
    fetchers.push(fetcher)
  })
  const inFetcher = (node: Node): boolean => fetchers.some((fetcher) => fetcher.range[0] <= node.range[0] && fetcher.range[1] >= node.range[1])
  return new Set(imports.filter(({ node }) => {
    if (node.type !== "ImportDeclaration") return inFetcher(node)
    const runtimeNames = new Set(node.specifiers.filter((s) => !isTypeSpecifier(s)).map((s) => s.local.name))
    const references = source.getDeclaredVariables(node).filter((v) => runtimeNames.has(v.name))
      .flatMap((v) => v.references.filter((r) => r.isValueReference !== false).map((r) => r.identifier))
    return references.length > 0 && references.every(inFetcher)
  }).map(({ node }) => node))
}

/** What `operations-only-in-swr-hooks` says: the general finding, then one per law of a server reader and its importers. */
type OperationMessages = "outside" | "serverMark" | "serverClient" | "serverHook" | "serverQuery" | "serverLeak" | "serverGuest" | "serverThrow" | "serverImporter"

/** A read: one GraphQL query file or one REST GET file of the API layer. A mutation, a subscription, a stream, a client and a barrel are none. */
const QUERY_OPERATION = /(?:^|\/)(?:graphql\/queries\/query-|rest\/[^/]+\/get-)[^/]+?(?:\.ts)?$/

/** Modules that read who is asking: the request of the reader and the app's session. */
const isIdentitySource = (context: AnyContext, value: string): boolean =>
  value === "next/headers" || value === "next-auth" || value.startsWith("next-auth/") || /^@starci\/(?:[\w-]*-)?auth(?:$|[/-])/.test(value) ||
  /\/modules\/auth(?:$|\/)/.test((resolveImport(context, value) ?? "").replaceAll("\\", "/"))

/** A name that carries who is asking, as an argument of a read. */
const IDENTITY_NAME = /^(?:(?:access|refresh|id|bearer|auth|session)?_?token|session(?:_?id)?|authorization|cookies?|credentials)$/i

/** The metadata image files of a route: the preview picture of a page. */
const METADATA_IMAGE = /^(?:opengraph|twitter)-image\d*\.tsx?$/

/** The name of a function that makes a document head: `generateMetadata` in a route file, `<x>Metadata` in the page owner it exports it from. */
const METADATA_NAME = /^(?:generateMetadata|[a-z][A-Za-z0-9]*Metadata)$/

/** True when the node sits in the block of a `try` that has a handler, inside the same function: what is thrown there is caught there. */
const isCaught = (node: Node): boolean => {
  for (let child: Node = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (isFn(parent)) return false
    if (parent.type === "TryStatement" && parent.handler && parent.block === child) return true
  }
  return false
}

/** True when a value reference is called where it stands, false for one that hands the operation on (an alias, an export, an argument). */
const isCalled = (identifier: TSESTree.Identifier | TSESTree.JSXIdentifier): boolean => {
  let node: Node = identifier
  let parent = node.parent
  if (parent?.type === "MemberExpression" && parent.object === node) { node = parent; parent = parent.parent }
  return parent?.type === "CallExpression" && parent.callee === node
}

/** The first name in the arguments of a read that carries who is asking, or null. */
const identityArgument = (context: AnyContext, call: TSESTree.CallExpression): Node | null => {
  let found: Node | null = null
  for (const argument of call.arguments) {
    walk(context.sourceCode, argument, (node) => {
      if (found) return false
      if (node.type === "Property" && !node.computed) {
        const name = node.key.type === "Identifier" ? node.key.name : node.key.type === "Literal" ? String(node.key.value) : ""
        if (IDENTITY_NAME.test(name)) found = node
      } else if (node.type === "Identifier" && IDENTITY_NAME.test(node.name)) found = node
      return undefined
    })
  }
  return found
}

/** Judges a server reader file: marked for the server, no client code, only queries, as a guest, and no throw that leaves it. */
const checkServerReader = (context: Context<OperationMessages>, program: TSESTree.Program, operations: readonly Inspected[]): void => {
  const source = context.sourceCode
  const [first] = program.body
  const directive = program.body.find((node) => node.type === "ExpressionStatement" && node.expression.type === "Literal" && node.expression.value === "use client")
  if (directive) context.report({ node: directive, messageId: "serverClient" })
  if (first?.type !== "ImportDeclaration" || first.source.value !== "server-only" || first.specifiers.length > 0) context.report({ node: first ?? program, messageId: "serverMark" })
  for (const { node, value } of operations) {
    if (node.type !== "ImportDeclaration" || !QUERY_OPERATION.test(String(value))) {
      context.report({ node, messageId: "serverQuery", data: { source: value } })
      continue
    }
    for (const variable of source.getDeclaredVariables(node)) {
      for (const { identifier, isValueReference } of variable.references) {
        if (isValueReference === false) continue
        const call = parentOfReference(identifier)
        if (!isCalled(identifier)) context.report({ node: identifier, messageId: "serverLeak", data: { name: variable.name } })
        const read = call.type === "MemberExpression" ? call.parent : call
        const identity = read.type === "CallExpression" ? identityArgument(context, read) : null
        if (identity) context.report({ node: identity, messageId: "serverGuest", data: { source: source.getText(identity) } })
      }
    }
  }
  walk(source, program, (node) => {
    if (node.type === "ImportDeclaration" && node.importKind !== "type" && node.specifiers.some((s) => !isTypeSpecifier(s))) {
      const value = String(node.source.value)
      if (isIdentitySource(context, value)) context.report({ node, messageId: "serverGuest", data: { source: value } })
    }
    if (node.type === "ImportExpression" && isIdentitySource(context, String(stringOf(node.source)))) context.report({ node, messageId: "serverGuest", data: { source: stringOf(node.source) } })
    if (node.type === "CallExpression") {
      const callee = unwrap(node.callee)
      const name = callee?.type === "Identifier" ? callee.name : callee?.type === "MemberExpression" ? String(propertyName(callee)) : ""
      if (/^use(?:$|[A-Z0-9])/.test(name)) context.report({ node, messageId: "serverHook", data: { name } })
    }
    if (node.type === "ThrowStatement" && !isCaught(node)) context.report({ node, messageId: "serverThrow" })
    return undefined
  })
}

/** The functions of the linted file that make a document head and that nothing else in the file calls, so what they read reaches no drawing. */
const metadataFunctions = (context: AnyContext, program: TSESTree.Program): Node[] => {
  if (!inSlot(context, "fe.route", "fe.feature")) return []
  const found: Node[] = []
  const take = (exported: string, local: TSESTree.Identifier): void => {
    if (!METADATA_NAME.test(exported)) return
    const variable = bindingOf(context.sourceCode, local)
    const made = variable?.defs[0]
    const fn = made?.type === "Variable" && made.parent.kind === "const" ? unwrap(made.node.init) : made?.type === "FunctionName" ? made.node : null
    if (!variable || !fn || !isFn(fn)) return
    const isOnlyExported = variable.references.every(({ identifier, init }) => init === true || parentOfReference(identifier).type === "ExportSpecifier")
    if (isOnlyExported) found.push(fn)
  }
  for (const node of program.body) {
    if (node.type !== "ExportNamedDeclaration" || node.source || node.exportKind === "type") continue
    for (const specifier of node.specifiers) if (specifier.local.type === "Identifier") take(exportName(specifier.exported), specifier.local)
    const { declaration } = node
    if (declaration?.type === "FunctionDeclaration" && declaration.id) take(declaration.id.name, declaration.id)
    if (declaration?.type === "VariableDeclaration") for (const { id } of declaration.declarations) if (id.type === "Identifier") take(id.name, id)
  }
  return found
}

/** True when an import of a server reader stays in what makes the head or the preview image of a page. */
const readsForHead = (context: AnyContext, program: TSESTree.Program, node: InspectedNode): boolean => {
  if (node.type !== "ImportDeclaration") return false
  if (inSlot(context, "fe.route") && METADATA_IMAGE.test(baseName(fileOf(context)))) return true
  const makers = metadataFunctions(context, program)
  const references = context.sourceCode.getDeclaredVariables(node).flatMap((variable) => variable.references.filter((r) => r.isValueReference !== false))
  return makers.length > 0 && references.every(({ identifier }) => makers.some((fn) => fn.range[0] <= identifier.range[0] && fn.range[1] >= identifier.range[1]))
}

/** True for a specifier that points at a server reader file. */
const isServerReaderSource = (context: AnyContext, value: unknown): boolean => {
  if (typeof value !== "string" || !/\.server(?:\.[jt]s)?$/.test(value)) return false
  const target = resolveImport(context, value)
  return target !== null && isServerReaderPath(hfsOf(context), `${target.replace(/\.[jt]s$/, "")}.ts`)
}

/** Direct operation access from domain hooks, features and components skips the request lifecycle. */
export const operationsOnlyInSwrHooks = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_OP_OUTSIDE_SWR_HOOK: runtime API operations are consumed only by SWR wrappers, and as a guest read by the server readers of a page's head and preview image." },
    schema: [],
    messages: {
      outside: "FE_OP_OUTSIDE_SWR_HOOK: `{{source}}` exposes API operations outside an SWR wrapper. Wrap the operation in hooks/swr/ and call that hook; type-only imports remain available.",
      serverMark: "FE_OP_OUTSIDE_SWR_HOOK: a server reader (`hooks/<domain>/<name>.server.ts`) starts with `import \"server-only\"`, before every other statement, so the build refuses it in client code.",
      serverClient: "FE_OP_OUTSIDE_SWR_HOOK: a server reader is no client code. Remove `\"use client\"`; a read for the browser is an SWR hook in hooks/swr/.",
      serverHook: "FE_OP_OUTSIDE_SWR_HOOK: `{{name}}` is a hook, and a server reader holds none. It is one async function that returns what a head or a preview image says; a read with a hook belongs in hooks/swr/.",
      serverQuery: "FE_OP_OUTSIDE_SWR_HOOK: `{{source}}` is not one query file. A server reader imports `modules/api/graphql/queries/query-<x>` or `modules/api/rest/<area>/get-<x>` with a static import; a mutation, a subscription, a stream, a client or a barrel stays out of it (their hooks are in hooks/swr/).",
      serverLeak: "FE_OP_OUTSIDE_SWR_HOOK: `{{name}}` leaves the server reader without being called. Call the query here and return the few facts the head says; handing the operation on lets another file read with it.",
      serverGuest: "FE_OP_OUTSIDE_SWR_HOOK: `{{source}}` tells the read who is asking. A server reader reads as a guest (no cookies(), headers(), draftMode(), token or session), so a head or a preview image shows only what anyone may see; data of the signed-in reader comes from the SWR hooks.",
      serverThrow: "FE_OP_OUTSIDE_SWR_HOOK: this throw leaves the server reader. A failed or empty read returns `undefined`, so the page falls back to its general head.",
      serverImporter: "FE_OP_OUTSIDE_SWR_HOOK: `{{source}}` reads for the document head and the preview image only. Import it in `opengraph-image`/`twitter-image` of the route, or use it inside the exported `<x>Metadata` function of the page owner (`generateMetadata` of the route) and nowhere else in that file; what the page draws comes from the SWR hooks of hooks/swr/.",
    },
  },
  create(context) {
    if (!isProductSource(context) || isApiLayer(context)) return {}
    const isReader = isServerReaderPath(hfsOf(context), fileOf(context))
    const imports: Inspected[] = []
    const readers: Omit<Inspected, "reader">[] = []
    const inspect = (node: InspectedNode, value: unknown): void => {
      if (isServerReaderSource(context, value)) readers.push({ node, value })
      if (isOperationSource(context, value) && !importsOnlyBounds(context, node, value)) imports.push({ node, value, reader: isOperationSource(context, value, STREAM_READER_SLOT) })
    }
    return {
      ImportDeclaration(node) {
        if (node.importKind !== "type" && (!node.specifiers.length || node.specifiers.some((s) => !isTypeSpecifier(s)))) inspect(node, node.source.value)
      },
      ExportNamedDeclaration(node) {
        if (node.source && node.exportKind !== "type" && node.specifiers.some((s) => s.exportKind !== "type")) inspect(node, node.source.value)
      },
      ExportAllDeclaration(node) { if (node.exportKind !== "type") inspect(node, node.source.value) },
      ImportExpression(node) { inspect(node, stringOf(node.source)) },
      CallExpression(node) {
        const [first] = node.arguments
        if (node.callee.type === "Identifier" && node.callee.name === "require" && first?.type === "Literal" &&
          globalReferences(context, new Set(["require"])).includes(node.callee)) inspect(node, first.value)
      },
      "Program:exit"(program) {
        for (const { node, value } of readers) if (!readsForHead(context, program, node)) context.report({ node, messageId: "serverImporter", data: { source: value } })
        if (isReader) return checkServerReader(context, program, imports)
        if (!imports.length) return
        const wrapped = isSwrHook(context) ? wrappedOperations(context, program, imports) : new Set<InspectedNode>()
        for (const { node, value, reader } of imports) if (reader || !wrapped.has(node)) context.report({ node, messageId: "outside", data: { source: value } })
      },
    }
  },
})

/** A stream operation: `modules/api/sse/<area>/stream-<channel>` or `modules/api/graphql/subscriptions/subscription-<name>`. */
const STREAM_OPERATION = /modules\/api\/(?:sse\/[^/]+\/stream-[^/]+|graphql\/subscriptions\/subscription-[^/]+)(?:\.tsx?)?$/

/** A subscription hook file of the SWR family: `useSubscribe<X>Swr.ts`. */
const isSubscriptionHook = (context: AnyContext): boolean => isSwrHook(context) && /^useSubscribe[A-Z0-9]\w*Swr\.ts$/.test(fileOf(context).replaceAll("\\", "/").split("/").at(-1) ?? "")

/** The `onOpen` property of an object literal, else undefined. */
const onOpenOf = (options: Node | undefined): TSESTree.Property | undefined =>
  options?.type === "ObjectExpression"
    ? options.properties.find((property): property is TSESTree.ObjectExpressionProperty => property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "onOpen")
    : undefined

/** True when a function calls `mutate` (the bound mutate of a hook or the one of `useSWRConfig`): the revalidation of the snapshot query. */
const callsMutate = (source: SourceCode, handler: FunctionNode): boolean => {
  let found = false
  walk(source, handler.body, (node) => {
    if (found) return false
    if (node.type !== "CallExpression") return undefined
    const callee = unwrap(node.callee)
    if ((callee?.type === "Identifier" && callee.name === "mutate") || (callee?.type === "MemberExpression" && propertyName(callee) === "mutate")) found = true
    return undefined
  })
  return found
}

/** True when a callee is a stream operation: a named import, a member of a namespace import, or a const alias of either. */
const isStreamCallee = (source: SourceCode, input: Node | null | undefined, locals: ReadonlyMap<string, "named" | "namespace">, seen = new Set<Variable>()): boolean => {
  const node = unwrap(input)
  if (node?.type === "MemberExpression") {
    const object = unwrap(node.object)
    return object?.type === "Identifier" && locals.get(object.name) === "namespace" && bindingOf(source, object)?.defs[0]?.type === "ImportBinding"
  }
  if (node?.type !== "Identifier") return false
  const variable = bindingOf(source, node)
  if (!variable || seen.has(variable) || variable.defs.length !== 1) return false
  const [definition] = variable.defs
  if (definition === undefined) return false
  if (definition.type === "ImportBinding") return locals.get(variable.name) === "named"
  if (definition.type !== "Variable" || definition.parent.kind !== "const") return false
  return isStreamCallee(source, definition.node.init, locals, new Set([...seen, variable]))
}

/**
 * A stream or subscription has no replay of what it missed (graphql-ws has none, an SSE reconnect replays a bounded buffer), so the
 * subscription hook revalidates the snapshot query each time the stream opens: its call of the stream operation (named, through a
 * namespace or an alias) passes an `onOpen` handler that calls `mutate`, and a subscription hook that calls no stream operation at
 * all is not one (contexts/code/fe/realtime/push-to-cache.yaml).
 */
export const subscriptionRefetchesSnapshot = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_SUBSCRIPTION_NO_SNAPSHOT: a subscription hook passes the stream operation an onOpen handler that revalidates the snapshot query." },
    schema: [],
    messages: {
      missing:
        "FE_SUBSCRIPTION_NO_SNAPSHOT: this call of a stream operation has no `onOpen` handler that calls `mutate`. A stream carries changes, not the state: pass `onOpen: () => void mutate(<snapshot query key>)` so the screen reads its snapshot with the query each time the stream (re)opens.",
      noStream:
        "FE_SUBSCRIPTION_NO_SNAPSHOT: a `useSubscribe<X>Swr` hook calls one stream operation (`modules/api/sse/<area>/stream-*.ts` or `modules/api/graphql/subscriptions/subscription-*.ts`) and revalidates its snapshot query in `onOpen`; this file calls none.",
    },
  },
  create(context) {
    if (!isProductSource(context) || !isSubscriptionHook(context)) return {}
    const source = context.sourceCode
    const locals = new Map<string, "named" | "namespace">()
    let calls = 0
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type" || typeof node.source.value !== "string") return
        const target = resolveImport(context, node.source.value)
        if (target === null || !STREAM_OPERATION.test(target.replaceAll("\\", "/"))) return
        for (const specifier of node.specifiers) {
          if (isTypeSpecifier(specifier)) continue
          if (specifier.type === "ImportSpecifier") locals.set(specifier.local.name, "named")
          if (specifier.type === "ImportNamespaceSpecifier") locals.set(specifier.local.name, "namespace")
        }
      },
      CallExpression(node) {
        if (!isStreamCallee(source, node.callee, locals)) return
        calls += 1
        const handler = functionOf(context, onOpenOf(node.arguments[0])?.value)
        if (!handler || !callsMutate(source, handler)) context.report({ node, messageId: "missing" })
      },
      "Program:exit"(program) {
        if (calls === 0) context.report({ node: program, messageId: "noStream" })
      },
    }
  },
})

/** Code metadata is registered on the shared object without changing the shared catalog module. */
Object.assign(why, {
  "swr-only-in-family": { code: "FE_SWR_OUTSIDE_FAMILY", en: "A request hook is used outside the SWR family.", fix: "Call the operation's SWR wrapper hook." },
  "operations-only-in-swr-hooks": { code: "FE_OP_OUTSIDE_SWR_HOOK", en: "An API operation is consumed outside an SWR wrapper.", fix: "Wrap the operation in hooks/swr/; a guest read for a page's head or preview image goes in hooks/<domain>/<name>.server.ts." },
  "subscription-refetches-snapshot": { code: "FE_SUBSCRIPTION_NO_SNAPSHOT", en: "A subscription hook does not revalidate its snapshot query when the stream opens.", fix: "Pass the stream operation an onOpen handler that revalidates the snapshot query key." },
})

/** R285's published lint enforcers. */
export const rules: Rules = { "swr-only-in-family": swrOnlyInFamily, "operations-only-in-swr-hooks": operationsOnlyInSwrHooks, "subscription-refetches-snapshot": subscriptionRefetchesSnapshot }
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error"]))
