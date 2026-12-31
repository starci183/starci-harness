// The journal of the app check cache (contexts/work/lane.md): what a family judges is appended while it runs, so a run killed at any moment keeps
// it, and the next run reads it back like records when its fingerprint and content key still match. A torn last line is dropped, writers never share a file, a run that
// ends compacts the journal into the committed files byte for byte as a run without one, and CI neither writes nor reads a journal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSink, journaledRaw, journaledRecords, journalFolders, writeAtomic } from './journal.mjs';
import { createDiskSession } from './session.mjs';
import { silentProgress } from './progress.mjs';
import { hashText } from './hash.mjs';
import { recordLine } from './jsonl.mjs';
import type { CacheRecord, FingerprintPart } from './types.mjs';

const parts = (prettier: string): FingerprintPart[] => [{ name: 'cache-format', sha256: 'f1' }, { name: 'a part every family reads', sha256: prettier }];
const fingerprint = (prettier = 'p1') => ({ parts: parts(prettier), portable: true, localReasons: [] });
const rec = (file: string, text: string, step = 'prettier', findings: CacheRecord['findings'] = []): CacheRecord => ({ path: file, step, hash: hashText(text), findings });

/** A work tree on disk and a journal folder beside it, both removed at the end of the test. */
function world(t: test.TestContext, files: Record<string, string> = { 'a.ts': 'x\n', 'b.ts': 'y\n' }): { root: string; journal: string; open: (extra?: object) => ReturnType<typeof createDiskSession> } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-journal-root-'));
  const journal = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-journal-dir-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(journal, { recursive: true, force: true });
  });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const open = (extra: object = {}): ReturnType<typeof createDiskSession> => createDiskSession({ root, tracked: Object.keys(files), env: {}, progress: silentProgress, fingerprint: fingerprint(), journalRoot: journal, ...extra });
  return { root, journal, open };
}

test('only the exact current journal header is read', (t) => {
  const { journal } = world(t);
  const dir = path.join(journal, 'check', 'lint');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'run1-inc.jsonl');
  const line = recordLine(rec('a.ts', 'x'));
  const header = { kind: 'rec', fp: 'fp', ctx: '' };
  fs.writeFileSync(file, JSON.stringify(header) + '\n' + line + '\n');
  assert.equal(journaledRecords(dir, 'fp').length, 1);
  fs.writeFileSync(file, JSON.stringify({ ...header, extra: true }) + '\n' + line + '\n');
  assert.deepEqual(journaledRecords(dir, 'fp'), []);
});

test('a torn last line, a foreign fingerprint and a damaged header are never read; the lines before the tear stand', (t) => {
  const { journal } = world(t);
  const dir = path.join(journal, 'check', 'lint');
  const sink = createSink(path.join(dir, 'run1-inc.jsonl'), { kind: 'rec', fp: 'fp1', ctx: '' });
  const [one, two] = [rec('a.ts', 'x\n'), rec('b.ts', 'y\n')];
  sink.append([recordLine(one)]);
  sink.append([recordLine(two)]);
  fs.appendFileSync(sink.file, recordLine(rec('c.ts', 'z\n')).slice(0, 20));
  assert.deepEqual(journaledRecords(dir, 'fp1').map((record) => record.path), ['a.ts', 'b.ts'], 'the torn third line is dropped');
  assert.deepEqual(journaledRecords(dir, 'fp2'), [], 'entries written under other fingerprint parts are not read');
  fs.writeFileSync(path.join(dir, 'run0-inc.jsonl'), '{"kind":"re');
  assert.equal(journaledRecords(dir, 'fp1').length, 2, 'a file whose header was torn is skipped whole');
  const raw = createSink(path.join(dir, 'run2-raw-x.jsonl'), { kind: 'raw', fp: 'fp1', ctx: 'c1' });
  raw.append(['{"key":"a.ts","messages":[]}']);
  fs.appendFileSync(raw.file, '{"key":"b.ts","mess');
  assert.deepEqual(journaledRaw(dir, 'fp1', 'c1'), [{ key: 'a.ts', messages: [] }]);
  assert.deepEqual(journaledRaw(dir, 'fp1', 'c2'), [], 'another content key is another tree');
});

test('parallel writers append to files of their own, and the reader serves both, later after earlier', (t) => {
  const { journal } = world(t);
  const dir = path.join(journal, 'check', 'lint');
  const first = createSink(path.join(dir, 'run1-inc.jsonl'), { kind: 'rec', fp: 'fp', ctx: '' });
  const second = createSink(path.join(dir, 'run2-inc.jsonl'), { kind: 'rec', fp: 'fp', ctx: '' });
  for (let at = 0; at < 20; at += 1) {
    first.append([recordLine(rec(`one-${String(at)}.ts`, `one ${String(at)}`, 'tsc'))]);
    second.append([recordLine(rec(`two-${String(at)}.ts`, `two ${String(at)}`, 'tsc'))]);
  }
  second.append([recordLine({ ...rec('one-3.ts', 'newer', 'tsc') })]);
  const read = journaledRecords(dir, 'fp');
  assert.equal(read.length, 41);
  assert.equal(read.filter((record) => record.path.startsWith('one-')).length, 21);
  assert.equal(read.at(-1)?.hash, hashText('newer'), 'the later run is read after the earlier');
  assert.deepEqual(journalFolders(journal), ['check/lint']);
});

test('the files of the cache are written by a temp file and a rename: a kill between them leaves the old file, and the next flush sweeps the temp', (t) => {
  const { root, open } = world(t);
  const target = path.join(root, '.starcistacks/cache/check/lint/root.jsonl');
  writeAtomic(target, 'one\n');
  assert.equal(fs.readFileSync(target, 'utf8'), 'one\n');
  fs.writeFileSync(`${target}.tmp-4242`, 'half');
  const session = open({ journalRoot: false });
  session.replace('check/lint', [rec('a.ts', 'x\n')], { depth: 3 });
  session.flush();
  assert.equal(fs.existsSync(`${target}.tmp-4242`), false);
});
