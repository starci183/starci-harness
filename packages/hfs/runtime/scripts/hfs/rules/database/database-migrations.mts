// database-migrations.mts - L02 migration name, UTC ordering and base-branch immutability checks. Git reads go
// through the runtime API call files, and specs may inject the same small runner contract used by database.mts.
import { diff } from '../../../api/git/diff.mjs';
import { lsTree } from '../../../api/git/ls-tree.mjs';
import { mergeBase } from '../../../api/git/merge-base.mjs';
import { show } from '../../../api/git/show.mjs';
import { withoutGitLocalEnv } from '../../../lib/git.mjs';
import { eachInOrder, findInOrder } from '../../../lib/in-order.mjs';
import { sameText } from '../../../lib/same-text.mjs';
import { found, readJson, readText } from '../read.mjs';
import { DB_MIGRATION_SHAPE, isActiveMigration, migrationDatabase, migrationLeaf, MIGRATIONS_DIR } from './database-constants.mjs';
import { databasesOf } from '../../database/databases.mjs';
import type { Parsed } from '../rule-types.mjs';

const MIGRATION_PLAIN = /[a-z0-9]+(?:-[a-z0-9]+)*/;
const MIGRATION_CONTRACT_TAIL = /contract_[a-z0-9]+(?:[-_][a-z0-9]+)*/;
const MIGRATION_SLUG = [MIGRATION_PLAIN.source, MIGRATION_CONTRACT_TAIL.source, `${MIGRATION_PLAIN.source}_${MIGRATION_CONTRACT_TAIL.source}`].join('|');
const MIGRATION_NAME = new RegExp(String.raw`^(\d{14})_(${MIGRATION_SLUG})\.sql$`);
export const isMigrationName = (name: string) => MIGRATION_NAME.test(name);
const RESTAMP_HEADER = /^-- starci:restamp (\d{14}) (\d{14})(?:\r?\n|$)/;
const withoutRestampHeader = (text: string | null) => text?.replace(RESTAMP_HEADER, '') ?? null;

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
  let call = show;
  if (verb === 'ls-tree') call = lsTree;
  if (verb === 'diff') call = diff;
  const result = call(rest, { cwd, env, maxBuffer: 64 * 1024 * 1024 });
  return { ok: !result.error && result.status === 0, stdout: result.stdout };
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
    const key = `${folderOf(entry.name)}${stamp}`;
    if (stamps.has(key)) findings.push(found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} shares stamp ${entry.match[1]} with ${stamps.get(key)}; stamps are strictly increasing`, { stamp: entry.match[1], other: stamps.get(key) }));
    stamps.set(key, entry.file);
  }
  return findings;
}

/** The folder part of a migration name (`core/` of `core/<ts14>_<kebab>.sql`, empty for a file directly in db/migrations/). */
const folderOf = (name: string) => name.slice(0, name.length - migrationLeaf(name).length);

/**
 * HEAD owns the append boundary: a new migration sorts after every migration HEAD holds that is still in the tree, in its folder or moved into its
 * database's. A file the author took away (a chain folded into one file, a cutover to the archive) leaves no boundary behind.
 */
function migrationHistory(files: string[], local: Parsed) {
  const names = files.filter(isActiveMigration).map((file: string) => file.slice(`${MIGRATIONS_DIR}/`.length));
  const kept = new Set(local.map((entry: Parsed) => migrationLeaf(entry.name)));
  const stamps = names.map(migrationLeaf).filter((leaf) => kept.has(leaf)).map((leaf) => MIGRATION_NAME.exec(leaf)?.[1]).filter((stamp): stamp is string => Boolean(stamp)).map(migrationStamp).filter((stamp) => stamp !== null);
  return { onHead: new Set(names), latest: stamps.length ? Math.max(...stamps) : null };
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
  const accepted: string[] = [];
  await eachInOrder(claims, async (entry: Parsed) => {
    const [, oldStamp, newStamp] = entry.header;
    if (!entry.match || entry.match[1] !== newStamp || migrationStamp(oldStamp) === null || oldStamp === newStamp) return;
    if (claims.filter((claim: Parsed) => claim.header[1] === oldStamp).length !== 1) return;
    const folder = folderOf(entry.name);
    const names = active.filter((name: string) => name.startsWith(`${folder}${oldStamp}_`) && migrationLeaf(name).slice(14) === migrationLeaf(entry.name).slice(14));
    if (names.length !== 1 || local.some((candidate: Parsed) => candidate.name === names[0])) return;
    const committed = await baseFileText(git, repoRoot, sha, `${prefix}${names[0]}`);
    if (committed === null || !sameText(withoutRestampHeader(readText(repoRoot, entry.file)), withoutRestampHeader(committed))) return;
    accepted.push(entry.name);
  });
  return accepted;
}

/**
 * The migration of the base a file still is, or null for a new one. `db migrate` tells migrations apart by their version alone, so a file that carries a
 * landed version is that migration whatever its name says: its own path, the source its restamp header names, the file of its folder that had the
 * same version, or the file of the flat chain it was moved from (`db-databases-missing`).
 */
function landedName(entry: Parsed, text: string, baseNames: readonly string[], localNames: ReadonlySet<string>): string | null {
  if (baseNames.includes(entry.name)) return entry.name;
  const gone = baseNames.filter((name) => !localNames.has(name));
  const [folder, leaf] = [folderOf(entry.name), migrationLeaf(entry.name)];
  const versionIn = (at: string, stamp: string): string | null => {
    const same = gone.filter((name) => folderOf(name) === at && migrationLeaf(name).startsWith(`${stamp}_`));
    return same.find((name) => migrationLeaf(name).slice(14) === leaf.slice(14)) ?? same[0] ?? null;
  };
  const [, oldStamp, newStamp] = RESTAMP_HEADER.exec(text) ?? [];
  const restamped = oldStamp !== undefined && newStamp === entry.match[1] ? versionIn(folder, oldStamp) : null;
  const inFolder = restamped ?? versionIn(folder, entry.match[1]);
  if (inFolder !== null || folder === '') return inFolder;
  const flat = versionIn('', entry.match[1]);
  // A flat file that moved under its own name is that file's, never another database's which happens to share the stamp.
  const movedElsewhere = flat !== null && flat !== leaf && [...localNames].some((name) => migrationLeaf(name) === flat);
  return movedElsewhere ? null : flat;
}

/** A landed migration whose text changed: `db migrate` compares versions only, so a database that ran the old text would skip the edit without a word. */
async function editedMigrationFindings(entry: Parsed, repoRoot: string, git: Parsed, baseSha: Parsed, baseNames: readonly string[], localNames: ReadonlySet<string>, unchanged: Set<string>) {
  if (!entry.match) return [];
  const current = readText(repoRoot, entry.file);
  const landed = landedName(entry, current ?? '', baseNames, localNames);
  if (landed === null) return [];
  const committed = await baseFileText(git, repoRoot, baseSha.sha, `${MIGRATIONS_DIR}/${landed}`);
  const own = landed === entry.name;
  if (own && identicalSql(current, committed)) unchanged.add(entry.file);
  // A file under another name may carry the header `db restamp` writes; under its own name the header is part of the landed text.
  if (own ? sameText(current, committed) : sameText(withoutRestampHeader(current), withoutRestampHeader(committed))) return [];
  const what = own ? `differs from its content on ${baseSha.ref}` : `is ${MIGRATIONS_DIR}/${landed} of ${baseSha.ref} under another name and with another text`;
  return [found(DB_MIGRATION_SHAPE, entry.file, `${entry.file} ${what}; a migration on the base branch is immutable while it is in the tree, because \`starci app db migrate\` compares versions only and a database that ran the old text would skip the edit without a word - write a new migration`, { base: baseSha.ref })];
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
 * L02 findings for names, stamps, ordering and immutability of db/migrations/. New files append after HEAD's active migrations that are still there, and a
 * migration of the base keeps its text for as long as it is in the tree. Whether a chain is kept, shortened or folded into one file is its author's
 * choice, so a landed file may go. `archived` are the files of an archive folder (app.db.migrations.archive): never applied, never judged.
 */
export async function migrationShapeFindings({ repoRoot, migrations, archived = [], git, base, unchanged = new Set<string>() }: { repoRoot: string; migrations: Parsed; archived?: Parsed; git: Parsed; base?: Parsed; unchanged?: Set<string> }) {
  const prefix = `${MIGRATIONS_DIR}/`;
  const local = migrations.map((file: string) => {
    const name = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    return { file, name, match: MIGRATION_NAME.exec(migrationLeaf(name)) };
  });
  const findings = localMigrationFindings(local);
  const headFiles = await migrationFilesAt(git, repoRoot, 'HEAD');
  const baseSha = await baseShaOf(git, repoRoot, base);
  const baseFiles = baseSha ? await migrationFilesAt(git, repoRoot, baseSha.sha) : [];
  const restamped = await verifiedRestamps(local, baseSha ? baseFiles : headFiles, repoRoot, git, baseSha?.sha ?? 'HEAD');
  const history = migrationHistory(headFiles, local);
  // Each comparison has its own authority: HEAD fixes the append boundary, the merge base proves immutability.
  const movedSinceBase = baseSha ? await flatChainMoves(repoRoot, git, baseSha.sha, baseFiles, migrations, archived) : [];
  for (const file of movedSinceBase) unchanged.add(file);
  const movedSinceHead = await flatChainMoves(repoRoot, git, 'HEAD', headFiles, migrations, archived);
  for (const file of movedSinceHead) history.onHead.add(file.slice(prefix.length));
  findings.push(...migrationOrderingFindings(local, history, new Set(restamped)));
  if (!baseSha) return findings;
  const baseNames = baseFiles.filter(isActiveMigration).map((file) => file.slice(prefix.length));
  const localNames = new Set<string>(local.map((entry: Parsed) => entry.name));
  await eachInOrder(local, async (entry: Parsed) => {
    findings.push(...await editedMigrationFindings(entry, repoRoot, git, baseSha, baseNames, localNames, unchanged));
  });
  return findings;
}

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
