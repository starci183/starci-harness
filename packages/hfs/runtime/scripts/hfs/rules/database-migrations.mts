// database-migrations.mts - L02 migration name, UTC ordering and base-branch immutability checks. Git reads go
// through the runtime API call files, and specs may inject the same small runner contract used by database.mts.
import { diff } from '../../api/git/diff.mjs';
import { lsTree } from '../../api/git/ls-tree.mjs';
import { mergeBase } from '../../api/git/merge-base.mjs';
import { show } from '../../api/git/show.mjs';
import { tag } from '../../api/git/tag.mjs';
import { withoutGitLocalEnv } from '../../lib/git.mjs';
import { eachInOrder, findInOrder } from '../../lib/in-order.mjs';
import { sameText } from '../../lib/same-text.mjs';
import { found, readJson, readText } from './read.mjs';
import { archivedName, DB_DESTRUCTIVE_RULING_UNPROVEN, DB_MIGRATION_DESTRUCTIVE, DB_MIGRATION_SHAPE, isActiveMigration, isArchivedMigration, migrationDatabase, migrationLeaf, MIGRATIONS_DIR } from './database-constants.mjs';
import { databasesOf } from '../databases.mjs';
import { baselineResetFindings, migrationUnits, resetChainFiles, resetPending, resetRetires, resetSourceFindings } from './database-reset.mjs';
import type { BaselineReset, MigrationUnit } from './database-reset.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../lib/package-at.mjs';
import { isConstVariable } from '../../lib/ts-ast.mjs';
import { lexicalChecker, unwrapExpression } from '../../lib/ts-analysis.mjs';
import type { Parsed, Ts } from './rule-types.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PLAIN = /[a-z0-9]+(?:-[a-z0-9]+)*/;
const MIGRATION_CONTRACT_TAIL = /contract_[a-z0-9]+(?:[-_][a-z0-9]+)*/;
const MIGRATION_SLUG = [MIGRATION_PLAIN.source, MIGRATION_CONTRACT_TAIL.source, `${MIGRATION_PLAIN.source}_${MIGRATION_CONTRACT_TAIL.source}`].join('|');
const MIGRATION_NAME = new RegExp(String.raw`^(\d{14})_(${MIGRATION_SLUG})\.sql$`);
export const isMigrationName = (name: string) => MIGRATION_NAME.test(name);
const RESTAMP_HEADER = /^-- starci:restamp (\d{14}) (\d{14})(?:\r?\n|$)/;
const withoutRestampHeader = (text: string) => text?.replace(RESTAMP_HEADER, '') ?? null;

/** `<ts14>` -> the UTC instant it names, or null when the digits are no real time (month 13, day 32, ...). */
export function migrationStamp(text: string) {
  const [year, month, day, hour, minute, second] = [Number(text.slice(0, 4)), ...[4, 6, 8, 10, 12].map((at) => Number(text.slice(at, at + 2)))];
  const stamp = Date.UTC(year, month! - 1, day, hour, minute, second);
  const date = new Date(stamp);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day
    && date.getUTCHours() === hour && date.getUTCMinutes() === minute && date.getUTCSeconds() === second ? stamp : null;
}

/** The git reads L02 makes (merge-base, show, ls-tree, diff): (args, {cwd}) -> {ok, stdout}. */
export function defaultGit(args: Parsed, { cwd }: { cwd: string }) {
  const [verb, ...rest] = args;
  const env = withoutGitLocalEnv(process.env);
  if (verb === 'merge-base') { const sha = mergeBase(cwd, rest[0], rest[1]); return { ok: sha !== null, stdout: sha ?? '' }; }
  if (verb === 'previous-release') return previousReleaseTag(cwd, env, rest[0]);
  let call = show;
  if (verb === 'ls-tree') call = lsTree;
  if (verb === 'diff') call = diff;
  const result = call(rest, { cwd, env, maxBuffer: 64 * 1024 * 1024 });
  return { ok: !result.error && result.status === 0, stdout: result.stdout };
}

/** The nearest release tag before HEAD: the newest version among the tags HEAD contains that do not point at HEAD itself. `pattern` is a tag glob (v*). */
function previousReleaseTag(cwd: string, env: Parsed, pattern: string) {
  const listed = (args: string[]) => { const result = tag(args, { cwd, env }); return !result.error && result.status === 0 ? String(result.stdout).split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : []; };
  const here = new Set(listed(['--points-at', 'HEAD']));
  const previous = listed(['--merged', 'HEAD', '--list', pattern, '--sort=-v:refname']).find((name) => !here.has(name));
  return { ok: previous !== undefined, stdout: previous ?? '' };
}

const runGit = (git: Parsed, repoRoot: string, args: Parsed) => Promise.resolve(git(args, { cwd: repoRoot }))
  .then((result) => ({ ok: result?.ok === true, stdout: String(result?.stdout ?? '') }));

async function baseShaOf(git: Parsed, repoRoot: string, base: Parsed) {
  let found: Parsed = null;
  await findInOrder(base ? [base] : ['origin/main', 'main'], async (ref: Parsed) => {
    const result = await runGit(git, repoRoot, ['merge-base', 'HEAD', ref]);
    if (result.ok && result.stdout.trim()) found = { ref, sha: result.stdout.trim() };
    return found !== null;
  });
  return found;
}

async function migrationFilesAt(git: Parsed, repoRoot: string, sha: string) {
  const result = await runGit(git, repoRoot, ['ls-tree', '-r', '--name-only', '-z', sha, '--', MIGRATIONS_DIR]);
  if (!result.ok) return [];
  const prefix = `${MIGRATIONS_DIR}/`;
  return result.stdout.split('\0').filter((entry) => entry.startsWith(prefix));
}

async function baseFileText(git: Parsed, repoRoot: string, sha: string, file: string) {
  // `./` reads the path from the app root, which is a folder of a larger repository when the app is nested in one (an example of the runtime).
  const result = await runGit(git, repoRoot, ['show', `${sha}:./${file}`]);
  return result.ok ? result.stdout : null;
}

function localMigrationFindings(local: Parsed) {
  const findings = [];
  const stamps = new Map();
  for (const entry of local) {
    if (!entry.match) {
      findings.push(found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} is not named <ts14>_<kebab>.sql; a migration is created by \`npm run db:new\` (starci app db new), never renamed by hand`, { expected: '<ts14>_<kebab>.sql' }));
      continue;
    }
    const stamp = migrationStamp(entry.match[1]);
    if (stamp === null) {
      findings.push(found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} carries ${entry.match[1]}, which is no valid UTC time; a migration stamp must name a valid UTC instant`, { stamp: entry.match[1] }));
      continue;
    }
    // Stamps are unique within one database's folder: two databases are two chains.
    const key = `${entry.name.slice(0, entry.name.length - migrationLeaf(entry.name).length)}${stamp}`;
    if (stamps.has(key)) findings.push(found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} shares stamp ${entry.match[1]} with ${stamps.get(key)}; stamps are strictly increasing`, { stamp: entry.match[1], other: stamps.get(key) }));
    stamps.set(key, entry.file);
  }
  return findings;
}

/** HEAD owns the append boundary. Archived names retire the old chain, so a replacement baseline starts afresh. */
function migrationHistory(files: string[], retired: Parsed, localNames: Parsed) {
  const prefix = `${MIGRATIONS_DIR}/`;
  const onHead = new Set(files.filter(isActiveMigration).map((file: string) => file.slice(prefix.length)));
  const retiredNames = new Set([...retired, ...files.filter(isArchivedMigration).map(archivedName)].filter((name) => !localNames.has(name)));
  const stamps = [...onHead].filter((name) => !retiredNames.has(name)).map((name) => MIGRATION_NAME.exec(migrationLeaf(name))?.[1]).filter((stamp): stamp is string => Boolean(stamp)).map(migrationStamp).filter((stamp) => stamp !== null);
  return { onHead, latest: stamps.length ? Math.max(...stamps) : null };
}

function migrationOrderingFindings(local: Parsed, history: Parsed, restamped = new Set()) {
  return local.flatMap((entry: Parsed) => {
    const stamp = entry.match ? migrationStamp(entry.match[1]) : null;
    if (history.onHead.has(entry.name) || restamped.has(entry.name) || stamp === null || history.latest === null || stamp > history.latest) return [];
    return [found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} is stamped ${entry.match[1]}, not after every migration already in repository history (latest active ${new Date(history.latest).toISOString()}); a new migration sorts after the committed active chain`, { stamp: entry.match[1], latest: new Date(history.latest).toISOString() })];
  });
}

/** A restamp changes only the version, and its header proves the explicit old->new map against repository SQL. */
async function verifiedRestamps(local: Parsed, files: string[], repoRoot: string, git: Parsed, sha: string) {
  const prefix = `${MIGRATIONS_DIR}/`;
  const active = files.filter(isActiveMigration).map((file: string) => file.slice(prefix.length));
  const claims = local.map((entry: Parsed) => ({ ...entry, header: RESTAMP_HEADER.exec(readText(repoRoot, entry.file) ?? '') })).filter((entry: Parsed) => entry.header);
  const accepted: Parsed[] = [];
  await eachInOrder(claims, async (entry: Parsed) => {
    const [, oldStamp, newStamp] = entry.header;
    if (!entry.match || entry.match[1] !== newStamp || migrationStamp(oldStamp) === null || oldStamp === newStamp) return;
    if (claims.filter((claim: Parsed) => claim.header[1] === oldStamp).length !== 1) return;
    const folder = entry.name.slice(0, entry.name.length - migrationLeaf(entry.name).length);
    const names = active.filter((name: string) => name.startsWith(`${folder}${oldStamp}_`) && migrationLeaf(name).slice(14) === migrationLeaf(entry.name).slice(14));
    if (names.length !== 1 || local.some((candidate: Parsed) => candidate.name === names[0])) return;
    const committed = await baseFileText(git, repoRoot, sha, `${prefix}${names[0]}`);
    if (committed === null || !sameText(withoutRestampHeader(readText(repoRoot, entry.file)!), withoutRestampHeader(committed))) return;
    accepted.push({ source: names[0], destination: entry.name });
  });
  return accepted;
}

async function baseMigrationEntryFindings(entry: Parsed, repoRoot: string, git: Parsed, baseSha: Parsed, onBase: Parsed, unchanged: Set<string>) {
  if (!entry.match) return [];
  if (onBase.has(entry.name)) {
    const committed = await baseFileText(git, repoRoot, baseSha.sha, entry.file);
    const current = readText(repoRoot, entry.file);
    if (identicalSql(current, committed)) unchanged.add(entry.file);
    if (!sameText(current, committed)) return [found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} differs from its content on ${baseSha.ref}; a migration on the base branch is immutable - write a new migration`, { base: baseSha.ref })];
  }
  return [];
}

function removedMigrationFindings(local: Parsed, retired: Parsed, baseNames: Parsed, baseSha: Parsed) {
  const findings = [];
  for (const name of baseNames) {
    if (!local.some((entry: Parsed) => entry.name === name) && !retired.has(name)) findings.push(found(DB_MIGRATION_SHAPE, `${MIGRATIONS_DIR}/${name}`, `${MIGRATIONS_DIR}/${name} exists on ${baseSha.ref} but is gone here; a migration on the base branch is immutable - restore it`, { base: baseSha.ref }));
  }
  return findings;
}

/** Match a whole flat chain to one named database. Reject partial moves, splits, duplicates and
 * filename or content changes. A move keeps the original stamp in the append boundary. */
async function flatChainMoves(repoRoot: string, git: Parsed, revision: string, files: string[], migrations: string[], archived: string[] = []): Promise<string[]> {
  const flat = files.filter((file) => isActiveMigration(file) && migrationDatabase(file) === null);
  if (!flat.length) return [];
  const databases = databasesOf(readJson(repoRoot, 'hfs.json'));
  const targets: string[] = [];
  const destinations = new Set<string>();
  await eachInOrder(flat, async (source) => {
    const leaf = migrationLeaf(source);
    const matches = migrations.filter((entry) => migrationLeaf(entry) === leaf);
    const target = matches[0];
    if (!target || matches.length !== 1 || target === source || !isMigrationName(leaf)) return;
    const database = migrationDatabase(target);
    if (!database || !databases.some((scope) => scope.name === database)
      || target !== `${MIGRATIONS_DIR}/${database}/${leaf}` || files.includes(target)
      || archived.some((file) => migrationLeaf(file) === leaf)) return;
    const committed = await baseFileText(git, repoRoot, revision, source);
    if (!identicalSql(readText(repoRoot, target), committed)) return;
    destinations.add(database);
    targets.push(target);
  });
  return targets.length === flat.length && destinations.size === 1 ? targets : [];
}

const identicalSql = (current: string | null, committed: string | null) =>
  current !== null && committed !== null && current.replaceAll('\r\n', '\n') === committed.replaceAll('\r\n', '\n');

/**
 * L02 findings for names, stamps, ordering and immutability of db/migrations/*.sql. `archived` are the files of
 * db/migrations/archive/ (app.db.migrations.archive): never judged, and a migration moved there at a baseline
 * cutover is retired from the ordering chain, not removed. New files append after HEAD's active migrations; timestamps
 * on archived migrations, remote branches and the wall clock do not constrain a replacement baseline.
 */
export async function migrationShapeFindings({ repoRoot, migrations, archived = [], git, base, resets = [], unchanged = new Set<string>() }: { repoRoot: string; migrations: Parsed; archived?: Parsed; git: Parsed; base?: Parsed; resets?: readonly BaselineReset[]; unchanged?: Set<string> }) {
  const prefix = `${MIGRATIONS_DIR}/`;
  const local = migrations.map((file: string) => {
    const name = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    return { file, name, match: MIGRATION_NAME.exec(migrationLeaf(name)) };
  });
  const findings = localMigrationFindings(local);
  const retired = new Set(archived.map(archivedName));
  const headFiles = await migrationFilesAt(git, repoRoot, 'HEAD');
  const baseSha = await baseShaOf(git, repoRoot, base);
  const baseFiles = baseSha ? await migrationFilesAt(git, repoRoot, baseSha.sha) : [];
  // A declared one-time baseline reset (hfs.json db.baselineReset) that is not yet on the base branch retires the older chain: every older active
  // file is retired from the ordering and its removal is no immutability finding; the declared baseline is the new base chain. A database whose
  // own declared reset is already on the base branch is not touched by another one that is pending (resetRetires).
  const pending = baseSha === null ? [] : resets.filter((reset) => resetPending(reset, baseFiles));
  const pendingReset = pending.length > 0;
  if (pendingReset) for (const file of [...baseFiles, ...headFiles].filter(isActiveMigration)) if (resetRetires(resets, baseFiles, file)) retired.add(file.slice(prefix.length));
  for (const reset of resets) findings.push(...baselineResetFindings({ migrations, read: (file: string) => readText(repoRoot, file), reset, baseFiles: baseSha ? baseFiles : [], declared: resets }));
  // A pending reset's baseline reproduces the whole active chain of the base in its folder, each file one source, unchanged and in stamp order.
  if (baseSha !== null) {
    await eachInOrder(pending.filter((reset) => migrations.includes(reset.baseline)), async (reset: BaselineReset) => {
      const chain = new Map<string, string | null>();
      await eachInOrder(resetChainFiles(reset, baseFiles), async (file: string) => { chain.set(file, await baseFileText(git, repoRoot, baseSha.sha, file)); });
      findings.push(...resetSourceFindings({ reset, text: readText(repoRoot, reset.baseline) ?? '', chain }));
    });
  }
  const restamps = await verifiedRestamps(local, baseSha ? baseFiles : headFiles, repoRoot, git, baseSha?.sha ?? 'HEAD');
  for (const restamp of restamps) retired.add(restamp.source);
  const history = migrationHistory(headFiles, retired, new Set(local.map((entry: Parsed) => entry.name)));
  if (!pendingReset) {
    // Each comparison has its own authority: HEAD fixes the append boundary, the merge base proves immutability.
    const onBase = baseSha ? await flatChainMoves(repoRoot, git, baseSha.sha, baseFiles, migrations, archived) : [];
    for (const file of onBase) {
      unchanged.add(file);
      retired.add(migrationLeaf(file));
    }
    const onHead = await flatChainMoves(repoRoot, git, 'HEAD', headFiles, migrations, archived);
    for (const file of onHead) history.onHead.add(file.slice(prefix.length));
  }
  findings.push(...migrationOrderingFindings(local, history, new Set(restamps.map((entry) => entry.destination))));
  if (!baseSha) return findings;
  const baseNames = baseFiles.filter(isActiveMigration).map((file) => file.slice(prefix.length));
  const onBase = new Set(baseNames);
  await eachInOrder(local, async (entry: Parsed) => {
    findings.push(...await baseMigrationEntryFindings(entry, repoRoot, git, baseSha, onBase, unchanged));
  });
  findings.push(...removedMigrationFindings(local, retired, baseNames, baseSha));
  return findings;
}

const sqlName = (token: Parsed) => token && ['word', 'ident'].includes(token.t) ? token.v : null;
const sqlWord = (token: Parsed, value: Parsed) => token?.t === 'word' && token.v === value;

function commentEnd(text: string, start: number) {
  if (text.startsWith('--', start)) {
    const end = text.indexOf('\n', start + 2);
    return end === -1 ? text.length : end;
  }
  if (!text.startsWith('/*', start)) return null;
  let depth = 1;
  let index = start + 2;
  while (index < text.length && depth > 0) {
    if (text.startsWith('/*', index)) { depth += 1; index += 2; }
    else if (text.startsWith('*/', index)) { depth -= 1; index += 2; }
    else index += 1;
  }
  return index;
}

function quotedToken(text: string, start: number, quote: Parsed, escaped = false) {
  let index = start + 1;
  let value = '';
  while (index < text.length) {
    if (text[index] === quote && text[index + 1] === quote) { value += quote; index += 2; }
    else if (text[index] === quote) return { value, end: index + 1 };
    else if (escaped && text[index] === '\\') { value += text[index + 1] ?? ''; index += 2; }
    else { value += text[index]; index += 1; }
  }
  return { value, end: index };
}

function sqlTokenAt(text: string, index: number) {
  const char = text[index];
  if (char === "'" || char === '"') {
    const token = quotedToken(text, index, char);
    return { t: char === '"' ? 'ident' : 'string', v: token.value, end: token.end };
  }
  if (/[eE]/.test(char!) && text[index + 1] === "'") {
    const token = quotedToken(text, index + 1, "'", true);
    return { t: 'string', v: token.value, end: token.end };
  }
  const tag = char === '$' ? /^\$(?:[A-Za-z_]\w*)?\$/.exec(text.slice(index))?.[0] : null;
  if (tag) {
    const end = text.indexOf(tag, index + tag.length);
    return { t: 'body', v: text.slice(index + tag.length, end === -1 ? text.length : end), end: end === -1 ? text.length : end + tag.length };
  }
  const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(text.slice(index))?.[0];
  if (word) return { t: 'word', v: word.toLowerCase(), end: index + word.length };
  const number = /^\d+(?:\.\d+)?/.exec(text.slice(index))?.[0];
  if (number) return { t: 'number', v: number, end: index + number.length };
  return { t: 'punct', v: char, end: index + 1 };
}

/** Synchronous SQL tokens; literal values stay internal and must never be copied to a finding. */
export function databaseSqlTokens(text: string) {
  const tokens = [];
  let index = 0;
  let line = 1;
  while (index < text.length) {
    if (/\s/.test(text[index]!)) {
      if (text[index] === '\n') line += 1;
      index += 1;
      continue;
    }
    const end = commentEnd(text, index);
    if (end !== null) { line += text.slice(index, end).split('\n').length - 1; index = end; continue; }
    const token = sqlTokenAt(text, index);
    tokens.push({ t: token.t, v: token.v, line, index });
    line += text.slice(index, token.end).split('\n').length - 1;
    index = token.end;
  }
  return tokens;
}

/** Split executable SQL, retaining function bodies as opaque tokens until their language is known. */
export function databaseSqlStatements(tokens: Parsed) {
  const statements = [];
  let current = [];
  for (const token of tokens) {
    if (token.t === 'punct' && token.v === ';') {
      if (current.length) statements.push(current);
      current = [];
    }
    else current.push(token);
  }
  if (current.length) statements.push(current);
  return statements;
}

function executableStatementTokens(statement: Parsed, depth: number) {
  const isDo = sqlWord(statement[0], 'do');
  const functionAt = statement.findIndex((token: Parsed) => sqlWord(token, 'function') || sqlWord(token, 'procedure'));
  const isFunction = sqlWord(statement[0], 'create') && functionAt > 0 && functionAt < 4;
  if (!isDo && !isFunction) return statement;
  const languageAt = statement.findIndex((token: Parsed) => sqlWord(token, 'language'));
  const language = statement[languageAt + 1]?.v ?? 'sql';
  if (languageAt !== -1 && !['sql', 'plpgsql'].includes(language)) return statement;
  return statement.flatMap((token: Parsed, index: number) => {
    const body = token.t === 'body' || (token.t === 'string' && (isDo || sqlWord(statement[index - 1], 'as')));
    if (!body) return [token];
    return databaseExecutableTokens(token.v, depth + 1).map((child) => ({ ...child, line: child.line + token.line - 1 }));
  });
}

/** SQL and PL/pgSQL bodies are scanned; comments, data literals and other function languages are opaque. */
export function databaseExecutableTokens(text: string, depth = 0) {
  const tokens = databaseSqlTokens(text);
  if (depth > 8) return tokens;
  return databaseSqlStatements(tokens).flatMap((statement) => [...executableStatementTokens(statement, depth), { t: 'punct', v: ';' }]);
}

function nameAt(tokens: Parsed, index: number) {
  const first = sqlName(tokens[index]);
  if (first === null) return null;
  const parts = [first];
  let next = index + 1;
  while (tokens[next]?.v === '.' && sqlName(tokens[next + 1]) !== null) { parts.push(sqlName(tokens[next + 1])); next += 2; }
  return { name: parts.join('.'), leaf: parts.at(-1), qualifier: parts.length > 1 ? parts.at(-2) : null, next };
}

const skipWords = (tokens: Parsed, index: number, words: string[]) => {
  let next = index;
  while (words.some((word: string) => sqlWord(tokens[next], word))) next += 1;
  return next;
};

function dropObjects(tokens: Parsed, start: number) {
  const kind = tokens[start + 1]?.v;
  if (!['table', 'role', 'user', 'schema', 'type', 'view', 'materialized', 'sequence', 'function', 'procedure', 'index', 'policy', 'trigger'].includes(kind)) return [];
  let index = skipWords(tokens, start + 2, ['view', 'if', 'exists', 'concurrently']);
  const objects = [];
  while (index < tokens.length) {
    const object = nameAt(tokens, index);
    if (!object) break;
    objects.push({ ...object, kind, line: tokens[start].line });
    if (tokens[object.next]?.v !== ',') break;
    index = object.next + 1;
  }
  return objects;
}

function columnAlterObject(tokens: Parsed, index: number, table: Parsed, line: string) {
  let next = index + 1;
  if (sqlWord(tokens[next], 'column')) next += 1;
  const column = nameAt(tokens, next);
  if (!column) return null;
  const tail = tokens.slice(column.next);
  const type = sqlWord(tail[0], 'type') || (sqlWord(tail[0], 'set') && sqlWord(tail[1], 'data') && sqlWord(tail[2], 'type'));
  const notNull = sqlWord(tail[0], 'set') && sqlWord(tail[1], 'not') && sqlWord(tail[2], 'null');
  const defaultSet = tokens.some((token: Parsed, at: Parsed) => sqlWord(token, 'alter') && sqlName(tokens[at + 1 + Number(sqlWord(tokens[at + 1], 'column'))]) === column.leaf
    && sqlWord(tokens[at + 2 + Number(sqlWord(tokens[at + 1], 'column'))], 'set') && sqlWord(tokens[at + 3 + Number(sqlWord(tokens[at + 1], 'column'))], 'default'));
  if (!type && !(notNull && !defaultSet)) return null;
  return { name: `${table.name}.${column.name}`, leaf: column.leaf, table: table.leaf, qualifier: table.qualifier, kind: 'column', alters: true, line };
}

function alteredColumn(table: Parsed, column: Parsed, line: Parsed) {
  return { name: `${table.name}.${column.name}`, leaf: column.leaf, table: table.leaf, qualifier: table.qualifier, kind: 'column', line };
}

function tableActionObject(body: Parsed, index: number, table: Parsed, line: string) {
  if (sqlWord(body[index], 'drop')) {
    const constraint = sqlWord(body[index + 1], 'constraint');
    const at = skipWords(body, index + 1, ['column', 'constraint', 'if', 'exists']);
    if (sqlWord(body[at], 'default') || sqlWord(body[at], 'not')) return null;
    const column = nameAt(body, at);
    return column ? { ...alteredColumn(table, column, line), kind: constraint ? 'constraint' : 'column' } : null;
  }
  if (sqlWord(body[index], 'rename')) {
    const column = sqlWord(body[index + 1], 'column') ? nameAt(body, index + 2) : null;
    return column ? alteredColumn(table, column, line) : { ...table, kind: 'table', line };
  }
  return sqlWord(body[index], 'alter') ? columnAlterObject(body, index, table, line) : null;
}

function alterObjects(tokens: Parsed, start: number) {
  const table = nameAt(tokens, skipWords(tokens, start + 2, ['if', 'exists', 'only']));
  if (!table) return [];
  const body = tokens.slice(table.next);
  return body.map((_token: Parsed, index: number) => tableActionObject(body, index, table, tokens[start].line)).filter(Boolean);
}

function truncatedObjects(tokens: Parsed, start: number) {
  const objects = [];
  let index = skipWords(tokens, start + 1, ['table', 'only']);
  while (index < tokens.length) {
    const table = nameAt(tokens, index);
    if (!table) break;
    objects.push({ ...table, kind: 'table', line: tokens[start].line });
    if (tokens[table.next]?.v !== ',') break;
    index = skipWords(tokens, table.next + 1, ['only']);
  }
  return objects;
}

function destructiveObjects(statement: Parsed) {
  const objects = [];
  for (let index = 0; index < statement.length; index += 1) {
    if (sqlWord(statement[index], 'drop')) objects.push(...dropObjects(statement, index));
    else if (sqlWord(statement[index], 'truncate')) objects.push(...truncatedObjects(statement, index));
    else if (sqlWord(statement[index], 'alter') && sqlWord(statement[index + 1], 'table')) objects.push(...alterObjects(statement, index));
    else if (sqlWord(statement[index], 'alter') && ['type', 'schema', 'view', 'sequence', 'function', 'procedure', 'index'].includes(statement[index + 1]?.v)) {
      const object = nameAt(statement, index + 2);
      if (object && statement.slice(object.next).some((token: Parsed) => sqlWord(token, 'rename'))) objects.push({ ...object, kind: statement[index + 1].v, line: statement[index].line });
    }
  }
  return objects;
}

/** Keep the static parts of one SQL expression together across interpolation and string concatenation. */
function sourceSqlText(ts: Ts, expression: Parsed, checker: Parsed, visiting = new Set()): Parsed {
  const node = unwrapExpression(ts, expression);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTaggedTemplateExpression(node)) return sourceSqlText(ts, node.template, checker, visiting);
  if (ts.isIdentifier(node)) {
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || !isConstVariable(ts, declaration)
      || !declaration.initializer || visiting.has(declaration)) return null;
    return sourceSqlText(ts, declaration.initializer, checker, new Set([...visiting, declaration]));
  }
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span: Parsed): Parsed =>
    `${sourceSqlText(ts, span.expression, checker, visiting) ?? ' '}${span.literal.text}`).join('');
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return `${sourceSqlText(ts, node.left, checker, visiting) ?? ' '}${sourceSqlText(ts, node.right, checker, visiting) ?? ' '}`;
  }
  return null;
}

/** SET CONSTRAINTS names have no table qualifier; every matching table's constraint is affected. */
function globalConstraintNames(statement: Parsed) {
  const names = new Set();
  for (let index = 0; index < statement.length; index += 1) {
    if (!sqlWord(statement[index], 'set') || !sqlWord(statement[index + 1], 'constraints')) continue;
    let at = index + 2;
    while (at < statement.length && !sqlWord(statement[at], 'all')) {
      const constraint = nameAt(statement, at);
      if (!constraint) break;
      names.add(constraint.leaf);
      if (statement[constraint.next]?.v !== ',') break;
      at = constraint.next + 1;
    }
  }
  return names;
}

const ENTITY_DECORATORS = new Set(['Entity', 'Table', 'ViewEntity']);

/**
 * The schemas the destructive check resolves table names in (hfs.json `databases`, R454): the declared schemas, the schema of each database's
 * migrations folder (`db/migrations/<name>/`, the default of an unqualified name in its SQL), and the schema an entity that names none lives in,
 * known only when the app declares exactly one database. An app that declares none resolves no schema: every name then matches by its leaf.
 */
export interface SchemaContext { readonly declared: ReadonlySet<string>; readonly byDatabase: ReadonlyMap<string, string>; readonly entityDefault: string | null }

/** The schema context of an app root, from its hfs.json. */
export function schemaContext(repoRoot: string): SchemaContext {
  const databases = databasesOf(readJson(repoRoot, 'hfs.json')).filter((database) => database.schema !== '');
  return {
    declared: new Set(databases.map((database) => database.schema)),
    byDatabase: new Map(databases.map((database) => [database.name, database.schema])),
    entityDefault: databases.length === 1 ? databases[0]!.schema : null,
  };
}

/** The tables of an entity, by leaf: the schemas each is mapped in (null: a schema the check cannot tell, which matches any). */
type EntityTables = Map<string, Set<string | null>>;

/** The text of a property name an object literal spells literally, or null. */
const propertyKey = (ts: Ts, name: Parsed): string | null => (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : null);

/**
 * Adds the table a class decorator `@Entity(...)`, `@Table(...)` or `@ViewEntity(...)` maps to `tables`: its name (the string argument, or the
 * `name`/`tableName` option; `schema.table` qualifies it) in its schema (the qualifier, else the `schema` option, else the context's entity default).
 * True when such a decorator spells no table name.
 */
function noteEntityTables(ts: Ts, decorator: Parsed, tables: EntityTables, context: SchemaContext) {
  const call = decorator.expression;
  const callee = ts.isCallExpression(call) ? call.expression : call;
  if (!ts.isIdentifier(callee) || !ENTITY_DECORATORS.has(callee.text)) return false;
  let name: string | null = null;
  let schema: string | null = null;
  for (const argument of ts.isCallExpression(call) ? call.arguments : []) {
    if (ts.isStringLiteralLike(argument)) name ??= argument.text;
    if (!ts.isObjectLiteralExpression(argument)) continue;
    for (const property of argument.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer)) continue;
      const key = propertyKey(ts, property.name);
      if (key === 'name' || key === 'tableName') name ??= property.initializer.text;
      if (key === 'schema') schema = property.initializer.text;
    }
  }
  if (name === null) return true;
  const parts = name.split('.');
  const leaf = parts.at(-1)!;
  const resolved = parts.length > 1 ? parts.at(-2)! : schema ?? context.entityDefault;
  tables.set(leaf, new Set([...(tables.get(leaf) ?? []), resolved]));
  return false;
}

/**
 * The table names one SQL statement spells: `qualified`, each leaf a declared schema qualifies (`launch.deployments`), by its schemas, and
 * `bare`, every name no declared schema qualifies (unqualified, or behind an alias), which the search path resolves and so matches any schema.
 */
function statementTableNames(statement: Parsed[], declared: ReadonlySet<string>) {
  const qualified = new Map<string, Set<string>>();
  const bare = new Set<string>();
  statement.forEach((token, index) => {
    const name = sqlName(token);
    if (name === null) return;
    const owner = statement[index - 1]?.v === '.' ? sqlName(statement[index - 2]) : null;
    if (owner !== null && declared.has(owner)) qualified.set(name, new Set([...(qualified.get(name) ?? []), owner]));
    else bare.add(name);
  });
  return { qualified, bare };
}

function sourceNameScopes(ts: Ts, text: string, file: string, context: SchemaContext) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const checker = lexicalChecker(ts, source);
  const scopes: Parsed[] = [];
  const entityNames = /\.entity\.[cm]?tsx?$/.test(file) ? new Set() : null;
  const entityTables: EntityTables = new Map();
  let implicitTable = false;
  const addSql = (sql: Parsed) => {
    for (const statement of databaseSqlStatements(databaseSqlTokens(sql))) {
      const names = new Set(statement.filter((token) => sqlName(token) !== null).map((token) => token.v));
      if (entityNames) for (const name of names) entityNames.add(name);
      else {
        const constraints = new Set(statement.flatMap((token, index) =>
          sqlWord(token, 'constraint') && sqlName(statement[index + 1]) !== null ? [statement[index + 1].v] : []));
        scopes.push({ names, ...statementTableNames(statement, context.declared), constraints, globalConstraints: globalConstraintNames(statement) });
      }
    }
  };
  const visit = (node: Parsed) => {
    const sql = sourceSqlText(ts, node, checker);
    if (sql !== null) addSql(sql);
    if (entityNames && ts.isIdentifier(node)) entityNames.add(node.text);
    if (entityNames && ts.isDecorator(node)) implicitTable = noteEntityTables(ts, node, entityTables, context) || implicitTable;
    ts.forEachChild(node, visit);
  };
  visit(source);
  // An entity names its table by its @Entity/@Table decorator, in the schema the decorator says; a column property of the same word (`queue`) is no table reference.
  // An entity that names none (or has no such decorator) keeps the conservative identifier match.
  const tables = entityTables.size > 0 && !implicitTable ? entityTables : undefined;
  return entityNames ? [{ names: entityNames, tables, constraints: entityNames, globalConstraints: new Set() }] : scopes;
}

/**
 * True when a reference scope names the table `leaf` of `schema` (null: a schema the check cannot tell). An entity matches by the tables its
 * decorator maps; a SQL statement by a name a declared schema qualifies, or by an unqualified one; any other scope by the leaf alone.
 */
function scopeNamesTable(scope: Parsed, leaf: string, schema: string | null): boolean {
  if (scope.tables !== undefined) {
    const schemas: Set<string | null> | undefined = scope.tables.get(leaf);
    return schemas !== undefined && (schema === null || schemas.has(null) || schemas.has(schema));
  }
  if (scope.qualified === undefined || schema === null) return scope.names.has(leaf);
  return scope.bare.has(leaf) || (scope.qualified.get(leaf)?.has(schema) ?? false);
}

/**
 * Whether a be/src source references a destroyed object. A table is compared by its schema-qualified name: the object's schema is its qualifier,
 * else the schema of the database whose folder holds the migration; a source's, the qualifier or entity option, else unknown (any schema).
 * A column (`<schema>.<table>.<column>`) is referenced only by a source that names both its table and the column in one SQL statement or entity,
 * so separate queries cannot supply each other's names. SQL constraints require explicit constraint names, while entities retain their
 * table/decorator association. Other object kinds match their leaf name conservatively.
 */
const referencesObject = (scopes: Parsed, object: Parsed) => scopes.some((scope: Parsed) =>
  (object.kind === 'constraint' && scope.globalConstraints.has(object.leaf))
  || (object.kind === 'table' ? scopeNamesTable(scope, object.leaf, object.schema ?? null)
    : (object.kind === 'constraint' ? scope.constraints : scope.names).has(object.leaf)
      && (!['column', 'constraint'].includes(object.kind) || !object.table || scopeNamesTable(scope, object.table, object.schema ?? null))));

function destructiveObjectFinding(unit: MigrationUnit, object: Parsed, contract: Parsed, references: Parsed, replacement?: { creator: string; lost: ReadonlySet<string> }) {
  const file = unit.file;
  const at = unitAt(unit, object.line);
  const reference = references.find(({ scopes }: { scopes: Parsed }) => referencesObject(scopes, object));
  if (contract && !reference) return null;
  if (contract && replacement) {
    // The table is created anew by a later migration that says so: a reference is judged against the new definition, and only a column the new shape lacks is a read of the dropped one.
    const column = [...replacement.lost].find((name) => references.some(({ scopes }: { scopes: Parsed }) => scopes.some((scope: Parsed) => referencesObject([scope], object) && scope.names.has(name))));
    const reader = column === undefined ? undefined : references.find(({ scopes }: { scopes: Parsed }) => scopes.some((scope: Parsed) => referencesObject([scope], object) && scope.names.has(column)));
    if (reader === undefined) return { ...found(DB_MIGRATION_DESTRUCTIVE, file, `${at} drops ${object.name}, which ${replacement.creator} creates anew (replaces: ${object.leaf}); the rows of the old table are lost by intent`, { line: object.line, object: object.name, replacedBy: replacement.creator }), level: 'info' };
    return found(DB_MIGRATION_DESTRUCTIVE, file, `${at} drops ${object.name}, replaced by ${replacement.creator}, but ${reader.file} still reads column ${column}, which the new ${object.leaf} lacks`, { line: object.line, object: object.name, reference: reader.file, column });
  }
  const reason = reference && contract ? `${reference.file} still references this object; remove the reference before the contract migration${object.kind === 'table' ? `, or, when a later migration creates ${object.leaf} anew, mark that migration with the comment line "-- replaces: ${object.leaf}"` : ''}`
    : 'use a *_contract_* migration (`starci app db new --contract <kebab-name>`) after the application stops using this object';
  return found(DB_MIGRATION_DESTRUCTIVE, file, `${at} destructively changes ${object.name}; ${reason}`,
    { line: object.line, object: object.name, ...(reference ? { reference: reference.file } : {}) });
}

/** The `<table leaf>.<column leaf>` keys an ALTER TABLE ... ADD COLUMN statement adds, and `<table leaf>.*` for a CREATE TABLE. */
function addedColumns(statement: Parsed) {
  const added: string[] = [];
  for (let index = 0; index < statement.length - 1; index += 1) {
    if (sqlWord(statement[index], 'create')) {
      const at = skipWords(statement, index + 1, ['temp', 'temporary', 'unlogged']);
      const created = sqlWord(statement[at], 'table') ? nameAt(statement, skipWords(statement, at + 1, ['if', 'not', 'exists'])) : null;
      if (created) added.push(`${created.leaf}.*`);
    }
    if (!(sqlWord(statement[index], 'alter') && sqlWord(statement[index + 1], 'table'))) continue;
    const table = nameAt(statement, skipWords(statement, index + 2, ['if', 'exists', 'only']));
    if (!table) continue;
    const body = statement.slice(table.next);
    body.forEach((token: Parsed, at: number) => {
      if (!sqlWord(token, 'add')) return;
      const start = skipWords(body, at + 1, ['column', 'if', 'not', 'exists']);
      if (['constraint', 'primary', 'foreign', 'unique', 'check', 'exclude'].some((word) => sqlWord(body[start], word))) return;
      const column = nameAt(body, start);
      if (column) added.push(`${table.leaf}.${column.leaf}`);
    });
  }
  return added;
}

/** An ALTER of a column (SET NOT NULL, TYPE) the same migration added earlier changes no existing data: it is not destructive. */
const alterOfNewColumn = (object: Parsed, added: Set<string>) => object.alters === true && (added.has(`${object.table}.${object.leaf}`) || added.has(`${object.table}.*`));

/** The destructive objects of one migration's SQL, in order, leaving out the alters of columns and tables the migration created itself. */
function migrationDestructiveObjects(text: string) {
  const added = new Set<string>();
  return databaseSqlStatements(databaseExecutableTokens(text)).flatMap((statement: Parsed) => {
    for (const key of addedColumns(statement)) added.add(key);
    return destructiveObjects(statement).filter((object: Parsed) => !alterOfNewColumn(object, added));
  });
}

// ---- replacement: a table dropped by one migration and created anew, under the same name, by a later one that says so

/** The table leaf names a migration's `-- replaces: <table>[, <table>]` comment lines declare. */
function replacesMarkers(text: string): string[] {
  return [...text.matchAll(/^[ \t]*--[ \t]*replaces:[ \t]*(.+?)[ \t]*$/gmu)]
    .flatMap((match) => (match[1] as string).split(',').map((name) => name.trim().replaceAll('"', '').split('.').at(-1) as string).filter(Boolean));
}

const COLUMN_STOPS = new Set(['constraint', 'primary', 'foreign', 'unique', 'check', 'exclude', 'like']);

/** The tables a statement creates, each with its schema qualifier (null when unqualified) and the column names its definition lists. */
function createdTables(statement: Parsed): Array<{ leaf: string; qualifier: string | null; columns: string[] }> {
  const out: Array<{ leaf: string; qualifier: string | null; columns: string[] }> = [];
  for (let index = 0; index < statement.length - 1; index += 1) {
    if (!sqlWord(statement[index], 'create')) continue;
    const at = skipWords(statement, index + 1, ['temp', 'temporary', 'unlogged']);
    if (!sqlWord(statement[at], 'table')) continue;
    const table = nameAt(statement, skipWords(statement, at + 1, ['if', 'not', 'exists']));
    if (!table || statement[table.next]?.v !== '(') continue;
    const columns: string[] = [];
    let depth = 0;
    let atItem = false;
    for (let position = table.next; position < statement.length; position += 1) {
      const token = statement[position];
      if (token.v === '(') { depth += 1; atItem = depth === 1; continue; }
      if (token.v === ')') { depth -= 1; if (depth === 0) break; continue; }
      if (depth === 1 && token.v === ',') { atItem = true; continue; }
      if (depth === 1 && atItem) {
        atItem = false;
        const name = sqlName(token);
        if (name !== null && !(token.t === 'word' && COLUMN_STOPS.has(name))) columns.push(name);
      }
    }
    out.push({ leaf: table.leaf as string, qualifier: (table.qualifier as string | null) ?? null, columns });
  }
  return out;
}

/** The columns a table has after `texts` (migrations in order): those of its creates, plus every ADD COLUMN, minus every DROP COLUMN is not tracked (a superset). */
function tableColumns(texts: readonly string[], leaf: string): Set<string> {
  const columns = new Set<string>();
  for (const text of texts) {
    for (const statement of databaseSqlStatements(databaseExecutableTokens(text)) as Parsed[]) {
      for (const created of createdTables(statement)) if (created.leaf === leaf) { columns.clear(); for (const column of created.columns) columns.add(column); }
      for (const key of addedColumns(statement)) if (key.startsWith(`${leaf}.`) && !key.endsWith('.*')) columns.add(key.slice(leaf.length + 1));
    }
  }
  return columns;
}

/** A table replacement: the dropped table's leaf, the migration that creates it anew, and the columns the old shape had that the new one lacks. */
interface Replacement { creator: string; lost: ReadonlySet<string> }

/** The schema a name of a migration's SQL lives in: its qualifier, else the declared schema of the database whose folder holds the migration (null when neither tells). */
const unitSchema = (unit: MigrationUnit, qualifier: string | null | undefined, context: SchemaContext): string | null =>
  qualifier ?? context.byDatabase.get(migrationDatabase(unit.file) ?? '') ?? null;

/** True when two schemas may be the same table's: equal, or one of them unknown. */
const sameSchema = (one: string | null, other: string | null) => one === null || other === null || one === other;

/**
 * The replacements of the active chain: a drop of table X in a migration followed, in a LATER migration of the same database (its folder
 * db/migrations/<name>/) by a `create table X` of the same schema under the marker `-- replaces: X`. The marker is explicit; a marker with
 * no earlier drop in its database, no create, or a create that does not sort after the drop is a problem.
 */
function replacementsOf(units: readonly MigrationUnit[], context: SchemaContext): { byDrop: Map<string, Map<string, Replacement>>; problems: Array<{ file: string; message: string }> } {
  const byDrop = new Map<string, Map<string, Replacement>>();
  const problems: Array<{ file: string; message: string }> = [];
  units.forEach((unit, index) => {
    const creator = unit.name;
    const earlierUnits = units.slice(0, index).filter((earlier) => migrationDatabase(earlier.file) === migrationDatabase(unit.file));
    for (const leaf of replacesMarkers(unit.text)) {
      const schemas = (databaseSqlStatements(databaseExecutableTokens(unit.text)) as Parsed[]).flatMap((statement) => createdTables(statement).filter((created) => created.leaf === leaf).map((created) => unitSchema(unit, created.qualifier, context)));
      if (!schemas.length) { problems.push({ file: unit.file, message: `${creator} says it replaces ${leaf} but creates no table ${leaf}` }); continue; }
      const dropper = earlierUnits.filter((earlier) => migrationDestructiveObjects(earlier.text).some((object: Parsed) => object.kind === 'table' && object.leaf === leaf
        && schemas.some((schema) => sameSchema(schema, unitSchema(earlier, object.qualifier, context)))));
      if (!dropper.length) { problems.push({ file: unit.file, message: `${creator} says it replaces ${leaf}, but no earlier migration of its database drops ${leaf}: a replacement is a drop followed by a later create` }); continue; }
      const old = tableColumns(earlierUnits.map((earlier) => earlier.text), leaf);
      const fresh = tableColumns([unit.text], leaf);
      const lost = new Set([...old].filter((column) => !fresh.has(column)));
      for (const { name } of dropper) byDrop.set(name, new Map([...(byDrop.get(name) ?? []), [leaf, { creator, lost }]]));
    }
  });
  return { byDrop, problems };
}

/** The destructive objects of one unit, each at its line in the unit's file and in the schema it lives in (`schema`, null when unknown). */
const unitDestructiveObjects = (unit: MigrationUnit, context: SchemaContext) => migrationDestructiveObjects(unit.text)
  .map((object: Parsed) => ({ ...object, schema: unitSchema(unit, object.qualifier, context), line: object.line + unit.offset }));

/** Where a finding points: `<file>:<line>`, and the migration a reset baseline's source reproduces when the unit is one. */
const unitAt = (unit: MigrationUnit, line: number) => (unit.name === unit.file ? `${unit.file}:${line}` : `${unit.file}:${line} (source ${unit.name.slice(MIGRATIONS_DIR.length + 1)})`);

const CONTRACT_MIGRATION = /_contract_[a-z0-9]+(?:[-_][a-z0-9]+)*\.sql$/;

/**
 * The entries of hfs.json `db.destructiveRulings`, by migration file: the exact objects each may destroy outside a contract migration,
 * held only while the same proof a contract migration gets finds them unreferenced. The declaration shape judges reason and date.
 */
function destructiveRulings(repoRoot: string): Map<string, ReadonlySet<string>> {
  const listed: Parsed = readJson(repoRoot, 'hfs.json')?.db?.destructiveRulings;
  const rulings = new Map<string, ReadonlySet<string>>();
  for (const ruling of Array.isArray(listed) ? listed : []) {
    if (typeof ruling?.migration === 'string' && Array.isArray(ruling.objects)) rulings.set(ruling.migration, new Set(ruling.objects.filter((name: Parsed) => typeof name === 'string')));
  }
  return rulings;
}

/** A listed object is accepted while no be/src source references it; a reference makes the entry unproven. */
function ruledObjectFinding(unit: MigrationUnit, object: Parsed, references: Parsed) {
  const reference = references.find(({ scopes }: { scopes: Parsed }) => referencesObject(scopes, object));
  return reference ? found(DB_DESTRUCTIVE_RULING_UNPROVEN, unit.file, `${unitAt(unit, object.line)} destroys ${object.name} under hfs.json db.destructiveRulings, but ${reference.file} still references it; the entry holds only while its targets are unreferenced`,
    { line: object.line, object: object.name, reference: reference.file }) : null;
}

/** The destructive findings of one unit: a contract unit (by the migration it stands for) is judged by its references, any other by its rulings or as a blocker. */
function destructiveUnitFindings(unit: MigrationUnit, references: Parsed, context: SchemaContext, ruled: ReadonlySet<string> = new Set(), replaced: Map<string, Replacement> = new Map()) {
  const contract = CONTRACT_MIGRATION.test(unit.name);
  const seen = new Set();
  const objects = unitDestructiveObjects(unit, context);
  const findings = objects.flatMap((object) => {
    const key = `${object.line}:${object.kind}:${object.name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const finding = !contract && ruled.has(object.name) ? ruledObjectFinding(unit, object, references) : destructiveObjectFinding(unit, object, contract, references, object.kind === 'table' ? replaced.get(object.leaf) : undefined);
    return finding ? [finding] : [];
  });
  for (const name of ruled) {
    if (!objects.some((object) => object.name === name)) findings.push(found(DB_DESTRUCTIVE_RULING_UNPROVEN, unit.file, `hfs.json db.destructiveRulings names ${name} for ${unit.name}, which the migration does not destroy; an entry names exactly the objects its migration destroys`, { object: name }));
  }
  return findings;
}

const BE_SQL_SOURCE = /^be\/src\/.+\.(?:sql|entity)\.[cm]?tsx?$/;
/** The tag glob of a release (release.tagPrefix defaults to v). */
const RELEASE_TAG_GLOB = 'v*';

/**
 * A contract migration must not ship in the same release as the code change it depends on (contexts/release/migration/shape.yaml). The deploy applies
 * a contract migration right after the accept, while the release it replaced is still the rollback target: if that release's code still names
 * the destroyed object, a rollback after the contract would run code against a schema that no longer has it. The check judges exactly that
 * with git: each contract migration that is new since the previous release tag (absent there) is read for the objects it destroys, and the
 * be/src sources AS THEY WERE AT THE PREVIOUS RELEASE TAG must not reference them (the sources at HEAD are judged by destructiveMigrationFindings).
 * The first release, a repository without a release tag, or an unreadable git history has no previous release and no finding. It reports
 * DB_MIGRATION_DESTRUCTIVE (R259), an error finding: ship the code change in one release and its contract migration in the next.
 */
export async function contractReleaseFindings({ repoRoot, migrations, git }: { repoRoot: string; migrations: Parsed; git: Parsed }) {
  const rulings = destructiveRulings(repoRoot);
  // a declared reset baseline is judged by its sources: a contract source is a contract migration of the chain it reproduces
  const contracts = migrationUnits(repoRoot, migrations, (file) => readText(repoRoot, file)).filter((unit) => CONTRACT_MIGRATION.test(unit.name) || rulings.has(unit.name));
  if (!contracts.length) return [];
  const previous = await runGit(git, repoRoot, ['previous-release', RELEASE_TAG_GLOB]);
  const release = previous.stdout.trim();
  if (!previous.ok || !release) return [];
  const released = await migrationFilesAt(git, repoRoot, release);
  const known = new Set([...released, ...await flatChainMoves(repoRoot, git, release, released, migrations)]);
  const fresh = contracts.filter((unit) => !known.has(unit.name));
  if (!fresh.length) return [];
  const listing = await runGit(git, repoRoot, ['ls-tree', '-r', '--name-only', '-z', release, '--', 'be/src']);
  const sources = listing.ok ? listing.stdout.split('\0').filter((file) => BE_SQL_SOURCE.test(file)) : [];
  if (!sources.length) return [];
  const ts = loadTypescript(repoRoot, HERE);
  if (!ts) return [found(DB_MIGRATION_DESTRUCTIVE, 'hfs.json', 'the contract-release check requires the TypeScript parser to read the be/src references of the previous release')];
  const context = schemaContext(repoRoot);
  const references: Parsed[] = [];
  await eachInOrder(sources, async (file: string) => {
    references.push({ file, scopes: sourceNameScopes(ts, await baseFileText(git, repoRoot, release, file) ?? '', file, context) });
  });
  return fresh.flatMap((unit): Parsed[] => {
    // a listed migration is judged here for its listed objects only: its other objects are refused at HEAD already
    const ruled = CONTRACT_MIGRATION.test(unit.name) ? undefined : rulings.get(unit.name);
    return unitDestructiveObjects(unit, context).filter((object: Parsed) => ruled === undefined || ruled.has(object.name)).flatMap((object: Parsed) => {
      const reference = references.find(({ scopes }: { scopes: Parsed }) => referencesObject(scopes, object));
      return reference ? [found(ruled === undefined ? DB_MIGRATION_DESTRUCTIVE : DB_DESTRUCTIVE_RULING_UNPROVEN, unit.file, `${unitAt(unit, object.line)} destroys ${object.name}, which the previous release ${release} still references in ${reference.file}; the contract migration runs right after the accept while that release is the rollback target: ship the code change in one release and this contract migration in the next`,
        { line: object.line, object: object.name, release, reference: reference.file })] : [];
    });
  });
}

/**
 * Destructive changes require a contract migration and no remaining SQL/entity reference in be/src. A declared reset baseline is judged as
 * the chain it reproduces (migrationUnits): each source as the migration it names, so its contract sources keep the proof a contract gets.
 */
export function destructiveMigrationFindings({ repoRoot, migrations, files }: { repoRoot: string; migrations: Parsed; files: string[] }) {
  const sources = files.filter((file: string) => BE_SQL_SOURCE.test(file));
  const ts = sources.length ? loadTypescript(repoRoot, HERE) : null;
  if (sources.length && !ts) return [found(DB_MIGRATION_DESTRUCTIVE, 'hfs.json', 'destructive migration checks require the TypeScript parser to read be/src references')];
  const context = schemaContext(repoRoot);
  const references = ts ? sources.map((file: string) => ({ file, scopes: sourceNameScopes(ts, readText(repoRoot, file) ?? '', file, context) })) : [];
  const rulings = destructiveRulings(repoRoot);
  const units = migrationUnits(repoRoot, [...migrations].map(String).sort(), (file) => readText(repoRoot, file));
  const replacements = replacementsOf(units, context);
  const findings: Parsed[] = [...replacements.problems.map((problem) => found(DB_MIGRATION_DESTRUCTIVE, problem.file, problem.message, {})),
    ...units.flatMap((unit) => destructiveUnitFindings(unit, references, context, rulings.get(unit.name), replacements.byDrop.get(unit.name)))];
  for (const migration of rulings.keys()) {
    if (!units.some((unit) => unit.name === migration)) findings.push(found(DB_DESTRUCTIVE_RULING_UNPROVEN, 'hfs.json', `hfs.json db.destructiveRulings names ${migration}, which is no active migration; an entry names the exact file it covers`, { migration }));
  }
  return findings;
}
