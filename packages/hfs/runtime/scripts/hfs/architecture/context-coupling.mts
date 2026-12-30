import path from 'node:path';
import type { CallExpression, Decorator, Expression, Identifier, Node, PropertyAccessExpression, TypeChecker } from 'typescript';
import type { ArchitectureViolation, CheckInput, GraphFile, HfsGraph } from './hfs-graph.mjs';
import type { ContextModel } from './context-map.mjs';
import type { ImportBinding, MachineKit } from './machine-ast.mjs';
import { contextModelOf } from './context-map.mjs';
import { machineKit } from './machine-ast.mjs';

/**
 * `be-context-coupling` `context-coupling` (BE_CONTEXT_COUPLING). Bounded contexts are coupled by events only, never by their schema or their code:
 *   - an entity relation (`OneToOne`, `OneToMany`, `ManyToOne`, `ManyToMany` imported from typeorm) whose target class is an entity of a capability
 *     of another context is refused;
 *   - a domain or projection file imports no file of a capability of another context (its entities, services or SQL).
 * A capability's context is the database its entity lists are registered on (context-map.mts). A file with no proven context
 * (a platform capability, a capability registered nowhere) is never judged. A foreign key across databases is refused in the SQL migration
 * itself (`db-cross-schema-reference` DB_CROSS_SCHEMA_REFERENCE).
 */
export const CONTEXT_COUPLING_RULE_IDS = ['BE_CONTEXT_COUPLING'];

const RULE = 'BE_CONTEXT_COUPLING';
const TYPEORM = 'typeorm';
const RELATIONS = new Set(['OneToOne', 'OneToMany', 'ManyToOne', 'ManyToMany']);

/** The tallies the coverage line reports. */
interface CouplingCounts { relations: number; imports: number }

/** Reports one finding once per key. */
type Once = (key: string, violation: { message: string; [extra: string]: unknown }) => void;

/** What the per-file scans share. */
interface CouplingScan {
  kit: MachineKit;
  model: ContextModel;
  counts: CouplingCounts;
  covered: Set<string>;
  once: Once;
}

const checkCrossContextImports = (graph: HfsGraph, model: ContextModel, covered: Set<string>, counts: CouplingCounts, once: Once) => {
  for (const edge of graph.edges) {
    const from = graph.files.get(edge.from);
    const to = graph.files.get(edge.to);
    if (!from?.owner || !to?.owner || from.owner.root === to.owner.root) continue;
    const fromContext = model.contextOfFile(edge.from);
    const toContext = model.contextOfFile(edge.to);
    if (!fromContext || !toContext || fromContext === toContext) continue;
    counts.imports += 1;
    if (covered.has(`${edge.from}|${to.owner.root}`)) continue;
    once(`${edge.from}|${edge.to}|${edge.line}`, { path: edge.from, line: edge.line, column: edge.column, message: `${from.owner.root} (context ${fromContext}) imports ${to.owner.root} (context ${toContext}); a context never imports another context's entities, services or SQL. Keep a local copy fed by its events, or read a projection.`, context: fromContext, targetContext: toContext });
  }
};

const relationTarget = (kit: MachineKit, model: ContextModel, argument: Expression | undefined): Identifier | PropertyAccessExpression | null => {
  const { ts } = kit;
  const isFunction = argument && (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument));
  const target = isFunction && !ts.isBlock(argument.body) ? model.unparen(argument.body) : null;
  return target && (ts.isIdentifier(target) || ts.isPropertyAccessExpression(target)) ? target : null;
};

// The relation decorator (`@ManyToOne(() => Target)` imported from typeorm) a node is, with the checker that resolves it, else null.
const relationBinding = (kit: MachineKit, checker: TypeChecker, node: Node): ImportBinding | null => {
  const { ts } = kit;
  if (!ts.isDecorator(node) || !ts.isCallExpression(node.expression)) return null;
  const binding = kit.importBinding(checker, node.expression.expression);
  return binding?.module === TYPEORM && RELATIONS.has(binding.name) ? binding : null;
};

const checkRelations = (scan: CouplingScan, file: GraphFile, ownContext: string) => {
  const { kit, model, counts, covered, once } = scan;
  const { ts } = kit;
  const checker = kit.checkerOf(file.sourceFile);
  kit.walk(file.sourceFile, (node: Node) => {
    const binding = relationBinding(kit, checker, node);
    if (!binding) return;
    counts.relations += 1;
    const target = relationTarget(kit, model, ((node as Decorator).expression as CallExpression).arguments[0]);
    if (!target) return;
    const home = kit.declarationsOf(checker, ts.isPropertyAccessExpression(target) ? target.name : target).map(kit.ownerOfDeclaration).find(Boolean);
    const targetContext = home ? model.contextOfCapability(home.root) : null;
    if (!home || !targetContext || targetContext === ownContext) return;
    covered.add(`${file.rel}|${home.root}`);
    once(`${file.rel}|${node.getStart()}`, { ...kit.at(file.rel, file.sourceFile, node), message: `A ${binding.name} relation in ${file.owner?.root} (context ${ownContext}) targets an entity of ${home.root} (context ${targetContext}); a relation never crosses a context. Keep the other context's id as a plain column and fill a local copy or a projection from its events.`, context: ownContext, targetContext });
  });
};

const checkPersistenceFile = (scan: CouplingScan, file: GraphFile) => {
  if (file.slot !== 'be.persistence' || !file.owner) return;
  const ownContext = scan.model.contextOfCapability(file.owner.root);
  if (!ownContext) return;
  if (path.posix.basename(file.rel).endsWith('.entity.ts')) checkRelations(scan, file, ownContext);
};

export function checkContextCoupling(input: CheckInput) {
  const { graph } = input;
  const kit = machineKit(input);
  const model = contextModelOf(kit, graph);
  const violations: ArchitectureViolation[] = [];
  const seen = new Set<string>();
  const once: Once = (key, violation) => { if (!seen.has(key)) { seen.add(key); violations.push({ ruleId: RULE, ...violation }); } };
  const counts: CouplingCounts = { relations: 0, imports: 0 };
  const covered = new Set<string>(); // `${fromRel}|${targetRoot}` pairs a relation already reported, so the import edge is not a second finding
  const scan: CouplingScan = { kit, model, counts, covered, once };

  for (const file of graph.files.values()) checkPersistenceFile(scan, file);

  checkCrossContextImports(graph, model, covered, counts, once);
  return { violations, coverage: { status: 'checked', ...counts } };
}
