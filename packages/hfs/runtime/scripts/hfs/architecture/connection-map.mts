import fs from 'node:fs';
import path from 'node:path';
import { machineKit } from './machine-ast.mjs';
import { locateDeclaration } from '../slots.mjs';
import { type DatabaseScope } from '../databases.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { unitFolders } from '../../lib/unit-folders.mjs';
import type { CallExpression, Declaration, Expression, Node, PropertyAccessExpression, Statement, TypeChecker, VariableStatement } from 'typescript';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, CheckInput, GraphFile, HfsGraph } from './hfs-graph.mjs';
import type { ImportBinding, MachineKit } from './machine-ast.mjs';

/** One database hfs.json `databases` declares (name, schema, apps, and the names derived from it). */
type DeclaredDatabase = DatabaseScope;

type Report = (rel: string, message: string, extra?: Record<string, unknown>) => void;

/** What the whole-map checks share. */
interface MapState {
  config: ArchitectureConfig;
  graph: HfsGraph;
  kit: MachineKit;
  ts: TypeScriptApi;
  declared: readonly DeclaredDatabase[];
  byName: Map<string, DeclaredDatabase>;
  violations: ArchitectureViolation[];
  report: Report;
}

/** The map state plus what the per-file walk adds. */
interface WalkState extends MapState {
  slotIs: (file: GraphFile, id: string) => boolean;
}

/** What one `<receiver>.register(...)` argument walk reads. */
interface RegistrationScope {
  ts: TypeScriptApi;
  kit: MachineKit;
  checker: TypeChecker;
  byName: Map<string, DeclaredDatabase>;
  passed: Map<string, number>;
  root: GraphFile;
  app: { name: string };
  report: Report;
}

/** The resolved database of one declared database in one stack env. */
interface StackDatabase {
  url: string;
  schema: string;
  triple: string;
}

/**
 * `be-connection-duplicate` `connection-map` (BE_CONNECTION_DUPLICATE), folding RED01 and RED02. One database is one name, one `InjectEntityManagerOf("<name>")`
 * injector, one config; the databases of `hfs.json`, the one injector file, the injections, the database module registration of every app
 * and the env of every stack correspond one to one.
 *
 *   - `src/modules/platform/database/database.decorators.ts` exports `InjectEntityManagerOf` and `entityManagerToken`, the one injector of
 *     an entity manager and the token the database module provides it under; `database.config.ts` exists, reads `<PREFIX>_DB_SCHEMA` and
 *     only keys of the prefix of a declared database (`<NAME>_DB_URL` and its three siblings);
 *   - a per-database file (`<name>.connection.ts`, `<name>.decorators.ts`, `<name>.config.ts`) is the retired shape and is refused;
 *   - `getEntityManagerToken(` and `InjectEntityManager(` (from @nestjs/typeorm) are called only in database.decorators.ts, the cli app and the
 *     test fixtures; the DataSource forms only in platform/database, the cli app and the test fixtures; an exported
 *     `Inject*EntityManager*` other than `InjectEntityManagerOf` of database.decorators.ts (a capability-specific injector, a duplicate) is refused;
 *   - the argument of `InjectEntityManagerOf(` and `entityManagerToken(` is resolved through the checker to a name that hfs.json declares;
 *   - inside one app every database is passed to the platform/database module registration once;
 *   - in every `.starcistacks/<env>/<stack>/runtime/env` two databases whose `<PREFIX>_DB_URL` (without credentials) and `<PREFIX>_DB_SCHEMA` resolve to
 *     the same pair are one database declared twice (two databases share a server only as distinct schemas).
 */
export const CONNECTION_RULE_IDS = ['BE_CONNECTION_DUPLICATE'];

const RULE = 'BE_CONNECTION_DUPLICATE';
export const DATABASE_DIR = 'src/modules/platform/database';
/** The one injector file of the platform database capability. */
export const DECORATORS_FILE = `${DATABASE_DIR}/database.decorators.ts`;
const CONFIG_FILE = `${DATABASE_DIR}/database.config.ts`;
const TYPEORM = '@nestjs/typeorm';
const INJECTOR = 'InjectEntityManagerOf';
const TOKEN = 'entityManagerToken';
const MANAGER_CALLS = new Set(['getEntityManagerToken', 'InjectEntityManager']);
const SOURCE_CALLS = new Set(['getDataSourceToken', 'InjectDataSource']);
const ENV_KEY = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/u;
const INJECTOR_NAME = /^Inject[A-Za-z0-9]*EntityManager[A-Za-z0-9]*$/u;
const RETIRED_FILE = /^(.+)\.(connection|decorators|config)\.ts$/u;

/** The databases hfs.json `databases` declares, as the be side view carries them. */
export const declaredDatabases = (config: ArchitectureConfig): readonly DeclaredDatabase[] => config.hfs.repo.databases ?? [];

const exportedInjectorName = (ts: TypeScriptApi, kit: MachineKit, node: Node): string | null => {
  const statement: Node | undefined = node.parent?.parent;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && statement && ts.isVariableStatement(statement) && kit.isExported(statement)) return node.name.text;
  if (ts.isFunctionDeclaration(node) && kit.isExported(node) && node.name) return node.name.text;
  return null;
};

const ENV_ASSIGNMENT = /^(?:export\s+)?([A-Za-z_]\w*)\s*=/u;
const LINE_BREAK = /[\n\r\u2028\u2029]/u;

// One `KEY=value` line: a value holding a line break after its first character is not an assignment.
function parseEnvLine(raw: string): [string, string] | null {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return null;
  const match = ENV_ASSIGNMENT.exec(line);
  if (!match) return null;
  const key = match[1];
  if (key === undefined) return null;
  let value = line.slice(match[0].length).trim();
  if (LINE_BREAK.test(value)) return null;
  if (/^(['"]).*\1$/u.test(value)) value = value.slice(1, -1);
  return [key, value.trim()];
}

function readEnvFile(file: string, merged: Map<string, string>): void {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const raw of text.split(/\r?\n/u)) {
    const parsed = parseEnvLine(raw);
    if (parsed) merged.set(parsed[0], parsed[1]);
  }
}

function readEnvFiles(target: string): Map<string, string> | null {
  const merged = new Map<string, string>();
  let stat: fs.Stats;
  try { stat = fs.statSync(target); } catch { return null; }
  if (stat.isFile()) readEnvFile(target, merged);
  else for (const entry of fs.readdirSync(target, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isFile() && !entry.name.toLowerCase().endsWith('.md')) readEnvFile(path.join(target, entry.name), merged);
  }
  return merged;
}

const exportsVariable = (ts: TypeScriptApi, kit: MachineKit, item: Statement, name: string): item is VariableStatement => ts.isVariableStatement(item) && kit.isExported(item as unknown as Declaration)
  && item.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === name);

const exportsName = (ts: TypeScriptApi, kit: MachineKit, file: GraphFile | null | undefined, name: string): boolean => Boolean(file?.sourceFile.statements.some(item => exportsVariable(ts, kit, item, name)
  || (ts.isFunctionDeclaration(item) && kit.isExported(item) && item.name?.text === name)));

/** The injector file exports the one injector and its token. */
const checkInjectorFile = (kit: MachineKit, ts: TypeScriptApi, report: Report): void => {
  const decorators = kit.graphFile(DECORATORS_FILE);
  for (const name of [INJECTOR, TOKEN]) {
    if (!exportsName(ts, kit, decorators, name)) report(DECORATORS_FILE, `The platform database capability needs ${DECORATORS_FILE} exporting ${name}${name === INJECTOR ? ', the one injector of the shared EntityManager of a named database' : ', the token the database module provides that EntityManager under'}.`);
  }
};

const isProcessEnvAccess = (ts: TypeScriptApi, node: Node): node is PropertyAccessExpression => ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'env'
  && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'process';

const configEnvKey = (ts: TypeScriptApi, node: Node): string | null => {
  if (ts.isStringLiteralLike(node) && ENV_KEY.test(node.text)) return node.text;
  if (isProcessEnvAccess(ts, node) && ENV_KEY.test(node.name.text)) return node.name.text;
  return null;
};

const checkConfigFile = (declared: readonly DeclaredDatabase[], kit: MachineKit, ts: TypeScriptApi, report: Report): void => {
  const configFile = kit.graphFile(CONFIG_FILE);
  if (!configFile) {
    report(CONFIG_FILE, `The platform database capability needs ${CONFIG_FILE}, the one place the <NAME>_DB_* keys of every declared database are read (parseDatabaseConfig).`);
    return;
  }
  const prefixes = declared.map(database => `${database.prefix}_DB`);
  kit.walk(configFile.sourceFile, node => {
    const key = configEnvKey(ts, node);
    if (key === null) return true;
    if (!prefixes.some(prefix => key.startsWith(`${prefix}_`))) {
      report(CONFIG_FILE, `${CONFIG_FILE} reads ${key}; its environment keys all start with the prefix of a declared database (${prefixes.map(prefix => `${prefix}_`).join(', ') || 'none declared'}), so a key of another prefix would point a database at another one.`, kit.at(CONFIG_FILE, configFile.sourceFile, node));
    }
    return false;
  });
  if (!configFile.sourceFile.text.includes('_SCHEMA')) report(CONFIG_FILE, `${CONFIG_FILE} must read <PREFIX>_DB_SCHEMA and hand it to the connection: every declared database names the schema it lives in (hfs.json databases.<name>.schema), and moving it to a server of its own is then an env change only.`);
};

/** A per-database file of the retired shape. */
const reportRetiredFiles = (databaseFiles: GraphFile[], report: Report): void => {
  for (const file of databaseFiles) {
    const match = RETIRED_FILE.exec(path.posix.basename(file.rel));
    const name = match?.[1];
    if (match && name !== undefined && path.posix.dirname(file.rel) === DATABASE_DIR && name !== 'database') {
      report(file.rel, `${file.rel} is a per-database file (${name}.${match[2]}.ts); a database is named in hfs.json \`databases\` and reached through the one InjectEntityManagerOf("${name}") of database.decorators.ts, configured by database.config.ts. Delete the file.`, { connection: name });
    }
  }
};

const inspectNamedCall = (file: GraphFile, checker: TypeChecker, node: CallExpression, state: WalkState): void => {
  const { kit, byName, report } = state;
  const callee = state.ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
  const target = kit.declarationsOf(checker, callee).find(declaration => kit.graphPath(declaration) === DECORATORS_FILE);
  const called = state.ts.isIdentifier(callee) ? callee.text : null;
  if (!target || (called !== INJECTOR && called !== TOKEN)) return;
  const value = kit.stringValue(checker, node.arguments[0]);
  if (value === null || !byName.has(value)) {
    const named = value === null ? 'a database that cannot be resolved to a string' : `database ${value}, which hfs.json does not declare`;
    report(file.rel, `${called}() names ${named}; only the declared databases (${[...byName.keys()].sort(byCodeUnit).join(', ') || 'none'}) have an entity manager.`, kit.at(file.rel, file.sourceFile, node));
  }
};

const inspectDataSourceCall = (file: GraphFile, node: Node, binding: ImportBinding, state: WalkState): void => {
  const allowed = file.rel.startsWith(`${DATABASE_DIR}/`) || state.slotIs(file, 'be.app.cli') || state.slotIs(file, 'be.cli') || state.slotIs(file, 'be.tests.fixtures');
  if (!allowed) state.report(file.rel, `${binding.name}() reaches the DataSource outside platform/database and the cli; inject the shared EntityManager with InjectEntityManagerOf("<database>") instead.`, state.kit.at(file.rel, file.sourceFile, node));
};

const inspectRawManagerCall = (file: GraphFile, node: Node, binding: ImportBinding, state: WalkState): void => {
  const allowed = file.rel === DECORATORS_FILE || state.slotIs(file, 'be.app.cli') || state.slotIs(file, 'be.cli') || state.slotIs(file, 'be.tests.fixtures');
  if (!allowed) state.report(file.rel, `${binding.name}() is a second door to a database; it is written in ${DECORATORS_FILE}, the cli app and the test fixtures, and nowhere else. Inject the shared manager with InjectEntityManagerOf("<database>").`, state.kit.at(file.rel, file.sourceFile, node));
};

const inspectTypeormCall = (file: GraphFile, checker: TypeChecker, node: CallExpression, state: WalkState): void => {
  const binding = state.kit.importBinding(checker, node.expression);
  if (binding?.module === TYPEORM && MANAGER_CALLS.has(binding.name)) inspectRawManagerCall(file, node, binding, state);
  else if (binding?.module === TYPEORM && SOURCE_CALLS.has(binding.name)) inspectDataSourceCall(file, node, binding, state);
  else inspectNamedCall(file, checker, node, state);
};

const inspectInjectorExport = (file: GraphFile, node: Node, state: WalkState): void => {
  const { ts, kit, report } = state;
  const exportedName = exportedInjectorName(ts, kit, node);
  if (!exportedName || !INJECTOR_NAME.test(exportedName)) return;
  if (exportedName !== INJECTOR || file.rel !== DECORATORS_FILE) {
    report(file.rel, `${exportedName} is exported here, but the only injector of an entity manager is ${INJECTOR}("<database>") in ${DECORATORS_FILE}; a capability-specific injector or an alias is a second door to the same database.`, kit.at(file.rel, file.sourceFile, node));
  }
};

const inspectManagerNode = (file: GraphFile, checker: TypeChecker, node: Node, state: WalkState): boolean => {
  if (state.ts.isCallExpression(node)) inspectTypeormCall(file, checker, node, state);
  inspectInjectorExport(file, node, state);
  return true;
};

const checkManagerCalls = (graph: HfsGraph, state: MapState): void => {
  const walkState: WalkState = { ...state, slotIs: (file: GraphFile, id: string) => file.slot === id };
  for (const file of graph.files.values()) {
    const checker = state.kit.checkerOf(file.sourceFile);
    state.kit.walk(file.sourceFile, node => inspectManagerNode(file, checker, node, walkState));
  }
};

/** The receiver of a `<receiver>.register(...)` call that `node` is, or null. */
const registerReceiver = (ts: TypeScriptApi, node: Node): Expression | null => {
  if (!ts.isCallExpression(node)) return null;
  const callee = node.expression;
  return ts.isPropertyAccessExpression(callee) && callee.name.text === 'register' ? callee.expression : null;
};

const isPropertyName = (ts: TypeScriptApi, node: Node): boolean => {
  const parent: Node | undefined = node.parent;
  if (!parent) return false;
  return (ts.isPropertyAssignment(parent) || ts.isPropertyAccessExpression(parent)) && parent.name === node;
};

const passDatabases = (argument: Node, scope: RegistrationScope): void => {
  const { ts, kit, checker, byName, passed, root, app, report } = scope;
  kit.walk(argument, inner => {
    if (isPropertyName(ts, inner)) return true;
    if (!(ts.isIdentifier(inner) || ts.isStringLiteralLike(inner) || ts.isPropertyAccessExpression(inner))) return true;
    const value = kit.stringValue(checker, inner);
    if (value === null || !byName.has(value)) return true;
    passed.set(value, (passed.get(value) ?? 0) + 1);
    if ((passed.get(value) ?? 0) > 1) report(root.rel, `App ${app.name} passes database ${value} to the database module registration more than once; one database is registered once per app.`, { ...kit.at(root.rel, root.sourceFile, inner), connection: value, app: app.name });
    return false;
  });
};

const checkAppRegistrations = (config: ArchitectureConfig, kit: MachineKit, ts: TypeScriptApi, byName: Map<string, DeclaredDatabase>, report: Report): number => {
  let registrations = 0;
  for (const app of config.apps) {
    // The root and its composition groups (compose/<area>.ts) are one composition: a connection is passed once across them.
    const passed = new Map<string, number>();
    for (const root of kit.appCompositionFiles(app.name)) {
      const checker = kit.checkerOf(root.sourceFile);
      const scope: RegistrationScope = { ts, kit, checker, byName, passed, root, app, report };
      kit.walk(root.sourceFile, node => {
        const receiver = registerReceiver(ts, node);
        if (!receiver || !ts.isCallExpression(node)) return;
        const owner = kit.declarationsOf(checker, receiver).map(kit.ownerOfDeclaration).find(Boolean);
        if (owner?.tier !== 'platform' || owner.name !== 'database') return;
        registrations += 1;
        for (const argument of node.arguments) passDatabases(argument, scope);
      });
    }
  }
  return registrations;
};

/** The unit folders `.starcistacks/<env>/<stack>/` (scripts/lib/unit-folders.mts), sorted. */
const listStackEnvs = (stacksRoot: string): string[] => unitFolders(stacksRoot).sort(byCodeUnit);

// The resolved URL (without its credentials) and schema of one declared database in one stack env, or null while its URL is unset.
const resolveStackDatabase = (database: DeclaredDatabase, values: Map<string, string>): StackDatabase | null => {
  const raw = values.get(database.keys.url);
  if (!raw) return null;
  let url = raw;
  try { const parsed = new URL(raw); parsed.username = ''; parsed.password = ''; url = parsed.toString().toLowerCase(); } catch { url = raw.toLowerCase(); }
  const schema = values.get(database.keys.schema) ?? '';
  return { url, schema, triple: `${url}|${schema}` };
};

// True when the env resolves at least one database; false when it is skipped.
const checkStackEnv = (config: ArchitectureConfig, declared: readonly DeclaredDatabase[], report: Report, stacksRoot: string, env: string): boolean => {
  // Relative to the side folder the machine judges (`../.starcistacks/...` for a side): the app-relative path once the side is prefixed.
  const rel = path.relative(config.root, path.join(stacksRoot, env, 'runtime', 'env')).split(path.sep).join('/');
  const values = readEnvFiles(path.join(stacksRoot, env, 'runtime', 'env'));
  if (!values || values.size === 0) return false;
  const seen = new Map<string, string>(); // url|schema -> database name
  let resolved = 0;
  for (const database of declared) {
    const found = resolveStackDatabase(database, values);
    if (!found) continue;
    resolved += 1;
    const clash = seen.get(found.triple);
    if (clash) report(rel, `Databases ${clash} and ${database.name} resolve to the same database (${found.url}, schema ${found.schema || '(none)'}) in stack ${env}; two databases share a server only as distinct schemas (a different ${database.keys.schema}), otherwise one database is declared twice.`, { connection: database.name, env });
    else seen.set(found.triple, database.name);
  }
  return resolved > 0;
};

const checkStackDatabases = (config: ArchitectureConfig, declared: readonly DeclaredDatabase[], report: Report): { stacksChecked: number; stacksSkipped: number } => {
  let stacksChecked = 0;
  let stacksSkipped = 0;
  // .starcistacks sits at the app root: the side folder the machine judges reads its app's tree (locateDeclaration).
  const stacksRoot = path.join(locateDeclaration(config.root).appRoot, '.starcistacks');
  for (const env of listStackEnvs(stacksRoot)) {
    if (checkStackEnv(config, declared, report, stacksRoot, env)) stacksChecked += 1; else stacksSkipped += 1;
  }
  return { stacksChecked, stacksSkipped };
};

export function checkConnectionMap(input: CheckInput) {
  const { config, graph } = input;
  const kit = machineKit(input);
  const { ts } = kit;
  const declared = declaredDatabases(config);
  const byName = new Map(declared.map((database): [string, DeclaredDatabase] => [database.name, database]));
  const violations: ArchitectureViolation[] = [];
  const report: Report = (rel, message, extra = {}) => { violations.push({ ruleId: RULE, path: rel, message, ...extra }); };
  const databaseFiles = [...graph.files.values()].filter(file => file.rel.startsWith(`${DATABASE_DIR}/`));
  const state: MapState = { config, graph, kit, ts, declared, byName, violations, report };
  if (declared.length > 0) {
    checkInjectorFile(kit, ts, report);
    checkConfigFile(declared, kit, ts, report);
  }
  reportRetiredFiles(databaseFiles, report);
  checkManagerCalls(graph, state);
  const registrations = checkAppRegistrations(config, kit, ts, byName, report);
  const { stacksChecked, stacksSkipped } = checkStackDatabases(config, declared, report);
  return { violations, coverage: { status: 'checked', databases: declared.length, registrations, stacksChecked, stacksSkipped } };
}
