import path from 'node:path';
import { machineKit, pascal } from './machine-ast.mjs';
import { treeOf } from './required-files.mjs';
import { DATABASE_DIR } from './connection-map.mjs';
import { collectRegistrations, isPerConnection, persistenceOfFactory } from './context-map.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { engineKind, isEngineCapability } from '../engine-owned.mjs';
import { entitiesOf } from './sql-owner.mjs';
import type { ClassDeclaration, ExportDeclaration, ExportSpecifier, Identifier, Node, Statement, StringLiteral, TypeChecker } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, CheckInput, GraphFile, HfsGraph } from './hfs-graph.mjs';

type Kit = ReturnType<typeof machineKit>;
type Resolver = HfsGraph['resolver'];
type Registered = ReturnType<typeof collectRegistrations>['registered'];

/** The capability a persistence file belongs to: its persistence root, the capability name and the folder below persistence/. */
interface PersistenceInfo {
  root: string;
  capability: string;
  folder: string;
  below: string[];
}

/** The capabilities that have entities: capability root -> name. */
type Found = Map<string, string>;
type Extra = Record<string, unknown>;
type Plain = (rel: string, message: string, extra?: Extra) => void;
type Report = (file: GraphFile, node: Node, message: string, extra?: Extra) => void;
type NamedClass = ClassDeclaration & { name: Identifier };

/**
 * `be-schema-owner` `schema-owner` (BE_SCHEMA_OWNER, BE-CONVENTION 1.4.6). Schema lives with the capability that owns the table:
 *
 *   - a TypeORM `@Entity` class sits in `persistence/entities/` of a domain or platform capability (slot be.persistence), and
 *     nowhere else; a file in a folder named `entities` outside be.persistence is refused too;
 *   - the schema changes by the SQL files of `db/migrations/<connection>/` alone: a file in a `migrations/` folder of the back end
 *     and a class implementing typeorm's `MigrationInterface` are refused wherever they sit;
 *   - a capability has no `CONNECTION` alias: its connection is the one its `<c>Entities` is REGISTERED on, in the `entities` of a
 *     connection literal of `DatabaseModule.register` and of the cli app. The list is registered under exactly one connection
 *     across all apps, and that connection is declared in hfs.json;
 *   - the capability's `index.ts` exports `<c>Entities` (`<c>` the camelCase capability name), and no other name coming from
 *     `persistence/`.
 *
 * The engine-owned objects hfs.json sides.be.engineOwned declares (one capability's base tables, the partitions of one of them and
 * its views, built by generated migrations and reached through the engine's own schemas) need no entity per table, but belong to
 * the declared capability alone: an `@Entity` of any other capability that maps one of them is refused.
 *
 * The entity list (contexts/code/be/persistence/entity.yaml): the capability's `persistence/entities/index.ts` declares `<c>Entities`, its `index.ts` exports that one persistence name, and
 * `platform/database/entities.ts` names it in the `<NAME>_ENTITIES` list of the database it belongs to (`CORE_ENTITIES` for the
 * database `core` of hfs.json `databases`), the list the app composition registers on that connection.
 */
export const SCHEMA_OWNER_RULE_IDS = ['BE_SCHEMA_OWNER'];

const RULE = 'BE_SCHEMA_OWNER';
const PERSISTENCE_SLOT = 'be.persistence';
const ENTITIES_FOLDER = 'entities';
const MIGRATIONS_FOLDER = 'migrations';
/** Where a change of the schema is written: the text every finding about a migration under be/ ends with. */
const SQL_MIGRATION = "write the change as the SQL file db/migrations/<connection>/<stamp>_<name>.sql of the database the table is on, and delete this file.";
/** The file whose `<NAME>_ENTITIES` lists (one per declared database) every capability's `<c>Entities` is named in (contexts/code/be/persistence/registry.yaml). */
const ENTITY_LIST = `${DATABASE_DIR}/entities.ts`;
/** The name of a database's entity list: `CORE_ENTITIES`, `LICENSING_ENTITIES`. */
const DATABASE_ENTITY_LIST = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_ENTITIES$/u;
const camel = (name: string): string => { const text = pascal(name); return text.charAt(0).toLowerCase() + text.slice(1); };

function noteSchemaOwner(found: Found, persistence: { root: string; capability: string }): void {
  found.set(path.posix.dirname(persistence.root), persistence.capability);
}

/** Whether a file sits in a folder of that name. */
const inFolder = (rel: string, folder: string): boolean => rel.split('/').slice(0, -1).includes(folder);

function reportSchemaFolders(tree: { files: Iterable<string> }, resolver: Resolver, plain: Plain): void {
  for (const rel of [...tree.files].sort(byCodeUnit)) {
    const classified = resolver.classifyPath(rel);
    if (classified.status === 'no-slot' || !classified.slot?.startsWith('be.')) continue;
    if (inFolder(rel, MIGRATIONS_FOLDER)) plain(rel, `${rel} sits in a migrations/ folder of the back end, but the schema changes by SQL files alone: ${SQL_MIGRATION}`, { folder: MIGRATIONS_FOLDER });
    else if (classified.slot !== PERSISTENCE_SLOT && inFolder(rel, ENTITIES_FOLDER)) plain(rel, `${rel} sits in an entities/ folder outside the persistence of a capability; entities live only in src/modules/{domain,platform}/<capability>/persistence/entities/ of the capability that owns the table.`, { folder: ENTITIES_FOLDER });
  }
}

function isEntityDeclaration(kit: Kit, checker: TypeChecker, statement: NamedClass): boolean {
  return kit.decorators(statement).some(decorator => {
    const call = kit.ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;
    return kit.isImportOf(checker, call, 'Entity', 'typeorm');
  });
}

function isMigrationDeclaration(kit: Kit, checker: TypeChecker, statement: NamedClass): boolean {
  const heritage = (statement.heritageClauses ?? []).flatMap(clause => clause.types.map(type => type.expression));
  return heritage.some(expression => kit.isImportOf(checker, expression, 'MigrationInterface', 'typeorm'));
}

function inspectEntityDeclaration(resolver: Resolver, file: GraphFile, statement: NamedClass, persistence: PersistenceInfo | null, found: Found, report: Report): void {
  // The table of a projection belongs to the projection that alone writes it: `<name>.projection-entity.ts` of slot be.projections.
  const ownProjectionTable = resolver.classifyPath(file.rel).slot === 'be.projections' && file.rel.endsWith('.projection-entity.ts');
  if (ownProjectionTable) noteSchemaOwner(found, { root: path.posix.join(path.posix.dirname(file.rel), 'persistence'), capability: path.posix.basename(path.posix.dirname(file.rel)) });
  else if (persistence?.folder !== ENTITIES_FOLDER) report(file, statement.name, `Entity ${statement.name.text} is declared outside persistence/entities/ of a domain or platform capability; an entity lives with the capability that owns its table, in src/modules/{domain,platform}/<capability>/persistence/entities/<table>.entity.ts.`, { class: statement.name.text });
  else noteSchemaOwner(found, persistence);
}

function inspectSchemaFiles(input: CheckInput, kit: Kit, persistenceOf: (rel: string) => PersistenceInfo | null, found: Found, report: Report): number {
  const ts: TypeScriptApi = kit.ts;
  let entities = 0;
  for (const file of input.graph.files.values()) {
    const persistence = persistenceOf(file.rel);
    const checker = kit.checkerOf(file.sourceFile);
    for (const declaration of file.sourceFile.statements) {
      if (!ts.isClassDeclaration(declaration) || !declaration.name) continue;
      const statement = declaration as NamedClass; // reason: the guard above proved the class has a name
      if (isEntityDeclaration(kit, checker, statement)) {
        entities += 1;
        inspectEntityDeclaration(kit.resolver, file, statement, persistence, found, report);
      }
      // A file in a migrations/ folder already has its one finding.
      if (isMigrationDeclaration(kit, checker, statement) && !inFolder(file.rel, MIGRATIONS_FOLDER)) report(file, statement.name, `${statement.name.text} is a TypeORM migration class, but the schema changes by SQL files alone: ${SQL_MIGRATION}`, { class: statement.name.text });
    }
  }
  return entities;
}

function reportRegistrationSites(registered: Registered, connections: Set<string>, resolver: Resolver, report: Report): void {
  for (const [key, { name, connections: sites }] of registered) {
    for (const [connection, site] of sites) {
      if (!connections.has(connection)) report(site.file, site.node, `The ${name} capability is registered on database "${connection}", which hfs.json databases does not declare (declared: ${[...connections].sort(byCodeUnit).join(', ') || 'none'}); the tables of a capability live on one declared database.`, { connection, capability: name });
    }
    if (sites.size > 1 && !isPerConnection(resolver, key, name)) {
      const all = [...sites.keys()].sort(byCodeUnit).join(' and ');
      for (const [connection, site] of [...sites].slice(1)) report(site.file, site.node, `The ${name} capability's entities are registered on databases ${all}; a capability's tables live on exactly one database, so list its entities in one <NAME>_ENTITIES across every app.`, { connection, capability: name });
    }
  }
}

/** The names of the variables a file's top-level variable statements declare (undefined for a destructuring pattern). */
function variableNames(ts: TypeScriptApi, file: GraphFile | undefined): Set<string | undefined> {
  return new Set((file?.sourceFile.statements.filter(ts.isVariableStatement).flatMap(statement => statement.declarationList.declarations) ?? []).map(item => ts.isIdentifier(item.name) ? item.name.text : undefined));
}

/** The identifiers the initializer of each exported `<NAME>_ENTITIES` list of a file names, so a capability counts only when a database's list spreads it. */
function entityListIdentifiers(ts: TypeScriptApi, file: GraphFile | undefined): Set<string> {
  const names = new Set<string>();
  const visit = (node: Node): void => { if (ts.isIdentifier(node)) names.add(node.text); ts.forEachChild(node, visit); };
  for (const statement of file?.sourceFile.statements.filter(ts.isVariableStatement) ?? [])
    for (const item of statement.declarationList.declarations) if (ts.isIdentifier(item.name) && DATABASE_ENTITY_LIST.test(item.name.text) && item.initializer) visit(item.initializer);
  return names;
}

function reportEntityArrays(key: string, name: string, graph: HfsGraph, ts: TypeScriptApi, plain: Plain): void {
  const wanted = `${camel(name)}Entities`;
  const listFile = `${key}/persistence/entities/index.ts`;
  const declared = variableNames(ts, graph.files.get(listFile));
  if (!declared.has(wanted)) plain(listFile, `${listFile} must export ${wanted}, the entities of the ${name} capability, the one file that lists them.`, { capability: name });
  if (!entityListIdentifiers(ts, graph.files.get(ENTITY_LIST)).has(wanted)) plain(ENTITY_LIST, `The ${name} capability has entities but ${ENTITY_LIST} does not name ${wanted} in the <NAME>_ENTITIES list of its database (CORE_ENTITIES for the database core); list it there by name, the list the app composition registers on that connection.`, { capability: name });
}

function reportPersistenceExport(capabilityRoot: string, index: GraphFile, statement: ExportDeclaration, element: ExportSpecifier, wanted: string, report: Report): void {
  const from = (statement.moduleSpecifier as StringLiteral | undefined)?.text; // reason: an export-from specifier is a string literal
  const inPersistence = from?.startsWith('.') && path.posix.join(capabilityRoot, from).split('/').includes('persistence');
  if (inPersistence && element.name.text !== wanted) {
    report(index, element, `${element.name.text} is exported from persistence/; the persistence of a capability is exposed only as ${wanted}.`, { name: element.name.text });
  }
}

function addStatementExports(kit: Kit, capabilityRoot: string, index: GraphFile, statement: Statement, wanted: string, report: Report, exported: Set<string>): void {
  const ts: TypeScriptApi = kit.ts;
  if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
    for (const element of statement.exportClause.elements) {
      exported.add(element.name.text);
      reportPersistenceExport(capabilityRoot, index, statement, element, wanted, report);
    }
  } else if (ts.isVariableStatement(statement) && kit.isExported(statement)) {
    for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) exported.add(declaration.name.text);
  }
}

function collectIndexExports(kit: Kit, capabilityRoot: string, index: GraphFile, wanted: string, report: Report): Set<string> {
  const exported = new Set<string>();
  for (const statement of index.sourceFile.statements) addStatementExports(kit, capabilityRoot, index, statement, wanted, report, exported);
  return exported;
}

/** The owner's index exports `<c>Entities`, the only persistence name. */
function reportCapabilityIndex(kit: Kit, graph: HfsGraph, capabilityRoot: string, name: string, report: Report): void {
  const index = graph.files.get(`${capabilityRoot}/index.ts`);
  if (!index) return;
  const wanted = `${camel(name)}Entities`;
  if (!collectIndexExports(kit, capabilityRoot, index, wanted, report).has(wanted)) report(index, index.sourceFile, `${capabilityRoot}/index.ts must export ${wanted}, the entities of the capability; platform/database lists them per connection.`, { capability: name, expected: wanted });
}

function reportEngineOwned(input: CheckInput, kit: Kit, plain: Plain): void {
  const engine = kit.resolver.repo?.engineOwned;
  if (!engine) return;
  for (const [table, declaration] of entitiesOf(kit, input.graph).tables) {
    const kind = engineKind(engine, table);
    if (kind && declaration.owner && !isEngineCapability(engine, declaration.owner)) {
      plain(declaration.rel ?? 'hfs.json', `${declaration.rel ?? table} maps ${kind} ${table}, which the ${engine.capability} capability owns (hfs.json sides.be.engineOwned); only that capability maps the engine-owned objects.`, { table, tableOwner: engine.capability, capability: declaration.owner });
    }
  }
}

export function checkSchemaOwner(input: CheckInput) {
  const { config, graph } = input;
  const kit = machineKit(input);
  const { resolver } = kit;
  const connections = new Set<string>((resolver.repo.databases ?? []).map((item: { name: string }) => item.name));
  const violations: ArchitectureViolation[] = [];
  const report: Report = (file, node, message, extra = {}) => violations.push({ ruleId: RULE, path: file.rel, ...kit.at(file.rel, file.sourceFile, node), message, ...extra });
  const plain: Plain = (rel, message, extra = {}) => violations.push({ ruleId: RULE, path: rel, line: 1, column: 1, message, ...extra });
  const persistenceOf = persistenceOfFactory(resolver);
  const tree = treeOf(config.root);
  reportSchemaFolders(tree, resolver, plain);
  const found: Found = new Map();
  const entities = inspectSchemaFiles(input, kit, persistenceOf, found, report);
  const { registered, registrations } = collectRegistrations({ kit, graph, persistenceOf });
  reportRegistrationSites(registered, connections, resolver, report);
  for (const [root, name] of found) reportEntityArrays(root, name, graph, kit.ts, plain);
  for (const [root, name] of found) reportCapabilityIndex(kit, graph, root, name, report);
  reportEngineOwned(input, kit, plain);
  return { violations, coverage: { status: 'checked', entities, capabilities: found.size, connections: connections.size, registrations } };
}
