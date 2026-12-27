// prune.mts - what a flush removes from the committed cache that no family will ever read again (contexts/lane/cache/what.yaml): the record files of a folder no family
// writes any more (a retired step), and, in the folders of the families whose record `path` names a file or a folder of the tree, the records of a path that
// no longer exists (a deleted file, a removed package). A folder a run replaced is already exactly what the run judged and never reaches this: only the folders of
// families that did not run in this invocation can hold such leftovers. The records of another cache format are replaced as a whole by the fingerprint's `cache-format` part
// (session.mts), so they need no rule here.
import { parseRecords, serializeRecords } from './jsonl.mjs';
import { familyOfFolder } from './fingerprint.mjs';
import type { CacheRecord, FamilyId } from './types.mjs';

/** The top-level folders of the cache a family writes. */
const OWNED_HEADS: ReadonlySet<string> = new Set(['check', 'lint', 'test-coverage', 'sonar-baseline', 'codecov-baseline']);

/** The families whose records are keyed by a repository path (a file, or the side or folder a family judged); the others key theirs by a name of their own (lint's are relative to a side). */
const PATH_KEYED: ReadonlySet<FamilyId> = new Set(['hfs', 'secrets', 'format']);

/** What a flush does with a record file it did not write this run. */
export type PruneVerdict = { readonly action: 'keep' } | { readonly action: 'remove' } | { readonly action: 'rewrite'; readonly text: string };

/** Whether `path` names something of the tree: the root, a tracked file, or a folder holding one. */
export function pathExists(path: string, paths: readonly string[]): boolean {
  if (path === '.' || path === '') return true;
  const folder = `${path}/`;
  return paths.some((file) => file === path || file.startsWith(folder));
}

/**
 * The verdict on one record file of the cache, by its path under the cache folder (`check/hfs/be.jsonl`) and its text: remove it when its folder is no family's
 * (`check/<a step that is gone>`, a top-level folder nobody writes), else, for a path-keyed family, drop the records of paths the tree no longer holds
 * (the file is removed when none is left, rewritten when some are). Pure: `paths` is the tracked tree.
 */
export function pruneVerdict(rel: string, text: string, paths: readonly string[]): PruneVerdict {
  const parts = rel.split('/');
  const head = parts[0] ?? '';
  if (!OWNED_HEADS.has(head)) return { action: 'remove' };
  const family = familyOfFolder(parts.slice(0, head === 'check' || head === 'lint' ? 2 : 1).join('/'));
  // the records of the lint lie in the folder of a side; a file right under `lint/` was written before `.beside` (jsonl.mts areaOf) and is read by nobody
  if (head === 'lint' && parts.length === 2) return { action: 'remove' };
  if (family === null) return head === 'check' ? { action: 'remove' } : { action: 'keep' };
  if (!PATH_KEYED.has(family)) return { action: 'keep' };
  const parsed = parseRecords(text);
  if (parsed.invalid > 0) return { action: 'keep' };
  const kept = parsed.records.filter((record: CacheRecord) => record.path.startsWith('.rules/') || pathExists(record.path, paths));
  if (kept.length === parsed.records.length) return { action: 'keep' };
  return kept.length === 0 ? { action: 'remove' } : { action: 'rewrite', text: serializeRecords(kept) };
}
