// Inputs of the independent migration drift step in a build.
import { mergeBase } from '../runtime/scripts/api/git/merge-base.mjs';
import { runGit } from '../runtime/scripts/api/git/lib.mjs';
import { defaultGit } from '../runtime/scripts/hfs/rules/database-migrations.mjs';
import { hashText } from './hash.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { lockClosureOf, readsContext } from './package-closure.mjs';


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
export function dbKeyExtras(repoRoot: string, base: string): Record<string, string> | null {
  const judge = judgeDigest(repoRoot, [new URL('./drift-inputs.mjs', import.meta.url)]);
  if (judge === null) return null;
  const context = readsContext(repoRoot, () => undefined);
  const typescript = lockClosureOf(repoRoot, ['typescript']).map((install) => context.packageDigest(install)).join(',');
  return { judge, typescript, 'base-inputs': baseInputs(repoRoot, base), 'head-inputs': baseInputs(repoRoot, 'HEAD'), release: previousRelease(repoRoot) };
}
