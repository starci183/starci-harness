import type { Node } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, GraphEdge, GraphFile, HfsGraph } from './hfs-graph.mjs';
import { isClientEntry } from './client-reaches-server.mjs';
import { ENTRIES_FOLDER, entryNameOfFile } from './package-entries.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/** What makes a module unsafe on the server: its directive, or the hook or context it calls or exports. */
interface Offense {
  what: string;
  node: Node | null;
}

/** A 1-based source position. */
interface Position {
  line: number;
  column: number;
}

/** The shortest import chain that reached a module and the position of the first hop out of the entry. */
interface ChainState {
  chain: string[];
  first: Position | null;
}

/**
 * `fe-client-boundary` `server-safe-entry` (FE_ENTRY_REACHES_CLIENT, contexts/code/fe/boundaries/server-safe-entry.yaml and contexts/code/fe/boundaries/client-files.yaml). A package entry beside its root barrel
 * (`src/entries/<name>.ts`, declared in `package.json` `exports` as `"./<name>"`) exists for one reason: a Server Component imports
 * it without pulling the hook code of the root barrel into the server graph. So the machine walks the resolved import graph from every
 * such entry over runtime edges only (a type-only import vanishes at build; the same walk as FE_CLIENT_REACHES_SERVER, the other way
 * round).
 *
 * A module that opens with the `"use client"` directive is a legal boundary, not a finding: a Server Component may import and render
 * it, it becomes a client reference. The walk stops there and never looks inside. A reachable module that is reached without crossing
 * a boundary (the entry included) is reported when it
 *
 *   - calls a hook (`use` followed by an upper-case letter or a digit, bare or as a member: `useState`, `React.useId`) or `createContext`,
 *   - re-exports a name that spells a hook, or
 *   - re-exports a non-component value of a `"use client"` module (a plain function, constant or class: a server caller gets a client
 *     reference it cannot call; this was `nivoIconSource`). A component is a PascalCase function, call (`memo`, `forwardRef`) or
 *     identifier, or any function that returns JSX; a type is never a value. Only a named or star re-export is judged: a name imported
 *     first and exported after, or a namespace re-export, is not followed.
 *
 * The finding sits on the entry, names the shortest import chain to the module and what it holds. A module outside the repository
 * (a vendor package) is not walked: its own boundary is the vendor's.
 */
export const SERVER_SAFE_ENTRY_RULE_IDS = ['FE_ENTRY_REACHES_CLIENT'];

const RULE = 'FE_ENTRY_REACHES_CLIENT';
const HOOK_NAME = /^use[A-Z0-9]/u;
/** A PascalCase name with a lower-case letter: a component, never a constant (`ICON_SIZES`) or a function (`nivoIconSource`). */
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/u;

/** What a name exported by a `"use client"` module is to a Server Component. */
type ExportKind = 'type' | 'component' | 'value';

/** The name a call spells, a bare identifier or the member of a property access: `useState(...)`, `React.useState(...)`. */
const calleeName = (ts: TypeScriptApi, expression: Node): string | null => {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
};

/** True when a function-like node, or a call that wraps one, returns JSX anywhere inside it. */
const containsJsx = (ts: TypeScriptApi, node: Node): boolean => {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true;
  return ts.forEachChild(node, child => containsJsx(ts, child) || undefined) === true;
};

const unwrap = (ts: TypeScriptApi, expression: Node): Node => {
  let node = expression;
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  return node;
};

/** What a declaration named `name` with `node` as its function or initializer is: a callable named like a component or returning JSX, else a value. */
const kindOfDeclared = (ts: TypeScriptApi, name: string, node: Node | undefined): ExportKind => {
  if (node === undefined) return COMPONENT_NAME.test(name) ? 'component' : 'value';
  const inner = unwrap(ts, node);
  if (ts.isClassDeclaration(inner) || ts.isClassExpression(inner)) return COMPONENT_NAME.test(name) ? 'component' : 'value';
  const callable = ts.isArrowFunction(inner) || ts.isFunctionExpression(inner) || ts.isFunctionDeclaration(inner) || ts.isCallExpression(inner) || ts.isIdentifier(inner);
  if (!callable) return 'value';
  return COMPONENT_NAME.test(name) || containsJsx(ts, inner) ? 'component' : 'value';
};

const isExported = (ts: TypeScriptApi, node: Node, keyword: 'ExportKeyword' | 'DefaultKeyword'): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(modifier => modifier.kind === ts.SyntaxKind[keyword]);

/** The names a module exports, by what each is to a Server Component. `export *` of another module is not followed. */
const exportKinds = (ts: TypeScriptApi, file: GraphFile): Map<string, ExportKind> => {
  const local = new Map<string, ExportKind>();
  const out = new Map<string, ExportKind>();
  const declare = (name: string, exportName: string | null, kind: ExportKind): void => {
    local.set(name, kind);
    if (exportName !== null) out.set(exportName, kind);
  };
  for (const statement of file.sourceFile.statements) {
    const exportName = (name: string): string | null => {
      if (!isExported(ts, statement, 'ExportKeyword')) return null;
      return isExported(ts, statement, 'DefaultKeyword') ? 'default' : name;
    };
    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      declare(name, exportName(name), kindOfDeclared(ts, name, statement));
    } else if (ts.isClassDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      declare(name, exportName(name), kindOfDeclared(ts, name, statement));
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) declare(declaration.name.text, exportName(declaration.name.text), kindOfDeclared(ts, declaration.name.text, declaration.initializer));
      }
    } else if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      declare(statement.name.text, exportName(statement.name.text), 'type');
    } else if (ts.isEnumDeclaration(statement)) {
      declare(statement.name.text, exportName(statement.name.text), 'value');
    } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const inner = unwrap(ts, statement.expression);
      out.set('default', ts.isIdentifier(inner) ? local.get(inner.text) ?? kindOfDeclared(ts, inner.text, undefined) : kindOfDeclared(ts, 'default', inner));
    }
  }
  for (const statement of file.sourceFile.statements) {
    if (!ts.isExportDeclaration(statement) || statement.exportClause === undefined || !ts.isNamedExports(statement.exportClause)) continue;
    for (const element of statement.exportClause.elements) {
      const source = (element.propertyName ?? element.name).text;
      const named = statement.isTypeOnly || element.isTypeOnly ? 'type' : COMPONENT_NAME.test(source) ? 'component' : 'value';
      out.set(element.name.text, statement.moduleSpecifier === undefined ? local.get(source) ?? named : named);
    }
  }
  return out;
};

/** The first non-component value an `export { ... } from` or `export * from` of a `"use client"` module hands on, or null. */
const valueReexport = (ts: TypeScriptApi, declaration: Node, client: GraphFile): Offense | null => {
  if (!ts.isExportDeclaration(declaration) || declaration.isTypeOnly) return null;
  const kinds = exportKinds(ts, client);
  const refused = (name: string, node: Node): Offense => ({
    what: `re-exports ${name}, a non-component value of the "use client" module ${client.rel}; a Server Component that calls it gets a client reference`, node,
  });
  const clause = declaration.exportClause;
  if (clause === undefined) {
    for (const [name, kind] of kinds) if (kind === 'value' && name !== 'default') return refused(name, declaration);
  } else if (ts.isNamedExports(clause)) {
    for (const element of clause.elements) {
      const original = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && !HOOK_NAME.test(element.name.text) && kinds.get(original) === 'value') return refused(original, element);
    }
  }
  return null;
};

/** The first thing in a module reached without crossing a `"use client"` boundary that is not safe on the server, or null. */
const offenseOf = (ts: TypeScriptApi, file: GraphFile, clientOf: (specifier: string) => GraphFile | null): Offense | null => {
  let found: Offense | null = null;
  const visit = (node: Node): void => {
    if (found !== null) return;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const client = clientOf(node.moduleSpecifier.text);
      if (client !== null) found = valueReexport(ts, node, client);
    }
    if (found !== null) return;
    if (ts.isCallExpression(node)) {
      const name = calleeName(ts, node.expression);
      if (name !== null && (HOOK_NAME.test(name) || name === 'createContext')) found = { what: `calls ${name}`, node };
    } else if (ts.isExportSpecifier(node) && !node.isTypeOnly && HOOK_NAME.test(node.name.text)) {
      found = { what: `re-exports the hook ${node.name.text}`, node };
    }
    if (found === null) ts.forEachChild(node, visit);
  };
  visit(file.sourceFile);
  return found;
};

/** The graph files that are extra entries: `<package root>/src/entries/<name>.ts` of a package-tier owner. */
const entriesOf = (graph: HfsGraph): GraphFile[] => [...graph.files.values()]
  .filter(file => file.tier === 'package' && file.owner !== null && file.rel.startsWith(`${file.owner.root}/src/`)
    && entryNameOfFile(file.rel.slice(`${file.owner.root}/src/`.length)) !== null)
  .sort((a, b) => a.rel.localeCompare(b.rel));

const scanEntry = (entry: GraphFile, { graph, edges, offenseAt, isBoundary, violations }: {
  graph: HfsGraph; edges: Map<string, GraphEdge[]>; offenseAt: (rel: string) => Offense | null; isBoundary: (rel: string) => boolean; violations: ArchitectureViolation[];
}): void => {
  const seen = new Map<string, ChainState>([[entry.rel, { chain: [entry.rel], first: null }]]);
  const queue = [entry.rel];
  for (const rel of queue) {
    if (isBoundary(rel)) continue; // a "use client" module is a legal boundary: a Server Component receives a client reference, and the walk does not look inside
    const state = seen.get(rel) as ChainState; // every queued module was recorded in `seen` when it was queued
    const offense = offenseAt(rel);
    if (offense !== null) {
      const own = offense.node === null ? { line: 1, column: 1 } : sourceLocation((graph.files.get(rel) as GraphFile).sourceFile, offense.node);
      const at = state.first ?? own;
      violations.push({
        ruleId: RULE, path: entry.rel, line: at.line, column: at.column, entry: entry.rel, importer: rel, dependencyChain: state.chain,
        message: `${entry.rel} is a server-safe entry (src/${ENTRIES_FOLDER}/<name>.ts) and reaches ${rel}, which ${offense.what}, through ${state.chain.join(' -> ')}; a Server Component that imports this entry would pull client code into the server graph. Re-export only plain functions, constants, types, server-renderable components and the components of "use client" modules, and leave the hook-using names to the root barrel (contexts/code/fe/folder/second-entry.yaml).`,
      });
    }
    for (const edge of edges.get(rel) ?? []) {
      if (seen.has(edge.to)) continue;
      seen.set(edge.to, { chain: [...state.chain, edge.to], first: state.first ?? { line: edge.line, column: edge.column } });
      queue.push(edge.to);
    }
  }
};

export function checkServerSafeEntry({ graph, context }: { graph: HfsGraph; context: { ts: TypeScriptApi } }): { violations: ArchitectureViolation[]; coverage: { status: string; entries: number } } {
  const ts = context.ts;
  const runtime = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!edge.runtime) continue;
    if (!runtime.has(edge.from)) runtime.set(edge.from, []);
    runtime.get(edge.from)?.push(edge);
  }
  const boundaries = new Map<string, boolean>();
  const isBoundary = (rel: string): boolean => {
    if (!boundaries.has(rel)) boundaries.set(rel, isClientEntry(ts, graph.files.get(rel) as GraphFile));
    return boundaries.get(rel) === true;
  };
  const offenses = new Map<string, Offense | null>();
  const offenseAt = (rel: string): Offense | null => {
    if (!offenses.has(rel)) {
      const clientOf = (specifier: string): GraphFile | null => {
        const edge = (runtime.get(rel) ?? []).find(candidate => candidate.specifier === specifier);
        return edge !== undefined && graph.files.has(edge.to) && isBoundary(edge.to) ? graph.files.get(edge.to) as GraphFile : null;
      };
      offenses.set(rel, offenseOf(ts, graph.files.get(rel) as GraphFile, clientOf));
    }
    return offenses.get(rel) ?? null;
  };
  const violations: ArchitectureViolation[] = [];
  const entries = entriesOf(graph);
  for (const entry of entries) scanEntry(entry, { graph, edges: runtime, offenseAt, isBoundary, violations });
  return { violations, coverage: { status: 'checked', entries: entries.length } };
}
