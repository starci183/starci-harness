// What a flush prunes from the committed cache: the files of a folder no family writes any more (cache/prune.mts). A folder the run replaced is exact already.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serializeFingerprint } from './fingerprint.mjs';
import { createDiskSession } from './session.mjs';
import { silentProgress } from './progress.mjs';
import { serializeRecords } from './jsonl.mjs';
import { hashText } from './hash.mjs';
import { isRetired } from './prune.mjs';
import type { CacheRecord, FingerprintPart } from './types.mjs';

const PORTABLE = { parts: [{ name: 'hfs', sha256: 'h1' }] as FingerprintPart[], portable: true, localReasons: [] };
const rec = (file: string, step = 'prettier'): CacheRecord => ({ path: file, step, hash: hashText(file), findings: [] });

test('a record file of a folder no family writes is retired; the folders of a family are not', () => {
  for (const gone of ['check/retired-step/root.jsonl', 'check/hfs/root.jsonl', 'check/types/root.jsonl', 'old-folder/root.jsonl', 'test-coverage/be/root.jsonl', 'lint/packages.jsonl']) assert.equal(isRetired(gone), true, gone);
  for (const kept of ['check/audit/root.jsonl', 'sonar-baseline/x.jsonl', 'codecov-baseline/x.jsonl', 'lint/be/src.jsonl', 'lint/be/.beside/packages.jsonl']) assert.equal(isRetired(kept), false, kept);
});

test('a flush prunes what the run did not rewrite and leaves the folder the run replaced as it judged it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-prune-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.ts'), 'x\n');
  const base = path.join(root, '.starcistacks/cache');
  const put = (file: string, records: readonly CacheRecord[]): void => { fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true }); fs.writeFileSync(path.join(base, file), serializeRecords(records)); };
  put('check/hfs/root.jsonl', [rec('a.ts', 'hfs')]);
  put('check/secrets/root.jsonl', [rec('a.ts', 'secrets')]);
  put('check/retired/root.jsonl', [rec('a.ts')]);
  put('check/format/root.jsonl', [rec('a.ts')]);
  fs.writeFileSync(path.join(base, 'fingerprint.jsonl'), serializeFingerprint(PORTABLE.parts));
  const session = createDiskSession({ root, tracked: ['a.ts'], env: {}, progress: silentProgress, fingerprint: PORTABLE, journalRoot: false });
  session.replace('check/audit', [rec('a.ts')], { depth: 3 });
  const flushed = session.flush();
  assert.deepEqual(flushed.warnings, []);
  const text = (file: string): string | undefined => { try { return fs.readFileSync(path.join(base, file), 'utf8'); } catch { return undefined; } };
  assert.equal(text('check/hfs/root.jsonl'), undefined, 'the molds keep no record');
  assert.deepEqual([text('check/secrets/root.jsonl'), text('check/format/root.jsonl')], [undefined, undefined], 'what an app still commits of a step that keeps nothing is gone');
  assert.equal(text('check/retired/root.jsonl'), undefined, 'a folder no family writes is gone');
  assert.equal(text('check/audit/root.jsonl')?.replace(/,"under":"[0-9a-f]{16}"/u, ''), serializeRecords([rec('a.ts')]));
});
