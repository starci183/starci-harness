// prune.mts - what a flush removes from the committed cache that no family will ever read again (contexts/work/lane.md): the record files of a folder no family
// writes any more (a retired step). The records of another cache format are replaced as a whole by the fingerprint's `cache-format` part (session.mts), so they need no
// rule here.
import { familyOfFolder } from './fingerprint.mjs';

/** The top-level folders of the cache a family writes. */
const OWNED_HEADS: ReadonlySet<string> = new Set(['check', 'lint', 'sonar-baseline', 'codecov-baseline']);

/** Whether the record file at `rel` under the cache folder (`check/audit/be.jsonl`) lies in a folder no family writes (`check/<a step that is gone>`, a top-level folder nobody knows). */
export function isRetired(rel: string): boolean {
  const parts = rel.split('/');
  const head = parts[0] ?? '';
  if (!OWNED_HEADS.has(head)) return true;
  // the records of the lint lie in the folder of a side; a file right under `lint/` was written before `.beside` (jsonl.mts areaOf) and is read by nobody
  if (head === 'lint' && parts.length === 2) return true;
  return head === 'check' && familyOfFolder(parts.slice(0, 2).join('/')) === null;
}
