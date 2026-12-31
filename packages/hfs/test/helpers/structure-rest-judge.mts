// structure-rest-judge.mts - one structure pass with the rules judged here or apart, for the specs of cache/structure-judge.mts (cache/check-structure-judge*.heavy.spec.mts).
import assert from 'node:assert/strict';
import { analyseStructure, HFS_FOLDER, SECRETS_FOLDER, type JudgeInput, type judgeStructure, type PassResult } from '../../cache/hfs-family.mjs';
import { silentProgress } from '../../cache/progress.mjs';
import { createDiskSession } from '../../cache/session.mjs';
import type { CacheRecord, FamilyReport } from '../../cache/types.mjs';
import { trackedFiles } from '../../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../../managed/index.mjs';
import { PORTABLE } from './check-cache-structure-support.mjs';
import { analysisNodeParallel } from './structure-rest-node.mjs';

export type Judge = (session: Parameters<typeof judgeStructure>[0], input: JudgeInput, analyses: Parameters<typeof judgeStructure>[2]) => Promise<PassResult>;

/** One structure pass over `root` with the rules judged by `judge`; what it answered, what it asked to be kept and what the flush wrote. */
export async function passWith(root: string, judge: Judge, extra: Partial<JudgeInput> = {}): Promise<{ pass: PassResult; records: Record<string, readonly CacheRecord[]>; reports: readonly FamilyReport[] }> {
  const tracked = trackedFiles(root);
  const session = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const input: JudgeInput = { repoRoot: root, tracked, hfs: true, secrets: true, presets: bundledPresets(), harness: { version: '0.0.0' }, execute: analysisNodeParallel(), ...extra };
  const pass = await judge(session, input, await analyseStructure(session, input));
  const records = { [HFS_FOLDER]: session.records(HFS_FOLDER), [SECRETS_FOLDER]: session.records(SECRETS_FOLDER) };
  assert.deepEqual(session.flush().warnings, []);
  return { pass, records, reports: session.reports };
}
