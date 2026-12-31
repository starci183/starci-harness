// What a flush prunes from the committed cache: the files of a folder no family writes any more, and the records of paths the tree no longer holds in the
// folders the run did not rewrite (cache/prune.mts). A folder the run replaced is exact already; a current record of an existing path is never touched.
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
import { pathExists, pruneVerdict } from './prune.mjs';
import type { CacheRecord, FingerprintPart } from './types.mjs';

const PORTABLE = { parts: [{ name: 'hfs', sha256: 'h1' }] as FingerprintPart[], portable: true, localReasons: [] };
const rec = (file: string, step = 'prettier'): CacheRecord => ({ path: file, step, hash: hashText(file), findings: [] });

test('a path exists when it is the root, a tracked file or a folder holding one', () => {
  const tree = ['be/src/a.ts', 'README.md'];
  assert.deepEqual(['.', 'be', 'be/src', 'be/src/a.ts', 'README.md'].map((file) => pathExists(file, tree)), [true, true, true, true, true]);
  assert.deepEqual(['b', 'be/src/b.ts', 'fe'].map((file) => pathExists(file, tree)), [false, false, false]);
});

test('a record file of a folder no family writes is removed; one of a family keeps the records of paths that still exist', () => {
  const tree = ['a.ts', 'be/x.ts'];
  assert.equal(pruneVerdict('check/retired-step/root.jsonl', serializeRecords([rec('a.ts')]), tree).action, 'remove');
  assert.equal(pruneVerdict('old-folder/root.jsonl', serializeRecords([rec('a.ts')]), tree).action, 'remove');
  assert.equal(pruneVerdict('check/hfs/root.jsonl', serializeRecords([rec('a.ts'), rec('be/x.ts')]), tree).action, 'keep');
  assert.equal(pruneVerdict('check/hfs/root.jsonl', serializeRecords([rec('gone.ts')]), tree).action, 'remove');
  const mixed = pruneVerdict('check/hfs/root.jsonl', serializeRecords([rec('a.ts'), rec('gone.ts')]), tree);
  assert.equal(mixed.action, 'rewrite');
  assert.equal(mixed.action === 'rewrite' ? mixed.text : '', serializeRecords([rec('a.ts')]));
  assert.equal(pruneVerdict('test-coverage/be/root.jsonl', serializeRecords([rec('be/x.ts')]), tree).action, 'remove', 'the unit specs keep theirs outside git');
  assert.equal(pruneVerdict('check/audit/root.jsonl', serializeRecords([rec('some-program')]), tree).action, 'keep', 'a family keyed by a name of its own is never judged by path');
  assert.equal(pruneVerdict('sonar-baseline/x.jsonl', serializeRecords([rec('whatever')]), tree).action, 'keep');
  assert.equal(pruneVerdict('lint/packages.jsonl', serializeRecords([rec('../packages/x/a.ts', 'imports')]), tree).action, 'remove', 'a lint record outside the folder of a side is read by nobody');
  assert.equal(pruneVerdict('lint/be/.beside/packages.jsonl', serializeRecords([rec('../packages/x/a.ts', 'imports')]), tree).action, 'keep');
  assert.equal(pruneVerdict('check/hfs/root.jsonl', 'not a record\n', tree).action, 'keep', 'a file that does not parse is left to the trust check');
});

test('a flush prunes what the run did not rewrite and leaves the folder the run replaced as it judged it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-prune-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.ts'), 'x\n');
  const base = path.join(root, '.starcistacks/cache');
  const put = (file: string, records: readonly CacheRecord[]): void => { fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true }); fs.writeFileSync(path.join(base, file), serializeRecords(records)); };
  put('check/hfs/root.jsonl', [rec('a.ts', 'hfs'), rec('deleted.ts', 'hfs')]);
  put('check/secrets/root.jsonl', [rec('a.ts', 'secrets')]);
  put('check/retired/root.jsonl', [rec('a.ts')]);
  put('check/format/root.jsonl', [rec('a.ts')]);
  fs.writeFileSync(path.join(base, 'fingerprint.jsonl'), serializeFingerprint(PORTABLE.parts));
  const session = createDiskSession({ root, tracked: ['a.ts'], env: {}, progress: silentProgress, fingerprint: PORTABLE, journalRoot: false });
  session.replace('check/audit', [rec('a.ts')], { depth: 3 });
  const flushed = session.flush();
  assert.deepEqual(flushed.warnings, []);
  const text = (file: string): string | undefined => { try { return fs.readFileSync(path.join(base, file), 'utf8'); } catch { return undefined; } };
  assert.equal(text('check/hfs/root.jsonl'), serializeRecords([rec('a.ts', 'hfs')]), 'the record of a deleted file is gone, the other stays');
  assert.deepEqual([text('check/secrets/root.jsonl'), text('check/format/root.jsonl')], [undefined, undefined], 'what an app still commits of a step that keeps nothing is gone');
  assert.equal(text('check/retired/root.jsonl'), undefined, 'a folder no family writes is gone');
  assert.equal(text('check/audit/root.jsonl')?.replace(/,"under":"[0-9a-f]{16}"/u, ''), serializeRecords([rec('a.ts')]));
});
