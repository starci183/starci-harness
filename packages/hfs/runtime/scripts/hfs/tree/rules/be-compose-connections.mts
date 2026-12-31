// be-compose-connections.mts - one database is one name in hfs.json, one injector, one registration per app and one address per
// stack (BE_CONNECTION_DUPLICATE).
import fs from 'node:fs';
import path from 'node:path';
import { locateDeclaration } from '../../slots.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import { unitFolders } from '../../../lib/unit-folders.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import type { At, Value } from '../skeleton.mjs';
import { isDatabaseRegistration } from './be-compose-contexts.mjs';
import { afterAt, compositionOf, stringOf, walkFile, walkValue } from './be-compose-shared.mjs';

const RULE = 'BE_CONNECTION_DUPLICATE';
const DATABASE_DIR = 'src/modules/platform/database';
const DECORATORS_FILE = `${DATABASE_DIR}/database.decorators.ts`;
const CONFIG_FILE = `${DATABASE_DIR}/database.config.ts`;
const TYPEORM = '@nestjs/typeorm';
const INJECTOR = 'InjectEntityManagerOf';
const TOKEN = 'entityManagerToken';
const MANAGER_CALLS: ReadonlySet<string> = new Set(['getEntityManagerToken', 'InjectEntityManager']);
const SOURCE_CALLS: ReadonlySet<string> = new Set(['getDataSourceToken', 'InjectDataSource']);
const ENV_KEY = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/u;
const INJECTOR_NAME = /^Inject[A-Za-z0-9]*EntityManager[A-Za-z0-9]*$/u;
const RETIRED_FILE = /^(.+)\.(connection|decorators|config)\.ts$/u;
/** The slots that may hold a raw manager or DataSource besides the database capability. */
const RUNNER_SLOTS: ReadonlySet<string> = new Set(['be.app.cli', 'be.cli', 'be.tests.fixtures']);

type Databases = NonNullable<Judging['tree']['config']['hfs']['repo']['databases']>;

const exportsDeclared = (file: TreeFile | undefined, name: string): boolean => Boolean(file?.skeleton.declarations
  .some(item => (item.is === 'variable' || item.is === 'function') && item.exported !== undefined && item.name === name));

const judgeInjectorFile = ({ tree, report }: Judging): void => {
  const file = tree.files.get(DECORATORS_FILE);
  for (const name of [INJECTOR, TOKEN]) {
    if (!exportsDeclared(file, name)) report(RULE, DECORATORS_FILE, null, `The platform database capability needs ${DECORATORS_FILE} exporting ${name}${name === INJECTOR ? ', the one injector of the shared EntityManager of a named database' : ', the token the database module provides that EntityManager under'}.`);
  }
};

/** The keys the config file writes outside its functions. */
const judgeConfigFile = ({ tree, report }: Judging, databases: Databases): void => {
  const file = tree.files.get(CONFIG_FILE);
  if (!file) {
    report(RULE, CONFIG_FILE, null, `The platform database capability needs ${CONFIG_FILE}, the one place the <NAME>_DB_* keys of every declared database are read (parseDatabaseConfig).`);
    return;
  }
  const prefixes = databases.map(item => `${item.prefix}_DB`);
  walkFile(file.skeleton, (value) => {
    if (value.is === 'function') return false;
    const key = value.is === 'literal' && typeof value.value === 'string' ? value.value : value.is === 'name' && value.name.startsWith('process.env.') ? value.name.slice('process.env.'.length) : null;
    if (key === null || !ENV_KEY.test(key) || prefixes.some(prefix => key.startsWith(`${prefix}_`))) return true;
    report(RULE, CONFIG_FILE, value.at, `${CONFIG_FILE} reads ${key}; its environment keys all start with the prefix of a declared database (${prefixes.map(prefix => `${prefix}_`).join(', ') || 'none declared'}), so a key of another prefix would point a database at another one.`);
    return true;
  });
};

const judgeRetiredFiles = ({ tree, report }: Judging): void => {
  for (const rel of tree.files.keys()) {
    const match = path.posix.dirname(rel) === DATABASE_DIR ? RETIRED_FILE.exec(path.posix.basename(rel)) : null;
    const name = match?.[1];
    if (match && name !== undefined && name !== 'database') report(RULE, rel, null, `${rel} is a per-database file (${name}.${match[2] ?? ''}.ts); a database is named in hfs.json \`databases\` and reached through the one InjectEntityManagerOf("${name}") of database.decorators.ts, configured by database.config.ts. Delete the file.`);
  }
};

/** A call of a file, written as a value or as a decorator. */
interface Called { readonly name: string; readonly args: readonly Value[]; readonly at: At }

const callsOf = (file: TreeFile): Called[] => {
  const found: Called[] = [];
  walkFile(file.skeleton, (value) => {
    if (value.is === 'call' && value.of.is === 'name') found.push({ name: value.of.name, args: value.args, at: value.at });
  });
  for (const declaration of file.skeleton.declarations) {
    if (declaration.is !== 'class') continue;
    const { class: item } = declaration;
    for (const decorator of [...(item.decorators ?? []), ...item.members.flatMap(member => [...(member.decorators ?? []), ...(member.parameters ?? []).flatMap(parameter => parameter.decorators ?? [])])]) {
      found.push({ name: decorator.name, args: decorator.args ?? [], at: afterAt(decorator.at) });
    }
  }
  return found;
};

const judgeCalls = (judging: Judging, file: TreeFile, databases: Databases): void => {
  const { ask, report } = judging;
  const isRunner = file.slot !== null && RUNNER_SLOTS.has(file.slot);
  for (const call of callsOf(file)) {
    const origin = ask.origin(file.rel, call.name);
    if (!origin) continue;
    if (origin.module === TYPEORM && MANAGER_CALLS.has(origin.name)) {
      if (file.rel !== DECORATORS_FILE && !isRunner) report(RULE, file.rel, call.at, `${origin.name}() is a second door to a database; it is written in ${DECORATORS_FILE}, the cli app and the test fixtures, and nowhere else. Inject the shared manager with InjectEntityManagerOf("<database>").`);
    } else if (origin.module === TYPEORM && SOURCE_CALLS.has(origin.name)) {
      if (!file.rel.startsWith(`${DATABASE_DIR}/`) && !isRunner) report(RULE, file.rel, call.at, `${origin.name}() reaches the DataSource outside platform/database and the cli; inject the shared EntityManager with InjectEntityManagerOf("<database>") instead.`);
    } else if (origin.file === DECORATORS_FILE && (origin.name === INJECTOR || origin.name === TOKEN)) {
      const value = stringOf(judging, file.rel, call.args[0]);
      // The injector file forwards the name its own caller passes, which only the type of the parameter says.
      if (value === null ? file.rel === DECORATORS_FILE : databases.some(item => item.name === value)) continue;
      const named = value === null ? 'a database that cannot be resolved to a string' : `database ${value}, which hfs.json does not declare`;
      report(RULE, file.rel, call.at, `${origin.name}() names ${named}; only the declared databases (${databases.map(item => item.name).sort(byCodeUnit).join(', ') || 'none'}) have an entity manager.`);
    }
  }
};

const judgeInjectorExports = ({ report }: Judging, file: TreeFile): void => {
  for (const item of file.skeleton.declarations) {
    if ((item.is !== 'variable' && item.is !== 'function') || item.exported === undefined || !INJECTOR_NAME.test(item.name)) continue;
    if (item.name !== INJECTOR || file.rel !== DECORATORS_FILE) report(RULE, file.rel, item.at, `${item.name} is exported here, but the only injector of an entity manager is ${INJECTOR}("<database>") in ${DECORATORS_FILE}; a capability-specific injector or an alias is a second door to the same database.`);
  }
};

/** The root and its composition groups are one composition: a database is passed once across them. */
const judgeRegistrations = (judging: Judging, databases: Databases): void => {
  for (const app of judging.tree.config.apps) {
    const passed = new Set<string>();
    for (const rel of compositionOf(judging, app.name)) {
      const file = judging.tree.files.get(rel);
      if (!file) continue;
      walkFile(file.skeleton, (value) => {
        if (value.is !== 'call' || !isDatabaseRegistration(judging, rel, value)) return;
        for (const argument of value.args) {
          walkValue(argument, (inner) => {
            if (inner.is !== 'literal' && inner.is !== 'name') return;
            const name = stringOf(judging, rel, inner);
            if (name === null || !databases.some(item => item.name === name)) return;
            if (passed.has(name)) judging.report(RULE, compositionOf(judging, app.name)[0] ?? rel, inner.at, `App ${app.name} passes database ${name} to the database module registration more than once; one database is registered once per app.`);
            passed.add(name);
          });
        }
      });
    }
  }
};

const ENV_ASSIGNMENT = /^(?:export\s+)?([A-Za-z_]\w*)\s*=/u;
const LINE_BREAK = /[\n\r\u2028\u2029]/u;

/** One `KEY=value` line; a value holding a line break is not an assignment. */
const envLine = (raw: string): [string, string] | null => {
  const line = raw.trim();
  const match = !line || line.startsWith('#') ? null : ENV_ASSIGNMENT.exec(line);
  if (!match || match[1] === undefined) return null;
  let value = line.slice(match[0].length).trim();
  if (LINE_BREAK.test(value)) return null;
  if (/^(['"]).*\1$/u.test(value)) value = value.slice(1, -1);
  return [match[1], value.trim()];
};

const readEnv = (target: string): Map<string, string> | null => {
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) return null;
  const files = stat.isFile() ? [target] : fs.readdirSync(target, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .filter(entry => entry.isFile() && !entry.name.toLowerCase().endsWith('.md')).map(entry => path.join(target, entry.name));
  return new Map(files.flatMap(file => fs.readFileSync(file, 'utf8').split(/\r?\n/u).flatMap((raw) => {
    const found = envLine(raw);
    return found ? [found] : [];
  })));
};

/** The URL without its credentials, so two databases on one server are told apart by their schema alone. */
const addressOf = (raw: string): string => {
  if (!URL.canParse(raw)) return raw.toLowerCase();
  const parsed = new URL(raw);
  parsed.username = '';
  parsed.password = '';
  return parsed.toString().toLowerCase();
};

const judgeStacks = ({ tree, report }: Judging, databases: Databases): void => {
  const { root } = tree.config;
  const stacks = path.join(locateDeclaration(root).appRoot, '.starcistacks');
  for (const env of unitFolders(stacks).sort(byCodeUnit)) {
    const folder = path.join(stacks, env, 'runtime', 'env');
    const rel = path.relative(root, folder).split(path.sep).join('/');
    const values = readEnv(folder);
    const seen = new Map<string, string>();
    for (const database of databases) {
      const raw = values?.get(database.keys.url);
      if (!raw) continue;
      const url = addressOf(raw);
      const schema = values?.get(database.keys.schema) ?? '';
      const clash = seen.get(`${url}|${schema}`);
      if (clash) report(RULE, rel, null, `Databases ${clash} and ${database.name} resolve to the same database (${url}, schema ${schema || '(none)'}) in stack ${env}; two databases share a server only as distinct schemas (a different ${database.keys.schema}), otherwise one database is declared twice.`);
      else seen.set(`${url}|${schema}`, database.name);
    }
  }
};

export const COMPOSE_CONNECTION_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge(judging) {
    const databases: Databases = judging.tree.config.hfs.repo.databases ?? [];
    if (databases.length > 0) {
      judgeInjectorFile(judging);
      judgeConfigFile(judging, databases);
    }
    judgeRetiredFiles(judging);
    for (const file of judging.tree.files.values()) {
      judgeCalls(judging, file, databases);
      judgeInjectorExports(judging, file);
    }
    judgeRegistrations(judging, databases);
    judgeStacks(judging, databases);
  },
}];

