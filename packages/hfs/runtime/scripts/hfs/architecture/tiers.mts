import { byCodeUnit } from '../../lib/list.mjs';
import { dirname, relative } from 'node:path';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import { isBoundsExport } from './contract-bounds.mjs';
import type { ImportVerdict } from '../slots.mjs';
import type { ArchitectureViolation, GraphEdge, HfsGraph } from './hfs-graph.mjs';
import { registryListImport, registrySlot } from './entity-registry.mjs';

/**
 * HFS checks 1 and 2 (packages/hfs/catalog/slot `tiers`):
 *   1. the tier direction matrix: every import, re-export and type-only import between two owners must go from a tier to
 *      a tier its `mayImport` lists (BE_TIER_DIRECTION / FE_TIER_DIRECTION); a backend feature importing another feature
 *      is the one direction with its own code (BE_FEATURE_IMPORTS_FEATURE, `be-feature-imports-feature`), never BE_TIER_DIRECTION, and a feature of one trigger
 *      kind (slot field `trigger`: api, webhooks, realtime, saga, reactors, jobs, cli) importing a feature of another is
 *      BE_KIND_ISOLATION,
 *      an app never imports another app (BE_SERVICE_ISOLATION / FE_APP_ISOLATION), and a component layer imports only the layers after it;
 *      the entity registry naming a capability's `<c>Entities` from its public entry is the one platform-to-domain edge (entity-registry.mts);
 *   2. owner cycles: a strongly connected component of the owner graph, type-only imports included (ARCH_OWNER_CYCLE), the entity
 *      registry counted as a unit of its own,
 *      reported with the cycle path and the import that closes each hop.
 * Importing inside one owner is always allowed; the public-entry rule stays with owners.mts (ARCH_OWNER_EXPORT_BYPASS).
 */
export const TIER_RULE_IDS = ['BE_TIER_DIRECTION', 'BE_FEATURE_IMPORTS_FEATURE', 'BE_KIND_ISOLATION', 'BE_SERVICE_ISOLATION', 'FE_TIER_DIRECTION', 'FE_APP_ISOLATION', 'ARCH_OWNER_CYCLE'];

/** The slot resolver of scripts/hfs/slots.mts. */
type Resolver = ArchitectureConfig['hfs'];

/** What `resolver.importAllowed` answers; the fields beyond `allowed` and `reason` are present for the reasons that name them. */
interface TierVerdict extends ImportVerdict {
  fromTier?: string | null;
  toTier?: string | null;
  mayImport: string[];
  kindRestriction?: { from: string[]; to: string[] };
  slotRestriction?: { from?: string[]; to?: string[] };
  fromKind?: string | null;
  toKind?: string | null;
  fromLayer: string;
  toLayer: string;
  from: string;
  to: string;
}

/** The per-reason tallies of the coverage line. */
interface TierCounts { tierDirection: number; layerOrder: number; crossApp: number; [reason: string]: number }

/** The owner graph: unit -> the units it imports. */
type Adjacency = Map<string, Set<string>>;

/** One pending iterator of the iterative Tarjan walk. */
interface TraversalFrame { node: string; iterator: Iterator<string> }

/** The state of one Tarjan run. */
interface TraversalState {
  counter: number;
  index: Map<string, number>;
  low: Map<string, number>;
  onStack: Set<string>;
  stack: string[];
  result: string[][];
  work: TraversalFrame[];
}

function tierDirectionText({ fromTier, toTier, mayImport, kindRestriction, slotRestriction, fromKind, toKind }: TierVerdict): string {
  if (slotRestriction?.to) return `a ${fromTier} may import of the ${toTier} tier only ${slotRestriction.to.join(', ')}`;
  if (!kindRestriction) return `a ${fromTier} may import only ${mayImport.join(', ') || 'nothing'}; it imports a ${toTier}`;
  const source = fromKind ?? 'no folder kind';
  const target = toKind ?? 'no folder kind';
  return `a ${fromTier} may import ${toTier} owners only from kinds ${kindRestriction.from.join(', ')} to kinds ${kindRestriction.to.join(', ')}; it imports ${source} -> ${target}`;
}

const REASON_TEXT: Record<string, (verdict: TierVerdict) => string> = {
  tierDirection: tierDirectionText,
  layerOrder: ({ fromLayer, toLayer }: TierVerdict) => `a ${fromLayer} component may import only the layers after it; it imports a ${toLayer}`,
  crossApp: ({ from, to }: TierVerdict) => `app ${from} imports app ${to}; apps never import each other, shared code is a packages/<pkg> slot`,
};

/** Strongly connected components (Tarjan, iterative) of `adjacency` (Map<node, Set<node>>); components of one node are dropped. */
function startTraversal(state: TraversalState, adjacency: Adjacency, node: string) {
  const at = state.counter;
  state.counter += 1;
  state.index.set(node, at);
  state.low.set(node, at);
  state.stack.push(node);
  state.onStack.add(node);
  state.work.push({ node, iterator: (adjacency.get(node) as Set<string>)[Symbol.iterator]() });
}

function visitTarget(state: TraversalState, adjacency: Adjacency, frame: TraversalFrame, target: string) {
  if (!adjacency.has(target)) return;
  if (!state.index.has(target)) {
    startTraversal(state, adjacency, target);
    return;
  }
  if (state.onStack.has(target)) state.low.set(frame.node, Math.min(state.low.get(frame.node) as number, state.index.get(target) as number));
}

function closeComponent(state: TraversalState, frame: TraversalFrame) {
  const component: string[] = [];
  let member: string;
  do {
    member = state.stack.pop() as string;
    state.onStack.delete(member);
    component.push(member);
  } while (member !== frame.node);
  if (component.length > 1) state.result.push(component);
}

function finishFrame(state: TraversalState, frame: TraversalFrame) {
  state.work.pop();
  if (state.work.length) {
    const parent = (state.work.at(-1) as TraversalFrame).node;
    state.low.set(parent, Math.min(state.low.get(parent) as number, state.low.get(frame.node) as number));
  }
  if (state.low.get(frame.node) === state.index.get(frame.node)) closeComponent(state, frame);
}

function stronglyConnected(adjacency: Adjacency): string[][] {
  const state: TraversalState = { counter: 0, index: new Map(), low: new Map(), onStack: new Set(), stack: [], result: [], work: [] };
  for (const start of adjacency.keys()) {
    if (state.index.has(start)) continue;
    startTraversal(state, adjacency, start);
    for (let frame = state.work.at(-1); frame; frame = state.work.at(-1)) {
      const next = frame.iterator.next();
      if (next.done) {
        finishFrame(state, frame);
        continue;
      }
      visitTarget(state, adjacency, frame, next.value);
    }
  }
  return state.result;
}

/** A shortest cycle through `origin` inside `members`, as a node path that starts and ends at origin. */
function cycleThrough(adjacency: Adjacency, members: Set<string>, origin: string): string[] {
  const queue: string[][] = [[origin]];
  const seen = new Set<string>();
  while (queue.length) {
    const trail = queue.shift() as string[];
    for (const next of adjacency.get(trail.at(-1) as string) ?? []) {
      if (!members.has(next)) continue;
      if (next === origin) return [...trail, origin];
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push([...trail, next]);
    }
  }
  return [origin, origin];
}

/** The trigger kind (slot field `trigger`) of the owner that holds `file`, or null when its owner's slot names none. */
const triggerOf = (resolver: Resolver, file: string): string | null => {
  const owner = resolver.ownerOf(file);
  return owner ? (resolver.slot(owner.slot)?.trigger ?? null) : null;
};

function reportReasonedTierViolation(graph: HfsGraph, edge: GraphEdge, answer: ImportVerdict, tierRule: string, counts: TierCounts, violations: ArchitectureViolation[]) {
  // reason: importAllowed carries the details of REASON_TEXT's reasons (tierDirection, layerOrder, crossApp) as the TierVerdict fields; any other reason returns below
  const verdict = answer as TierVerdict;
  const reason = verdict.reason ?? '';
  const describe = REASON_TEXT[reason];
  if (verdict.allowed || !describe) return;
  counts[reason] = (counts[reason] ?? 0) + 1;
  const featureToFeature = graph.profile === 'be' && verdict.reason === 'tierDirection' && verdict.fromTier === 'feature' && verdict.toTier === 'feature';
  const fromKind = featureToFeature ? triggerOf(graph.resolver, edge.from) : null;
  const toKind = featureToFeature ? triggerOf(graph.resolver, edge.to) : null;
  const crossKind = fromKind !== null && toKind !== null && fromKind !== toKind;
  let ruleId = tierRule;
  if (featureToFeature) ruleId = 'BE_FEATURE_IMPORTS_FEATURE';
  if (crossKind) ruleId = 'BE_KIND_ISOLATION';
  if (verdict.reason === 'crossApp') ruleId = graph.profile === 'be' ? 'BE_SERVICE_ISOLATION' : 'FE_APP_ISOLATION';
  const typeOnly = edge.runtime ? '' : ' (type-only imports count)';
  const message = crossKind
    ? `${edge.from} -> ${edge.to}: a ${fromKind} feature imports a ${toKind} feature${typeOnly}. Move shared logic to a domain service. Hand off work through a job, a realtime publication or a declared event bus as code/be/architecture/kinds describes.`
    : `${edge.from} -> ${edge.to}: ${describe(verdict)}${typeOnly}.`;
  violations.push({
    ruleId,
    path: edge.from, line: edge.line, column: edge.column,
    specifier: edge.specifier, resolvedPath: edge.to, typeOnly: !edge.runtime,
    fromTier: verdict.fromTier ?? null, toTier: verdict.toTier ?? null,
    message,
  });
}

/** A public API entry may expose generated contract data without exposing operations to a hook. */
function contractMetadataEdge(graph: HfsGraph, ts: TypeScriptApi, edge: GraphEdge, verdict: ImportVerdict): boolean {
  if (graph.profile !== 'fe' || verdict.reason !== 'tierDirection') return false;
  const from = graph.files.get(edge.from);
  const to = graph.files.get(edge.to);
  if (from?.tier !== 'hooks' || to?.tier !== 'transport' || to.slot !== 'fe.modules.api' || !to.owner || to.owner.slot !== 'fe.modules' || to.owner.bindings.capability !== 'api') return false;
  // The tier verdict precedes private-entry checks, so prove both app isolation and the owner entry here.
  const fromApp = graph.resolver.classifyPath(edge.from).bindings?.app;
  const toApp = graph.resolver.classifyPath(edge.to).bindings?.app;
  if (!fromApp || fromApp !== toApp || edge.to !== `${to.owner.root}/index.ts`) return false;
  const declaration = edge.edge.declaration;
  let names: string[];
  if (ts.isImportDeclaration(declaration)) {
    const clause = declaration.importClause;
    if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
    names = clause.namedBindings.elements.map(item => (item.propertyName ?? item.name).text);
  } else if (ts.isExportDeclaration(declaration)) {
    if (!declaration.exportClause || !ts.isNamedExports(declaration.exportClause)) return false;
    names = declaration.exportClause.elements.map(item => (item.propertyName ?? item.name).text);
  } else return false;
  const apiOwner = to.owner;
  const dirnameOfEntry = dirname(to.abs);
  const ownsGenerated = (file: string): boolean => {
    const rel = `${apiOwner.root}/${relative(dirnameOfEntry, file).replaceAll('\\', '/')}`;
    const classified = graph.resolver.classifyPath(rel);
    const owner = graph.resolver.ownerOf(rel);
    return classified.status === 'owned' && classified.slot === 'fe.transport.generated' &&
      owner?.slot === apiOwner.slot && owner.root === apiOwner.root;
  };
  return names.length > 0 && names.every(name => isBoundsExport(ts, to.abs, name, ownsGenerated));
}

function inspectTierEdge(graph: HfsGraph, ts: TypeScriptApi, edge: GraphEdge, tierRule: string, counts: TierCounts, violations: ArchitectureViolation[], coverage: { edgesChecked: number; unclassifiedEdges: number }) {
  const verdict = graph.resolver.importAllowed(edge.from, edge.to);
  if (verdict.reason === 'unowned' || verdict.reason?.startsWith('slot')) {
    coverage.unclassifiedEdges += 1;
    return;
  }
  coverage.edgesChecked += 1;
  if (verdict.reason === 'tierDirection' && (registryListImport(graph.resolver, edge) || contractMetadataEdge(graph, ts, edge, verdict))) return;
  reportReasonedTierViolation(graph, edge, verdict, tierRule, counts, violations);
}

/**
 * The cycle unit of a file: its owner unit, except the entity registry (entity-registry.mts), which is a unit of its own. It sits in
 * platform/database but is composition-level by role (it imports every capability's `<c>Entities`), so it never closes a cycle
 * among capabilities through the owner it lives in.
 */
type CycleEdge = Pick<GraphEdge, 'from' | 'to' | 'line' | 'column' | 'specifier' | 'runtime'>;
interface CycleGraph { classified?: Map<string, string | null>; edges: Iterable<CycleEdge>; unit: HfsGraph['unit']; selectedUnits?: ReadonlySet<string> }
const cycleUnit = (graph: CycleGraph, resolver: Resolver, rel: string): string | null => (registrySlot(resolver, rel) ? `entity-registry:${rel}` : graph.unit(rel));

function ownerAdjacency(graph: CycleGraph, resolver: Resolver) {
  const adjacency: Adjacency = new Map();
  const witness = new Map<string, CycleEdge>();
  // File classification depends on the project layout, not on how many edges point at it.
  const classified = graph.classified ?? new Map<string, string | null>();
  function endpoint(file: string) {
    const known = classified.get(file);
    if (known !== undefined) return known;
    const value = resolver.tierOf(file) === 'none' ? null : cycleUnit(graph, resolver, file);
    classified.set(file, value);
    return value;
  }
  for (const edge of graph.edges) {
    const a = endpoint(edge.from);
    const b = endpoint(edge.to);
    if (!a || !b || a === b) continue;
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    (adjacency.get(a) as Set<string>).add(b);
    if (!witness.has(`${a}\0${b}`)) witness.set(`${a}\0${b}`, edge);
  }
  return { adjacency, witness };
}

/** Keep the graph separate from the current selection. Witnesses include source locations. */
export function indexOwnerCycles(graph: CycleGraph, resolver: Resolver) {
  const { adjacency, witness } = ownerAdjacency(graph, resolver);
  return { adjacency, witness, components: stronglyConnected(adjacency) };
}

function addOwnerCycleViolations({ adjacency, witness, components }: ReturnType<typeof indexOwnerCycles>, violations: ArchitectureViolation[], selected?: ReadonlySet<string>) {
  for (const component of components) {
    if (selected && !component.some(unit => selected.has(unit))) continue;
    const members = new Set(component);
    const origin = [...component].sort(byCodeUnit)[0] as string;
    const cycle = cycleThrough(adjacency, members, origin);
    const hops = cycle.slice(0, -1).map((unit, i) => witness.get(`${unit}\0${cycle[i + 1]}`) as CycleEdge);
    const label = (unit: string) => unit.slice(unit.indexOf(':') + 1) || unit;
    const first = hops[0] as CycleEdge;
    const connectedOwners = component.length > cycle.length - 1 ? ` (strongly connected with ${component.length} owners)` : '';
    violations.push({
      ruleId: 'ARCH_OWNER_CYCLE',
      path: first.from, line: first.line, column: first.column,
      cycle: cycle.map(label),
      cycleImports: hops.map((hop) => ({ path: hop.from, line: hop.line, specifier: hop.specifier, typeOnly: !hop.runtime })),
      componentSize: component.length,
      message: `Owner cycle: ${cycle.map(label).join(' -> ')}${connectedOwners}; type-only imports count.`,
    });
  }
  return components.length;
}

export function checkTiers(graph: HfsGraph, ts: TypeScriptApi, cyclesOf: CycleGraph = graph, index?: ReturnType<typeof indexOwnerCycles>) {
  const { resolver, profile } = graph;
  const violations: ArchitectureViolation[] = [];
  const tierRule = profile === 'be' ? 'BE_TIER_DIRECTION' : 'FE_TIER_DIRECTION';
  const coverage = { edgesChecked: 0, unclassifiedEdges: 0 };
  const counts: TierCounts = { tierDirection: 0, layerOrder: 0, crossApp: 0 };
  for (const edge of graph.edges) inspectTierEdge(graph, ts, edge, tierRule, counts, violations, coverage);

  // Owner cycles: nodes are owner units, edges the imports between two distinct units.
  const current = index ?? indexOwnerCycles(cyclesOf, resolver);
  const cycles = addOwnerCycleViolations(current, violations, cyclesOf.selectedUnits);
  return {
    violations,
    coverage: { status: 'checked', ...coverage, ownerUnits: current.adjacency.size, cycles, ...counts },
  };
}
