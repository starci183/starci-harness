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
 * R55 `server-safe-entry` (FE_ENTRY_REACHES_CLIENT, FE-FOLDER-5 and FE-CLIENT-1). A package entry beside its root barrel
 * (`src/entries/<name>.ts`, declared in `package.json` `exports` as `"./<name>"`) exists for one reason: a Server Component imports
 * it without pulling the hook code of the root barrel into the server graph. So the machine walks the resolved import graph from every
 * such entry over runtime edges only (a type-only import vanishes at build; the same walk as FE_CLIENT_REACHES_SERVER, the other way
 * round) and reports any reachable module, the entry included, that
 *
 *   - opens with the `"use client"` directive (a client module in the server entry's graph), or
 *   - calls a hook (`use` followed by an upper-case letter or a digit, bare or as a member: `useState`, `React.useId`) or `createContext`,
 *     or re-exports a name that spells a hook.
 *
 * The finding sits on the entry, names the shortest import chain to the module and what it holds. A module outside the repository
 * (a vendor package) is not walked: its own boundary is the vendor's.
 */
export const SERVER_SAFE_ENTRY_RULE_IDS = ['FE_ENTRY_REACHES_CLIENT'];

const RULE = 'FE_ENTRY_REACHES_CLIENT';
const HOOK_NAME = /^use[A-Z0-9]/u;

/** The name a call spells, a bare identifier or the member of a property access: `useState(...)`, `React.useState(...)`. */
const calleeName = (ts: TypeScriptApi, expression: Node): string | null => {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
};

/** The first thing in a module that is not safe on the server, or null. */
const offenseOf = (ts: TypeScriptApi, file: GraphFile): Offense | null => {
  if (isClientEntry(ts, file)) return { what: 'opens with the "use client" directive', node: null };
  let found: Offense | null = null;
  const visit = (node: Node): void => {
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

const scanEntry = (entry: GraphFile, { graph, edges, offenseAt, violations }: {
  graph: HfsGraph; edges: Map<string, GraphEdge[]>; offenseAt: (rel: string) => Offense | null; violations: ArchitectureViolation[];
}): void => {
  const seen = new Map<string, ChainState>([[entry.rel, { chain: [entry.rel], first: null }]]);
  const queue = [entry.rel];
  for (const rel of queue) {
    const state = seen.get(rel) as ChainState; // every queued module was recorded in `seen` when it was queued
    const offense = offenseAt(rel);
    if (offense !== null) {
      const own = offense.node === null ? { line: 1, column: 1 } : sourceLocation((graph.files.get(rel) as GraphFile).sourceFile, offense.node);
      const at = state.first ?? own;
      violations.push({
        ruleId: RULE, path: entry.rel, line: at.line, column: at.column, entry: entry.rel, importer: rel, dependencyChain: state.chain,
        message: `${entry.rel} is a server-safe entry (src/${ENTRIES_FOLDER}/<name>.ts) and reaches ${rel}, which ${offense.what}, through ${state.chain.join(' -> ')}; a Server Component that imports this entry would pull client code into the server graph. Re-export only modules that are plain functions, constants, types and server-renderable components, and leave the hook-using ones to the root barrel (FE-FOLDER-5).`,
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
  const offenses = new Map<string, Offense | null>();
  const offenseAt = (rel: string): Offense | null => {
    if (!offenses.has(rel)) offenses.set(rel, offenseOf(ts, graph.files.get(rel) as GraphFile));
    return offenses.get(rel) ?? null;
  };
  const violations: ArchitectureViolation[] = [];
  const entries = entriesOf(graph);
  for (const entry of entries) scanEntry(entry, { graph, edges: runtime, offenseAt, violations });
  return { violations, coverage: { status: 'checked', entries: entries.length } };
}
