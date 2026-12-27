// db-content.mts - `starci app check --gate db`: the database rules of `db/` (DB_*). Scoped: reused when every input's hash and the inputs AT the merge-base the
// baseline rules compare with are unchanged; any input change, or a base whose inputs differ, judges the rules again. The base is keyed by
// what the rules read there (the blob of each input path), never by its sha, so a merge or a commit that leaves the inputs alone (a cache
// commit, a merge of unrelated work) rewrites no record (a record that depended on its own commit was rewritten by every push). The base is the merge-base with
// origin/main, which moves with what a checkout fetched, and the findings say what is on it (R213), so the record is machine-local (the untracked tool cache,
// CheckSession.localRecords): two checkouts of one commit commit the same cache, and the committed folder holds no db record.
// The shape rules also read HEAD's db files, the contract rules the sources of the release before this one, and the verdict is only as good as the code that reached it:
// each is in the key (dbContentExtras), so a raise of a package that leaves the db rules' code alone keeps the verdict and a change to them judges again.
import { checkDatabaseContent } from '../runtime/scripts/hfs/rules/database-content.mjs';
import { readText } from '../runtime/scripts/hfs/rules/read.mjs';
import { mergeBase } from '../runtime/scripts/api/git/merge-base.mjs';
import { runGit } from '../runtime/scripts/api/git/lib.mjs';
import { defaultGit } from '../runtime/scripts/hfs/rules/database-migrations.mjs';
import { hashText } from './hash.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { lockClosureOf, readsContext } from './package-closure.mjs';
import { type RecordSet, keyOfPaths, scopedStep } from './records.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import type { CheckSession, Finding, JsonValue } from './types.mjs';

export const DB_FOLDER = 'check/db';

/** The rules read migration blobs at the merge base and name the selected reference in findings. */
function baseline(repoRoot: string, base?: string) {
  for (const ref of base ? [base] : ['origin/main', 'main']) {
    const sha = mergeBase(repoRoot, 'HEAD', ref);
    if (sha) return { sha, ref };
  }
  return { sha: 'none', ref: 'none' };
}

export function dbMergeBase(repoRoot: string): string {
  return baseline(repoRoot).sha;
}

/** The inputs of the db rules (hfs.json, db/, supabase/, any .sql) at `base`, as one digest of their paths and blobs; `none` without a base. */
export const isDbInput = (file: string): boolean => file === 'hfs.json' || file.startsWith('db/') || file === 'supabase' || file.startsWith('supabase/') || file.endsWith('.sql');
// The migration rules read db/ in Git. Even when comparing older chains they read the declaration from the working tree.
const isDbTree = (file: string): boolean => file.startsWith('db/');
export function baseInputs(repoRoot: string, base: string, includes = isDbInput): string {
  if (base === 'none') return 'none';
  const listed = runGit(['ls-tree', '-r', '-z', base], { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 });
  if (listed.error || listed.status !== 0) return `unreadable:${base}`;
  const lines = String(listed.stdout ?? '').split('\0').filter(line => {
    const tab = line.indexOf('\t');
    return tab >= 0 && includes(line.slice(tab + 1));
  });
  return hashText(lines.join('\0'));
}

/** The release the contract rules compare with: its tag and commit, `none` when HEAD has no release before it. */
function previousRelease(repoRoot: string): string {
  const found = defaultGit(['previous-release', 'v*'], { cwd: repoRoot }) as { ok: boolean; stdout: string };
  if (!found.ok) return 'none';
  const commit = runGit(['rev-parse', `${found.stdout}^{commit}`], { dir: repoRoot });
  return `${found.stdout}:${commit.status === 0 ? String(commit.stdout).trim() : 'unreadable'}`;
}

/** What the db verdict stands on beside the files of the tree; null when the code that judges cannot be told, and no record is reused then. */
export function dbContentExtras(repoRoot: string, base: string): Record<string, string> | null {
  const judge = judgeDigest(repoRoot, [new URL('./db-content.mjs', import.meta.url)]);
  if (judge === null) return null;
  const context = readsContext(repoRoot, () => undefined);
  const typescript = lockClosureOf(repoRoot, ['typescript']).map((install) => context.packageDigest(install)).join(',');
  return { judge, typescript, 'base-inputs': baseInputs(repoRoot, base, isDbTree), 'head-inputs': baseInputs(repoRoot, 'HEAD', isDbTree), release: previousRelease(repoRoot) };
}

/** A path as the record spells it: posix separators whatever host judged. */
const posix = (file: string): string => file.replaceAll(String.fromCharCode(92), '/');
export const compact = (finding: CheckFinding): Finding => ({ path: posix(finding.path ?? 'db'), line: finding.line ?? 0, column: finding.column ?? 0, rule: finding.code, message: String(finding.message ?? '') });

/** The SQL checks consume db and databases in declaration order. Bind their projection to the immutable snapshot.
 * Malformed declarations keep their byte key. A mismatch between the reader and the snapshot authorizes no verdict. */
function declarationKey(session: CheckSession): string | null {
  const file = 'hfs.json';
  const raw = session.index.hashOf(file);
  const text = readText(session.root, file);
  if (text === null) return raw === undefined && session.unchanged([file]) ? 'absent' : null;
  if (hashText(text) !== raw) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return raw;
    const record = parsed as Record<string, unknown>;
    return hashText(JSON.stringify({ db: record['db'], databases: record['databases'] }));
  } catch { return raw; }
}

/** The migration rules read the database tree and declaration. A stray SQL file belongs to the path check alone. */
export async function runDbContent(session: CheckSession, records: RecordSet, repoRoot: string, base: string | undefined, tracked: readonly string[], diff: boolean) {
  const inputs = session.index.paths.filter((file) => file === 'hfs.json' || isDbTree(file));
  const { sha, ref } = baseline(repoRoot, base);
  const extras = dbContentExtras(repoRoot, sha);
  const declaration = declarationKey(session);
  const sql = inputs.filter(isDbTree);
  const key = keyOfPaths(session.index, sql, { ...extras, 'base-ref': ref, declaration: declaration ?? 'unreadable' });
  const result = await scopedStep(session, records, {
    path: 'db', step: 'db-rules', key, reuse: diff && extras !== null && declaration !== null,
    inputs: [...sql, 'hfs.json'], store: () => extras !== null && declaration !== null,
    compute: async () => JSON.parse(JSON.stringify(await checkDatabaseContent({ repoRoot, files: [...tracked], base }))) as JsonValue,
    compact: (found) => (found as unknown as CheckFinding[]).map(compact),
  });
  return { ...result, inputs };
}
