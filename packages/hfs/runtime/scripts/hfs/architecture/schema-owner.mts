import path from 'node:path';
import { machineKit, pascal } from './machine-ast.mjs';
import { treeOf } from './required-files.mjs';
import { DATABASE_DIR } from './connection-map.mjs';
import { collectRegistrations, isPerConnection, persistenceOfFactory } from './context-map.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { engineKind, isEngineCapability } from '../engine-owned.mjs';
import { entitiesOf } from './sql-owner.mjs';
import type { ClassDeclaration, ExportDeclaration, ExportSpecifier, Identifier, Node, PropertyDeclaration, Statement, StringLiteral, TypeChecker } from 'typescript';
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

/** What a capability that owns schema declares: its name and whether it has entities and migrations. */
interface SchemaKinds {
  name: string;
  entities: boolean;
  migrations: boolean;
}

type Found = Map<string, SchemaKinds>;
type Extra = Record<string, unknown>;
type Plain = (rel: string, message: string, extra?: Extra) => void;
type Report = (file: GraphFile, node: Node, message: string, extra?: Extra) => void;
type NamedClass = ClassDeclaration & { name: Identifier };

/** What the per-capability checks share. */
interface FoundView {
  registered: Registered;
  connections: Set<string>;
  plain: Plain;
  report: Report;
}

/**
 * R35 `schema-owner` (BE_SCHEMA_OWNER, BE-CONVENTION 1.4.6). Schema lives with the capability that owns the table:
 *
 *   - a TypeORM `@Entity` class and a class implementing `MigrationInterface` sit in `persistence/entities/` and
 *     `persistence/migrations/` of a domain or platform capability (slot be.persistence), and nowhere else; a file in a
 *     folder named `entities` or `migrations` outside be.persistence is refused too;
 *   - `persistence/connection.ts` declares `<c>Entities` / `<c>Migrations`, the arrays the apps register; a capability has no
 *     `CONNECTION` alias: its connection is the one those arrays are REGISTERED on, in the
 *     `entities` / `migrations` of a connection literal of `DatabaseModule.register` and of the cli app. The arrays are
 *     registered under exactly one connection across all apps, that connection is declared in hfs.json, and every
 *     `InjectEntityManagerOf("<conn>")` used inside the capability is that same connection;
 *   - the capability's `index.ts` exports `<c>Entities` when it has entities and `<c>Migrations` when it has migrations
 *     (`<c>` the camelCase capability name), and no other name coming from `persistence/`;
 *   - a migration file is `<epochMs13>-<kebab-name>.ts`, holds a class `<Pascal><epochMs13>` and a `name` property equal to
 *     that class name, and has no unit spec beside it.
 *
 * The engine-owned objects hfs.json sides.be.engineOwned declares (one capability's base tables, the partitions of one of them and
 * its views, built by generated migrations and reached through the engine's own schemas) need no entity per table, but belong to
 * the declared capability alone: an `@Entity` of any other capability that maps one of them is refused.
 *
 * An app (persistence.md BE-PERSISTENCE-3) has entities and no be migration: the
 * capability's `persistence/entities/index.ts` declares `<c>Entities`, its `index.ts` exports that one persistence name, and
 * `platform/database/entities.ts` names it in the `<NAME>_ENTITIES` list of the database it belongs to (`CORE_ENTITIES` for the
 * database `core` of hfs.json `databases`), the list the app composition registers on that connection.
 */
export const SCHEMA_OWNER_RULE_IDS = ['BE_SCHEMA_OWNER'];

const RULE = 'BE_SCHEMA_OWNER';
const PERSISTENCE_SLOT = 'be.persistence';
const SCHEMA_FOLDERS = new Set(['entities', 'migrations']);
const MIGRATION_FILE = /^(\d{13})-([a-z0-9]+(?:-[a-z0-9]+)*)\.ts$/u;
/** The file whose `<NAME>_ENTITIES` lists (one per declared database) every capability's `<c>Entities` is named in (BE-PERSISTENCE-3). */
const LITE_ENTITY_LIST = `${DATABASE_DIR}/entities.ts`;
/** The name of a database's entity list: `CORE_ENTITIES`, `LICENSING_ENTITIES`. */
const DATABASE_ENTITY_LIST = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_ENTITIES$/u;
const camel = (name: string): string => { const text = pascal(name); return text.charAt(0).toLowerCase() + text.slice(1); };

function noteSchemaOwner(found: Found, persistence: { root: string; capability: string }, kind: 'entities' | 'migrations'): void {
  const key = path.posix.dirname(persistence.root);
  let entry = found.get(key);
  if (!entry) { entry = { name: persistence.capability, entities: false, migrations: false }; found.set(key, entry); }
  entry[kind] = true;
}

function reportSchemaFolders(tree: { files: Iterable<string> }, resolver: Resolver, plain: Plain): void {
  for (const rel of [...tree.files].sort(byCodeUnit)) {
    const classified = resolver.classifyPath(rel);
    if (classified.status === 'no-slot' || !classified.slot?.startsWith('be.') || classified.slot === PERSISTENCE_SLOT) continue;
    const folder = rel.split('/').slice(0, -1).find(segment => SCHEMA_FOLDERS.has(segment));
    if (folder) plain(rel, `${rel} sits in a ${folder}/ folder outside the persistence of a capability; ${folder} live only in src/modules/{domain,platform}/<capability>/persistence/${folder}/ of the capability that owns the table.`, { folder });
  }
}

function reportMigrationPaths(tree: { files: Iterable<string> }, persistenceOf: (rel: string) => PersistenceInfo | null, plain: Plain): void {
  for (const rel of [...tree.files].sort(byCodeUnit)) {
    const persistence = persistenceOf(rel);
    if (persistence?.folder !== 'migrations') continue;
    if (/\.spec\.[cm]?tsx?$/u.test(rel)) plain(rel, `${rel} is a unit spec of a migration; a migration has no spec, the e2e run over the same migrations is its proof. Delete it.`);
    else if (!MIGRATION_FILE.test(persistence.below.at(-1) ?? '') || persistence.below.length !== 2) plain(rel, `${rel} is not named <epochMs13>-<kebab-name>.ts (13 digits of epoch milliseconds, a dash, a kebab-case name) directly in persistence/migrations/.`);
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
  if (ownProjectionTable) noteSchemaOwner(found, { root: path.posix.join(path.posix.dirname(file.rel), 'persistence'), capability: path.posix.basename(path.posix.dirname(file.rel)) }, 'entities');
  else if (persistence?.folder !== 'entities') report(file, statement.name, `Entity ${statement.name.text} is declared outside persistence/entities/ of a domain or platform capability; an entity lives with the capability that owns its table, in src/modules/{domain,platform}/<capability>/persistence/entities/<table>.entity.ts.`, { class: statement.name.text });
  else noteSchemaOwner(found, persistence, 'entities');
}

function inspectMigrationDeclaration(kit: Kit, file: GraphFile, statement: NamedClass, persistence: PersistenceInfo | null, checker: TypeChecker, found: Found, report: Report): void {
  const ts: TypeScriptApi = kit.ts;
  if (persistence?.folder !== 'migrations') {
    report(file, statement.name, `Migration ${statement.name.text} is declared outside persistence/migrations/ of a domain or platform capability; a migration lives with the capability that owns the table, in persistence/migrations/<epochMs13>-<kebab-name>.ts.`, { class: statement.name.text });
    return;
  }
  noteSchemaOwner(found, persistence, 'migrations');
  const match = MIGRATION_FILE.exec(path.posix.basename(file.rel));
  if (!match) return;
  const [, epoch = '', kebab = ''] = match;
  const expected = `${pascal(kebab)}${epoch}`;
  if (statement.name.text !== expected) report(file, statement.name, `Migration class ${statement.name.text} must be named ${expected}: the PascalCase of the file name followed by its 13-digit epoch, because TypeORM reads the timestamp from the class name.`, { class: statement.name.text, expected });
  const nameProperty = statement.members.find((member): member is PropertyDeclaration => ts.isPropertyDeclaration(member) && kit.propertyNameText(member.name) === 'name');
  const nameValue = nameProperty?.initializer ? kit.stringValue(checker, nameProperty.initializer) : null;
  if (nameValue !== statement.name.text) report(file, nameProperty ?? statement.name, `Migration ${statement.name.text} must declare \`name = "${statement.name.text}"\`, equal to its class name; TypeORM records that value in its migrations table.`, { class: statement.name.text });
}

function inspectSchemaClass(scan: { kit: Kit; found: Found; counts: { entities: number; migrations: number }; report: Report }, site: { file: GraphFile; persistence: PersistenceInfo | null; checker: TypeChecker }, declaration: Statement): void {
  const { kit, found, counts, report } = scan;
  const { file, persistence, checker } = site;
  const ts: TypeScriptApi = kit.ts;
  if (!ts.isClassDeclaration(declaration) || !declaration.name) return;
  const statement = declaration as NamedClass; // reason: the guard above proved the class has a name
  const isEntity = isEntityDeclaration(kit, checker, statement);
  const isMigration = isMigrationDeclaration(kit, checker, statement);
  if (isEntity) {
    counts.entities += 1;
    inspectEntityDeclaration(kit.resolver, file, statement, persistence, found, report);
  }
  if (!isMigration) return;
  counts.migrations += 1;
  inspectMigrationDeclaration(kit, file, statement, persistence, checker, found, report);
}

function inspectSchemaFiles(input: CheckInput, kit: Kit, persistenceOf: (rel: string) => PersistenceInfo | null, found: Found, report: Report) {
  const { graph } = input;
  const counts = { entities: 0, migrations: 0 };
  const scan = { kit, found, counts, report };
  for (const file of graph.files.values()) {
    const persistence = persistenceOf(file.rel);
    const checker = kit.checkerOf(file.sourceFile);
    for (const statement of file.sourceFile.statements) inspectSchemaClass(scan, { file, persistence, checker }, statement);
  }
  return counts;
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

function reportLiteEntityArrays(key: string, kinds: SchemaKinds, graph: HfsGraph, ts: TypeScriptApi, plain: Plain): void {
  const wanted = `${camel(kinds.name)}Entities`;
  const listFile = `${key}/persistence/entities/index.ts`;
  const declared = variableNames(ts, graph.files.get(listFile));
  if (!declared.has(wanted)) plain(listFile, `${listFile} must export ${wanted}, the entities of the ${kinds.name} capability, the one file that lists them.`, { capability: kinds.name });
  if (!entityListIdentifiers(ts, graph.files.get(LITE_ENTITY_LIST)).has(wanted)) plain(LITE_ENTITY_LIST, `The ${kinds.name} capability has entities but ${LITE_ENTITY_LIST} does not name ${wanted} in the <NAME>_ENTITIES list of its database (CORE_ENTITIES for the database core); list it there by name, the list the app composition registers on that connection.`, { capability: kinds.name });
}




function reportFoundCapability(input: CheckInput, kit: Kit, key: string, kinds: SchemaKinds, view: FoundView): void {
  reportLiteEntityArrays(key, kinds, input.graph, kit.ts, view.plain);
}

function reportFoundCapabilities(input: CheckInput, kit: Kit, found: Found, registered: Registered, connections: Set<string>, plain: Plain, report: Report): void {
  const view = { registered, connections, plain, report };
  for (const [key, kinds] of found) reportFoundCapability(input, kit, key, kinds, view);
}

function reportPersistenceExport(capabilityRoot: string, index: GraphFile, statement: ExportDeclaration, element: ExportSpecifier, wanted: Record<string, string>, report: Report): void {
  const from = (statement.moduleSpecifier as StringLiteral | undefined)?.text; // reason: an export-from specifier is a string literal
  const inPersistence = from?.startsWith('.') && path.posix.join(capabilityRoot, from).split('/').includes('persistence');
  if (inPersistence && !Object.values(wanted).includes(element.name.text)) {
    report(index, element, `${element.name.text} is exported from persistence/; the persistence of a capability is exposed only as ${Object.values(wanted).join(' and ')}.`, { name: element.name.text });
  }
}

function addStatementExports(kit: Kit, capabilityRoot: string, index: GraphFile, statement: Statement, wanted: Record<string, string>, report: Report, exported: Set<string>): void {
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

function collectIndexExports(kit: Kit, capabilityRoot: string, index: GraphFile, wanted: Record<string, string>, report: Report): Set<string> {
  const exported = new Set<string>();
  for (const statement of index.sourceFile.statements) addStatementExports(kit, capabilityRoot, index, statement, wanted, report, exported);
  return exported;
}

function reportCapabilityIndex(input: CheckInput, kit: Kit, capabilityRoot: string, kinds: SchemaKinds, report: Report): void {
  const { graph } = input;
  const index = graph.files.get(`${capabilityRoot}/index.ts`);
  if (!index) return;
  const wanted: Record<string, string> = { Entities: `${camel(kinds.name)}Entities` };
  const exported = collectIndexExports(kit, capabilityRoot, index, wanted, report);
  for (const [kind, has] of [['Entities', kinds.entities], ['Migrations', kinds.migrations]] as const) {
    if (has && wanted[kind] && !exported.has(wanted[kind])) report(index, index.sourceFile, `${capabilityRoot}/index.ts must export ${wanted[kind]}, the ${kind.toLowerCase()} of the capability; apps concatenate them per connection into DatabaseModule.register.`, { capability: kinds.name, expected: wanted[kind] });
  }
}

function reportCapabilityIndexes(input: CheckInput, kit: Kit, found: Found, report: Report): void {
  // The owner's index exports `<c>Entities` and `<c>Migrations`, the only persistence names.
  for (const [capabilityRoot, kinds] of found) reportCapabilityIndex(input, kit, capabilityRoot, kinds, report);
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
  reportMigrationPaths(tree, persistenceOf, plain);
  const found: Found = new Map(); // capability root -> {name, entities, migrations}
  const counts = inspectSchemaFiles(input, kit, persistenceOf, found, report);
  const { registered, registrations } = collectRegistrations({ kit, graph, persistenceOf });
  reportRegistrationSites(registered, connections, resolver, report);
  reportFoundCapabilities(input, kit, found, registered, connections, plain, report);
  reportCapabilityIndexes(input, kit, found, report);
  reportEngineOwned(input, kit, plain);
  return { violations, coverage: { status: 'checked', entities: counts.entities, migrations: counts.migrations, capabilities: found.size, connections: connections.size, registrations } };
}
