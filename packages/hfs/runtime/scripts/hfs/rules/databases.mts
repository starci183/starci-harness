// databases.mts - R454: the databases an app declares by name (hfs.json `databases`, databases.mts, contexts/code/be/persistence.md BE-PERSISTENCE-27) agree
// with its tree and its environments, each way:
//   DB_DATABASES_MISSING      the project declares a be side and keeps a database (it tracks db/ or hfs.json declares `db`), but hfs.json has no `databases`;
//                             there is no default database: the app names each one;
//   DB_MIGRATIONS_LAYOUT      a migration (or an archive or pending file) sits outside `db/migrations/<name>/` of a declared database: directly in
//                             db/migrations/, or under a folder no `databases` entry names;
//   DB_MIGRATIONS_MISSING     a declared database tracks no migration under db/migrations/<name>/;
//   DB_ENV_KEY_MISSING        an app a database lists does not declare one of `<N>_DB_URL`, `<N>_DB_SCHEMA`, `<N>_DB_POOL_MAX` and `<N>_DB_ACQUIRE_TIMEOUT` in
//                             the environment declarations of an environment that declares the app (its stack process env and files, its database block's URL
//                             key, its compose service environment; `<KEY>_FILE` declares `<KEY>`);
//   DB_ENV_KEY_UNDOCUMENTED   the KEYS.md of an environment does not name one of those keys;
//   DB_LEGACY_PRIMARY         a PRIMARY_DB_* key: the special `primary` database is gone, every database is named in `databases`.
// Read from the tracked tree of the app root; nothing is started.
import { parseYaml } from '../../../engine/yaml.mjs';
import { isPlainObject } from '../../../engine/plain-object.mjs';
import { DATABASES_MIGRATIONS, DATABASES_PENDING, databaseKeyList, type DatabaseScope } from '../databases.mjs';
import { found, readJson, readText } from './read.mjs';
import type { Finding, Parsed, Repo } from './rule-types.mjs';

export const DB_DATABASES_MISSING = 'DB_DATABASES_MISSING';
export const DB_MIGRATIONS_LAYOUT = 'DB_MIGRATIONS_LAYOUT';
export const DB_MIGRATIONS_MISSING = 'DB_MIGRATIONS_MISSING';
export const DB_ENV_KEY_MISSING = 'DB_ENV_KEY_MISSING';
export const DB_ENV_KEY_UNDOCUMENTED = 'DB_ENV_KEY_UNDOCUMENTED';
export const DB_LEGACY_PRIMARY = 'DB_LEGACY_PRIMARY';

const RULE = 'contexts/code/be/persistence.md BE-PERSISTENCE-27';
const STACKS = '.starcistacks/application-stacks.yaml';
const ROSTER = /^\.starcistacks\/([^/]+)\/runtime\/env\/KEYS\.md$/u;
const ROSTER_KEY = /`([A-Za-z_]\w*)`/gu;
const LEGACY = /\bPRIMARY_DB_[A-Z_]+/u;
const EXAMPLE = '"databases": { "core": { "schema": "public", "apps": ["api"] } }';

/** The `_FILE` twin of a key declares the key (a secret read from a file). */
const stripFile = (key: string): string => key.replace(/_FILE$/u, '');

/** The keys one app declares in one environment, or null when the environment does not declare the app at all. */
interface AppEnv { readonly keys: ReadonlySet<string> }

function addKeys(into: Set<string>, value: Parsed): void {
  if (isPlainObject(value)) for (const key of Object.keys(value)) into.add(stripFile(key));
  else if (Array.isArray(value)) for (const entry of value as unknown[]) if (typeof entry === 'string') into.add(stripFile(entry.split('=')[0] as string));
}

/** The stack process and database blocks of environment `env` in application-stacks.yaml: per process name its env and files, plus the URL keys the stack hands every process. */
function stackDeclarations(stacks: Parsed, env: string): { processes: Map<string, Set<string>>; shared: Set<string> } {
  const processes = new Map<string, Set<string>>();
  const shared = new Set<string>();
  const local = stacks?.environments?.[env]?.local;
  if (!isPlainObject(local)) return { processes, shared };
  if (isPlainObject(local.database) && typeof local.database.urlEnv === 'string') shared.add(local.database.urlEnv);
  if (Array.isArray(local.databases)) for (const entry of local.databases) if (isPlainObject(entry) && typeof entry.urlEnv === 'string') shared.add(entry.urlEnv);
  if (Array.isArray(local.processes)) {
    for (const process of local.processes) {
      if (!isPlainObject(process) || typeof process.name !== 'string') continue;
      const keys = processes.get(process.name) ?? new Set<string>();
      addKeys(keys, process.env);
      addKeys(keys, process.files);
      processes.set(process.name, keys);
    }
  }
  return { processes, shared };
}

/** The keys of every compose service of environment `env` (every tracked yaml under .starcistacks/<env>/infra/), by service name. */
function composeDeclarations(repoRoot: string, files: readonly string[], env: string): Map<string, Set<string>> {
  const services = new Map<string, Set<string>>();
  const prefix = `.starcistacks/${env}/infra/`;
  for (const file of files) {
    if (!file.startsWith(prefix) || !/\.ya?ml$/u.test(file)) continue;
    const text = readText(repoRoot, file);
    if (text === null) continue;
    let doc: Parsed;
    try { doc = parseYaml(text); } catch { continue; }
    if (!isPlainObject(doc?.services)) continue;
    for (const [name, service] of Object.entries(doc.services as Record<string, Parsed>)) {
      if (!isPlainObject(service)) continue;
      const keys = services.get(name) ?? new Set<string>();
      addKeys(keys, service.environment);
      services.set(name, keys);
    }
  }
  return services;
}

/** What environment `env` declares for `app`: its process (stack) and service (compose) keys merged, the URL keys the stack hands to every process included; null when it declares the app nowhere. */
function appEnvironment(env: string, app: string, stacks: Parsed, compose: Map<string, Set<string>>): AppEnv | null {
  const { processes, shared } = stackDeclarations(stacks, env);
  const process = processes.get(app);
  const service = compose.get(app);
  if (process === undefined && service === undefined) return null;
  return { keys: new Set([...(process ?? []), ...(service ?? []), ...(process === undefined ? [] : shared)]) };
}

/** HFS finding: a project that keeps a database declares none by name. */
function missingFindings(repoRoot: string, files: readonly string[], repo: Repo): Finding[] {
  if ((repo.databases as readonly DatabaseScope[] | undefined)?.length) return [];
  const sides = (repo.declaredSides as readonly string[] | undefined) ?? [];
  if (!sides.includes('be')) return [];
  const hfs = readJson(repoRoot, 'hfs.json') as Record<string, unknown> | null;
  const keepsDatabase = files.some((file) => file.startsWith('db/')) || (hfs !== null && hfs.db !== undefined);
  if (!keepsDatabase) return [];
  return [found(DB_DATABASES_MISSING, 'hfs.json', `hfs.json declares the be side and the app keeps a database (db/), but it has no \`databases\`: an app names every database it connects to, there is no default one; add ${EXAMPLE} (name = the folder db/migrations/<name>/ and the prefix of <NAME>_DB_URL, <NAME>_DB_SCHEMA, <NAME>_DB_POOL_MAX, <NAME>_DB_ACQUIRE_TIMEOUT), then move db/migrations/*.sql into db/migrations/<name>/ (${RULE})`)];
}

/** DB_MIGRATIONS_LAYOUT and DB_MIGRATIONS_MISSING: every migration sits under a declared database's folder, and each database has some. */
function layoutFindings(files: readonly string[], databases: readonly DatabaseScope[]): Finding[] {
  const names = new Set(databases.map((database) => database.name));
  const findings: Finding[] = [];
  for (const file of files) {
    const match = new RegExp(`^(${DATABASES_MIGRATIONS}|${DATABASES_PENDING})/(.+)$`, 'u').exec(file);
    if (match === null || !file.endsWith('.sql')) continue;
    const [folder, rest] = [match[1] as string, match[2] as string];
    const head = rest.includes('/') ? rest.slice(0, rest.indexOf('/')) : null;
    if (head !== null && names.has(head)) continue;
    const where = head === null ? `directly in ${folder}/` : `under ${folder}/${head}/, which no \`databases\` entry names`;
    findings.push(found(DB_MIGRATIONS_LAYOUT, file, `${file} sits ${where}: a migration lives in ${folder}/<name>/ of a database hfs.json \`databases\` declares (${[...names].join(', ') || 'none declared'}); move it there, or declare the database (${RULE})`, { file }));
  }
  for (const database of databases) {
    if (!files.some((file) => file.startsWith(`${database.migrationsDir}/`) && file.endsWith('.sql') && !file.startsWith(`${database.archiveDir}/`))) {
      findings.push(found(DB_MIGRATIONS_MISSING, database.migrationsDir, `hfs.json declares the database ${database.name}, but ${database.migrationsDir}/ tracks no migration: add its <timestamp14>_<name>.sql files there, or remove ${database.name} from \`databases\` (${RULE})`, { database: database.name }));
    }
  }
  return findings;
}

/** The environments that keep a KEYS.md roster, with its text. */
function rosters(repoRoot: string, files: readonly string[]): Map<string, { file: string; keys: Set<string> }> {
  const out = new Map<string, { file: string; keys: Set<string> }>();
  for (const file of files) {
    const match = ROSTER.exec(file);
    if (match === null) continue;
    const text = readText(repoRoot, file) ?? '';
    out.set(match[1] as string, { file, keys: new Set([...text.matchAll(ROSTER_KEY)].map((entry) => stripFile(entry[1] as string))) });
  }
  return out;
}

/** DB_ENV_KEY_MISSING and DB_ENV_KEY_UNDOCUMENTED: the four keys of each database in each listed app's environment declarations and in KEYS.md. */
function envFindings(repoRoot: string, files: readonly string[], databases: readonly DatabaseScope[]): Finding[] {
  const stacksText = files.includes(STACKS) ? readText(repoRoot, STACKS) : null;
  let stacks: Parsed = null;
  if (stacksText !== null) { try { stacks = parseYaml(stacksText); } catch { stacks = null; } }
  const findings: Finding[] = [];
  for (const [env, roster] of rosters(repoRoot, files)) {
    const compose = composeDeclarations(repoRoot, files, env);
    for (const database of databases) {
      for (const key of databaseKeyList(database)) {
        if (!roster.keys.has(key)) findings.push(found(DB_ENV_KEY_UNDOCUMENTED, roster.file, `${roster.file} does not name ${key}, a key of the database ${database.name}: list \`${key}\` in the roster (every database has ${database.keys.url}, ${database.keys.schema}, ${database.keys.poolMax} and ${database.keys.acquireTimeout}) (${RULE})`, { database: database.name, env, key }));
      }
      for (const app of database.apps) {
        const declared = appEnvironment(env, app, stacks, compose);
        if (declared === null) continue;
        for (const key of databaseKeyList(database)) {
          if (declared.keys.has(key)) continue;
          findings.push(found(DB_ENV_KEY_MISSING, `.starcistacks/${env}/`, `the ${env} environment declares the app ${app}, but not ${key}, a key of the database ${database.name} it connects to: declare it in the app's env declarations of ${env} (its stack process env or files, or its compose service environment; \`${key}_FILE\` for a secret) (${RULE})`, { database: database.name, env, app, key }));
        }
      }
    }
  }
  return findings;
}

/** DB_LEGACY_PRIMARY: PRIMARY_DB_* keys left in the rosters, the stack declaration, the compose files or hfs.json. */
function legacyFindings(repoRoot: string, files: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  const candidates = files.filter((file) => ROSTER.test(file) || file === STACKS || file === 'hfs.json' || (file.startsWith('.starcistacks/') && /\/infra\/.+\.ya?ml$/u.test(file)));
  for (const file of candidates) {
    const text = readText(repoRoot, file);
    const hit = text === null ? null : LEGACY.exec(text);
    if (hit !== null) findings.push(found(DB_LEGACY_PRIMARY, file, `${file} names ${hit[0]}: the special \`primary\` database is gone; declare the database by name in hfs.json \`databases\` and use <NAME>_DB_URL, <NAME>_DB_SCHEMA, <NAME>_DB_POOL_MAX and <NAME>_DB_ACQUIRE_TIMEOUT (for the database called core: CORE_DB_*) (${RULE})`, { key: hit[0] }));
  }
  return findings;
}

/** The findings of R454 over the tracked tree `files` (app-relative, every tracked path) of the app root. */
export function databasesFindings({ repoRoot, files, repo }: { repoRoot: string; files: readonly string[]; repo: Repo }): Finding[] {
  const databases = (repo.databases as readonly DatabaseScope[] | undefined) ?? [];
  const sides = (repo.declaredSides as readonly string[] | undefined) ?? [];
  if (!sides.includes('be')) return [];
  return [
    ...missingFindings(repoRoot, files, repo),
    ...(databases.length === 0 ? [] : [...layoutFindings(files, databases), ...envFindings(repoRoot, files, databases)]),
    ...legacyFindings(repoRoot, files),
  ];
}
