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
import { readCacheDir } from './trust.mjs';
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

/** A record without the stamp the session writes, to compare what was judged. */
const bare = (records: readonly CacheRecord[]) => records.map(({ under: _under, ...record }) => record);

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

test('a run killed after a family finished keeps its records: the next plain run is diff against them and the committed folder was never touched', (t) => {
  const { root, open } = world(t);
  const killed = open();
  assert.deepEqual(killed.decide('lint'), { mode: 'full', reason: 'no cache in the tree' });
  killed.replace('check/lint', [rec('a.ts', 'x\n'), rec('b.ts', 'y\n')], { depth: 3 });
  assert.equal(fs.existsSync(path.join(root, '.starcistacks')), false, 'nothing reached the cache folder before the flush');
  const next = open();
  const decision = next.decide('lint');
  assert.equal(decision.mode, 'diff');
  assert.match(decision.reason, /interrupted run/u);
  assert.deepEqual(next.records('check/lint').map((record) => record.path), ['a.ts', 'b.ts']);
  assert.equal(next.decide('sonar').mode, 'full', 'a family the killed run never reached still runs in full');
});

test('a run killed in the middle of a family keeps what it had judged, and the half-written line is ignored', (t) => {
  const { open } = world(t);
  const killed = open();
  const journal = killed.journal?.('check/lint', 'rec');
  assert.ok(journal !== undefined);
  journal.append([recordLine(rec('be', 'program one', 'tsc'))]);
  journal.append([recordLine(rec('fe/apps/web', 'program two', 'tsc'))]);
  fs.appendFileSync(journal.file, recordLine(rec('packages/x', 'program three', 'tsc')).slice(0, 30));
  const next = open();
  assert.equal(next.decide('lint').mode, 'diff');
  assert.deepEqual(next.records('check/lint').map((record) => record.path).sort(), ['be', 'fe/apps/web']);
});

test('entries journaled under other fingerprint parts are not served, and a committed cache from other parts is replaced by the entries of the parts now', (t) => {
  const { root, journal, open } = world(t);
  const seed = open({ fingerprint: fingerprint('p1') });
  seed.replace('check/lint', [rec('a.ts', 'old\n')], { depth: 3 });
  seed.flush();
  fs.rmSync(journal, { recursive: true, force: true });
  const killed = open({ fingerprint: fingerprint('p2') });
  assert.equal(killed.decide('lint').mode, 'full', 'the part the family reads differs: full');
  killed.replace('check/lint', [rec('a.ts', 'x\n')], { depth: 3 });
  const rescued = open({ fingerprint: fingerprint('p2') });
  assert.equal(rescued.decide('lint').mode, 'diff');
  assert.deepEqual(bare(rescued.records('check/lint')), [rec('a.ts', 'x\n')], 'only the entries computed under the parts now: the committed record is of the old parts');
  const stale = open({ fingerprint: fingerprint('p3') });
  assert.equal(stale.decide('lint').mode, 'full', 'a third set of parts reads neither');
  assert.ok(fs.existsSync(path.join(root, '.starcistacks/cache/check/lint')));
});

test('at the end of a run the journal is compacted into the committed files, byte for byte what a run without one writes, and removed', (t) => {
  const journaled = world(t);
  const plain = world(t);
  const records = [rec('a.ts', 'x\n'), rec('b.ts', 'y\n', 'prettier', [{ path: 'b.ts', line: 1, column: 1, rule: 'HFS_FORMAT', message: 'm' }])];
  const killed = journaled.open();
  killed.journal?.('check/lint', 'rec')?.append(records.map(recordLine));
  const finishing = journaled.open();
  finishing.replace('check/lint', finishing.records('check/lint'), { depth: 3 });
  const flushed = finishing.flush();
  assert.deepEqual(flushed.warnings, []);
  assert.deepEqual(journalFolders(journaled.journal), [], 'the journal of a committed folder is removed');
  const normal = plain.open({ journalRoot: false });
  normal.replace('check/lint', records, { depth: 3 });
  normal.flush();
  const files = (root: string): Array<[string, string]> => [...readCacheDir(root)].sort(([a], [b]) => (a < b ? -1 : 1));
  assert.deepEqual(files(journaled.root), files(plain.root));
  assert.equal(files(journaled.root).some(([file]) => file.includes('.tmp-')), false, 'no temp file of the atomic writes is left');
  assert.ok(flushed.written.includes('.starcistacks/cache/fingerprint.jsonl'), 'what the run wrote is still reported, for the cache verdict');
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

test('CI neither writes nor reads a journal: only the cache at the trusted base is trusted', (t) => {
  const { journal, open } = world(t);
  const host = open();
  host.replace('check/lint', [rec('a.ts', 'x\n')], { depth: 3 });
  assert.equal(journalFolders(journal).length, 1);
  const trust = { kind: 'base' as const, reason: 'the cache at abc', base: 'abc', files: (): ReadonlyMap<string, string> => new Map() };
  const ci = open({ trust, env: { CI: 'true' } });
  assert.equal(ci.journal?.('check/lint', 'rec'), undefined, 'no journal is opened');
  assert.deepEqual(ci.journaled?.('check/lint', ''), [], 'nothing is read back');
  assert.deepEqual(ci.records('check/lint'), [], 'the journaled records are not the base cache');
  assert.equal(ci.decide('lint').mode, 'full');
});

test('a forged record that reaches the committed cache through a journal is caught like any forged record: CI recomputes and compares', (t) => {
  const { open } = world(t);
  const host = open();
  const forged = rec('a.ts', 'x\n', 'prettier');
  host.journal?.('check/lint', 'rec')?.append([recordLine(forged)]);
  const next = open();
  next.replace('check/lint', next.records('check/lint'), { depth: 3 });
  next.flush();
  const trust = { kind: 'base' as const, reason: 'the cache at abc', base: 'abc', files: (): ReadonlyMap<string, string> => new Map() };
  const ci = open({ trust, env: { CI: 'true' }, journalRoot: false });
  ci.replace('check/lint', [rec('a.ts', 'x\n', 'prettier', [{ path: 'a.ts', line: 1, column: 1, rule: 'HFS_FORMAT', message: 'real finding' }])], { depth: 3 });
  const flushed = ci.flush();
  assert.deepEqual(flushed.written, [], 'CI writes nothing');
  assert.equal(ci.verdicts().some((verdict) => verdict.code === 'HFS_CHECK_CACHE_FORGED'), true, 'the committed record that says clean where the check finds something is forged');
});

