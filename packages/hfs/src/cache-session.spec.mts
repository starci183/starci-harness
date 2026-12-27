import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDiskSession } from '../cache/session.mjs';
import { silentProgress, createProgress, elapsedText } from '../cache/progress.mjs';
import { fingerprintDifferences, parseFingerprint, serializeFingerprint } from '../cache/fingerprint.mjs';
import { diffIndex } from '../cache/content-index.mjs';
import { resolveTrust, readCacheAt, verifyCommitted, FORGED, STALE, MISSING } from '../cache/trust.mjs';
import { hashText } from '../cache/hash.mjs';
import { git } from '../cache/git.mjs';
import { toolCacheDir } from '../cache/run-log.mjs';
import { SPEC_STEP, specKey } from '../cache/test-family.mjs';
import { recordLine, toLazyRecord } from '../cache/jsonl.mjs';
import type { CacheRecord, FingerprintPart } from '../cache/types.mjs';

const PORTABLE = { parts: [{ name: 'hfs', sha256: 'h1' }] as FingerprintPart[], portable: true, localReasons: [] };
const rec = (file: string, text: string, findings: CacheRecord['findings'] = []): CacheRecord => ({ path: file, step: 'prettier', hash: hashText(text), findings });

function repo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-session-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  git(root, ['init', '-q', '-b', 'main']);
  return root;
}

function commit(root: string, message: string): string {
  git(root, ['add', '-A']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', message]);
  return git(root, ['rev-parse', 'HEAD']).stdout.trim();
}

const options = (root: string, tracked: string[], extra: object = {}) => ({ root, tracked, env: {}, progress: silentProgress, fingerprint: PORTABLE, journalRoot: false as const, ...extra });

/** A record without the stamp the session writes, to compare what was judged. */
const bare = (records: readonly CacheRecord[]) => records.map(({ under: _under, ...record }) => record);

test('a foreign row among current records discards the folder across all shards', (t) => {
  const root = repo({ 'a.ts': 'x', 'src/b.ts': 'y' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = () => createDiskSession(options(root, ['a.ts', 'src/b.ts']));
  const first = open();
  first.replace('check/format', [rec('a.ts', 'x'), rec('src/b.ts', 'y')]);
  first.flush();
  const file = path.join(root, '.starcistacks/cache/check/format/root.jsonl');
  fs.appendFileSync(file, JSON.stringify({ ...rec('c.ts', 'z'), unexpected: true }) + '\n');
  const next = open();
  assert.deepEqual(next.records('check/format'), []);
  next.replace('check/format', [rec('a.ts', 'x')]);
  next.flush();
  assert.equal(open().records('check/format').length, 1);
});

test('a format mismatch discards all incompatible shards even if a different gate runs first', (t) => {
  const root = repo({ 'a.ts': 'x', 'src/b.ts': 'y' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = (shared: string, types: string) => createDiskSession(options(root, ['a.ts', 'src/b.ts'], {
    fingerprint: { ...PORTABLE, parts: [{ name: 'cache-format', sha256: shared }, { name: 'cache-format:types', sha256: types }] },
  }));
  const first = open('app', 'old');
  first.replace('check/types', [rec('a.ts', 'x'), rec('src/b.ts', 'y')]);
  first.replace('check/format', [rec('a.ts', 'x')]);
  first.replace('test-coverage', [rec('a.ts', 'x')]);
  first.replace('sonar-baseline', [rec('a.ts', 'x')]);
  const shards = first.flush().written.filter((file) => file.includes('/check/types/'));
  assert.ok(shards.length >= 2);
  const changed = open('app', 'new');
  assert.equal(changed.decide('types').mode, 'full');
  assert.deepEqual(changed.records('check/types'), []);
  assert.equal(changed.decide('format').mode, 'diff');
  assert.equal(changed.records('test-coverage').length, 1);
  changed.replace('check/format', changed.records('check/format'));
  const dropped = changed.flush();
  assert.deepEqual([...dropped.removed].sort(), shards.sort());
  assert.equal(fs.existsSync(path.join(root, '.starcistacks/cache/check/types/made-under.parts')), false);
  const restored = open('app', 'old');
  assert.deepEqual(restored.records('check/types'), [], 'switching back must not resurrect old records');
  const all = open('next', 'new');
  assert.deepEqual(all.records('test-coverage'), []);
  assert.equal(all.decide('format').mode, 'full');
  all.flush();
  const after = open('next', 'new');
  assert.deepEqual(after.records('check/format'), []);
  assert.deepEqual(after.records('test-coverage'), []);
  assert.equal(after.records('sonar-baseline').length, 1, 'a baseline is not a check result');
  after.replace('check/types', [rec('a.ts', 'x')]);
  after.flush();
  assert.equal(open('next', 'new').records('check/types').length, 1);
});

test('a tree with no cache runs full, writes the records byte-stably and the next run is diff', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = createDiskSession(options(root, ['a.ts']));
  assert.deepEqual(first.decide('format'), { mode: 'full', reason: 'no cache in the tree' });
  first.replace('check/format', [rec('a.ts', 'x\n')], { depth: 3 });
  const written = first.flush();
  assert.ok(written.written.includes('.starcistacks/cache/check/format/root.jsonl'));
  assert.ok(written.written.includes('.starcistacks/cache/fingerprint.jsonl'));
  const bytes = fs.readFileSync(path.join(root, '.starcistacks/cache/check/format/root.jsonl'), 'utf8');
  const second = createDiskSession(options(root, ['a.ts']));
  assert.equal(second.decide('format').mode, 'diff');
  assert.equal(second.records('check/format').length, 1);
  second.replace('check/format', second.records('check/format'), { depth: 3 });
  assert.deepEqual(second.flush().written, []);
  assert.equal(fs.readFileSync(path.join(root, '.starcistacks/cache/check/format/root.jsonl'), 'utf8'), bytes);
});

test('--fresh, a bypass run and a differing part each force a full run of the families that read it, with their reason', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('check/format', [rec('a.ts', 'x\n')]);
  seed.flush();
  assert.equal(createDiskSession(options(root, ['a.ts'], { full: new Set(['format']) })).decide('format').reason, '--fresh');
  assert.equal(createDiskSession(options(root, ['a.ts'], { full: new Set(['format']) })).decide('lint').mode, 'diff');
  const bypass = createDiskSession({ ...options(root, ['a.ts']), bypass: true });
  assert.equal(bypass.decide('lint').mode, 'full');
  assert.equal(bypass.writes, false);
  const changed = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [{ name: 'hfs', sha256: 'h2' }] } }));
  assert.equal(changed.decide('hfs').mode, 'diff', 'the structure checks key on their own code and on what they read');
  assert.equal(changed.decide('lint').mode, 'diff', 'the records of the lint say which code of the canons and of hfs judged them');
  const linter = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts, { name: 'judge:lint', sha256: 'j2' }] } }));
  assert.match(linter.decide('lint').reason, /the lint parts of the fingerprint differ \(judge:lint\)/);
  const format = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts, { name: 'cache-format', sha256: '2' }] } }));
  assert.match(format.decide('hfs').reason, /the hfs parts of the fingerprint differ \(cache-format\)/);
  assert.equal(changed.decide('format').mode, 'diff');
  const toolchain = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts, { name: 'lock:lint', sha256: 'eslint-2' }] } }));
  assert.match(toolchain.decide('lint').reason, /the lint parts of the fingerprint differ \(lock:lint\)/);
  assert.equal(toolchain.decide('hfs').mode, 'diff');
  const local = createDiskSession(options(root, ['a.ts'], { fingerprint: { parts: [], portable: false, localReasons: ['@starci/x is linked'] } }));
  assert.match(local.decide('lint').reason, /no portable fingerprint, nothing is written/);
  assert.equal(local.writes, false);
});

test('the full set used by --fresh writes refreshed records through the existing normal session', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('check/format', [rec('a.ts', 'x\n')]);
  seed.flush();
  const refresh = createDiskSession(options(root, ['a.ts'], { full: new Set(['format']) }));
  assert.equal(refresh.decide('format').mode, 'full');
  assert.equal(refresh.decide('lint').mode, 'diff');
  assert.equal(refresh.writes, true);
  const fresh = rec('a.ts', 'x\n', [{ path: 'a.ts', line: 1, column: 1, rule: 'fresh-result', message: 'newly judged result' }]);
  refresh.replace('check/format', [fresh]);
  assert.ok(refresh.flush().written.includes('.starcistacks/cache/check/format/root.jsonl'));
  const next = createDiskSession(options(root, ['a.ts']));
  assert.equal(next.decide('format').mode, 'diff');
  assert.deepEqual(bare(next.records('check/format')), [fresh]);
});

test('a differing part leaves the folders a run did not rewrite beside the parts they were made under', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('check/format', [rec('a.ts', 'x\n')]);
  seed.replace('check/hfs', [rec('a.ts', 'x\n')]);
  seed.replace('lint/be', [rec('a.ts', 'x\n')]);
  seed.flush();
  const next = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [{ name: 'hfs', sha256: 'h2' }, { name: 'judge:lint', sha256: 'j2' }] } }));
  next.replace('check/format', [rec('a.ts', 'x\n')]);
  next.flush();
  assert.ok(fs.existsSync(path.join(root, '.starcistacks/cache/check/format/root.jsonl')));
  assert.equal(fs.existsSync(path.join(root, '.starcistacks/cache/check/hfs/made-under.parts')), false, 'the structure checks do not read the part: their records are still of now');
  assert.ok(fs.existsSync(path.join(root, '.starcistacks/cache/lint/be/made-under.parts')), 'another code decided what the lint judges and records, so its records are of the old parts');
  assert.deepEqual(parseFingerprint(fs.readFileSync(path.join(root, '.starcistacks/cache/fingerprint.jsonl'), 'utf8')), [{ name: 'hfs', sha256: 'h2' }, { name: 'judge:lint', sha256: 'j2' }]);
});

test('a file edited while the run read it gets no record', (t) => {
  const root = repo({ 'a.ts': 'x\n', 'b.ts': 'y\n', 'c.ts': 'z\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const session = createDiskSession(options(root, ['a.ts', 'b.ts', 'c.ts']));
  fs.writeFileSync(path.join(root, 'a.ts'), 'edited\n');
  fs.writeFileSync(path.join(root, 'c.ts'), 'edited\n');
  assert.equal(session.unchanged(['a.ts']), false);
  assert.equal(session.unchanged(['b.ts']), true);
  session.replace('check/format', [rec('a.ts', 'x\n'), rec('b.ts', 'y\n'), rec('c.ts', 'edited\n')]);
  session.flush();
  const text = fs.readFileSync(path.join(root, '.starcistacks/cache/check/format/root.jsonl'), 'utf8');
  assert.ok(text.includes('"b.ts"') && !text.includes('"a.ts"') && !text.includes('"c.ts"'));
});

test('flush retains a stable tracked spec under its composite key and drops it when the spec changes', (t) => {
  const spec = 'be/src/a.service.spec.ts';
  const root = repo({ [spec]: 'test("a", () => {});\n', 'be/src/a.service.ts': 'export const a = 1;\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tracked = [spec, 'be/src/a.service.ts'];
  const first = createDiskSession(options(root, tracked));
  const hash = specKey({ spec, closure: ['be/src/a.service.ts'], configHash: 'config-1', hashOf: first.index.hashOf });
  const record: CacheRecord = { path: spec, step: SPEC_STEP, hash, findings: [], data: { sources: {} } };
  assert.notEqual(hash, first.index.hashOf(spec));
  first.replace('test-coverage', [record]);
  assert.deepEqual(first.flush().warnings, []);
  const second = createDiskSession(options(root, tracked));
  assert.deepEqual(bare(second.records('test-coverage')), [record]);
  second.replace('test-coverage', second.records('test-coverage'));
  assert.deepEqual(second.flush().written, []);
  fs.appendFileSync(path.join(root, spec), '// edited during the run\n');
  second.flush();
  assert.deepEqual(createDiskSession(options(root, tracked)).records('test-coverage'), []);
});

test('stamping coverage keeps its data lazy and its full line current through flush and reload', (t) => {
  const spec = 'be/src/a.service.spec.ts';
  const root = repo({ [spec]: 'test("a", () => {});\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = () => createDiskSession(options(root, [spec]));
  const session = open();
  const record: CacheRecord = {
    path: spec, step: SPEC_STEP, hash: hashText('composite'),
    findings: [{ path: spec, line: 1, column: 2, rule: 'coverage', message: 'measured' }],
    data: { reads: { files: ['example.ts'], packages: [] }, sources: { 'a.ts': { s: [[1, 2, 3]] } } },
  };
  const folder = 'test-coverage';
  session.replace(folder, [toLazyRecord(record)]);
  const [held] = session.records(folder);
  assert.ok(held?.under);
  assert.equal(typeof Object.getOwnPropertyDescriptor(held, 'data')?.get, 'function');
  const expected = { ...record, under: held.under };
  assert.deepEqual(held, expected);
  assert.equal(recordLine(held), recordLine(expected));
  session.replace(folder, [toLazyRecord({ ...record, under: 'wrong' })]);
  const [updated] = session.records(folder);
  assert.ok(updated);
  assert.equal(typeof Object.getOwnPropertyDescriptor(updated, 'data')?.get, 'function');
  assert.equal(recordLine(updated), recordLine(expected));
  const file = session.flush().written.find((entry) => entry.startsWith('.starcistacks/cache/test-coverage/'));
  assert.ok(file);
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), recordLine(expected) + '\n');
  assert.deepEqual(open().records(folder), [expected]);
});

test('CI still compares composite spec records with the trusted result and rejects forged findings', (t) => {
  const spec = 'be/src/a.service.spec.ts';
  const root = repo({ [spec]: 'test("a", () => {});\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const seed = createDiskSession(options(root, [spec]));
  const hash = specKey({ spec, closure: [], configHash: 'config-1', hashOf: seed.index.hashOf });
  const record: CacheRecord = { path: spec, step: SPEC_STEP, hash, findings: [{ path: spec, line: 1, column: 1, rule: 'result', message: 'computed finding' }] };
  seed.replace('test-coverage', [record]);
  const file = seed.flush().written.find((entry) => entry.startsWith('.starcistacks/cache/test-coverage/'));
  assert.ok(file);
  const base = commit(root, 'trusted spec result');
  const written = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) as CacheRecord;
  fs.writeFileSync(path.join(root, file), JSON.stringify({ ...written, findings: [] }) + '\n');
  commit(root, 'edited result');
  const ci = createDiskSession(options(root, [spec], { env: { CI: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' } }));
  assert.equal(ci.trust.base, base);
  assert.deepEqual(bare(ci.records('test-coverage')), [record]);
  ci.replace('test-coverage', [record]);
  assert.deepEqual(ci.flush().written, []);
  assert.deepEqual(ci.verdicts().map((verdict) => [verdict.code, verdict.level, verdict.path]), [[FORGED, 'error', spec]]);
});

test('a union-merged fingerprint with two digests for one part never matches', () => {
  const merged = parseFingerprint(`${serializeFingerprint([{ name: 'hfs', sha256: 'a' }])}${serializeFingerprint([{ name: 'hfs', sha256: 'b' }])}`);
  assert.deepEqual(fingerprintDifferences(merged, [{ name: 'hfs', sha256: 'a' }]), ['hfs']);
  assert.deepEqual(fingerprintDifferences([{ name: 'a', sha256: '1' }], [{ name: 'a', sha256: '1' }, { name: 'b', sha256: '2' }]), ['b']);
});

test('the content index diff names modified, added and deleted paths; a rename is a deletion and an addition', () => {
  const hashes: Record<string, string> = { a: '1', b: 'new', c2: '3' };
  const index = { paths: ['a', 'b', 'c2'], hashOf: (f: string) => hashes[f] };
  assert.deepEqual(diffIndex(index, new Map([['a', '1'], ['b', 'old'], ['c', '3']])), { modified: ['b'], added: ['c2'], deleted: ['c'] });
});

test('CI trusts the cache at the merge-base, not the change own edits', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('check/format', [rec('a.ts', 'x\n')]);
  seed.flush();
  const base = commit(root, 'base');
  git(root, ['checkout', '-q', '-b', 'change']);
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  fs.writeFileSync(path.join(root, '.starcistacks/cache/check/format/root.jsonl'), '{"findings":[],"hash":"forged","path":"a.ts","step":"prettier"}\n');
  commit(root, 'forged');
  const env = { CI: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' };
  const trust = resolveTrust({ root, env });
  assert.equal(trust.kind, 'base');
  assert.equal(trust.base, base);
  assert.equal(readCacheAt(root, base)?.get('check/format/root.jsonl')?.includes('forged'), false);
  const ci = createDiskSession(options(root, ['a.ts'], { env, trust }));
  assert.equal(ci.records('check/format').length, 1);
  assert.equal(ci.records('check/format')[0]?.hash, hashText('x\n'));
  assert.equal(ci.writes, false);
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'schedule' } }).kind, 'none');
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' } }).kind, 'base');
  // a release (candidate or tag) trusts the cache main's CI verified, at its merge-base with the default branch; the nightly verify trusts the tip of the default branch
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/v1' } }).base, base);
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/release/candidate-1.0.0' } }).base, base);
  assert.match(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/v1', STARCI_DEFAULT_BRANCH: 'trunk' } }).reason, /no merge-base of the release with origin\/trunk/);
  const tip = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main' } }).base, tip);
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/trunk', STARCI_DEFAULT_BRANCH: 'trunk' } }).base, tip);
  assert.equal(resolveTrust({ root, env: { CI: 'true', GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/feature' } }).kind, 'none');
});

test('a committed record that matches the tree and disagrees with the computed one is FORGED, a touched key with no record STALE', () => {
  const finding = { path: 'a.ts', line: 0, column: 0, rule: 'HFS_FORMAT', message: 'm' };
  const clean = rec('a.ts', 'x\n');
  const forged = verifyCommitted({ trusted: new Map(), computed: new Map([['check/format', [{ ...clean, findings: [finding] }]]]), committed: new Map([['check/format', [clean]]]) });
  assert.deepEqual(forged.map((v) => [v.code, v.level]), [[FORGED, 'error']]);
  const stale = verifyCommitted({ trusted: new Map([['check/format', [rec('a.ts', 'old\n')]]]), computed: new Map([['check/format', [clean, rec('b.ts', 'b\n')]]]), committed: new Map([['check/format', [rec('b.ts', 'b\n')]]]) });
  assert.deepEqual(stale.map((v) => [v.code, v.path]), [[STALE, 'a.ts']]);
  const untouched = verifyCommitted({ trusted: new Map([['check/format', [clean]]]), computed: new Map([['check/format', [clean]]]), committed: new Map([['check/format', [clean]]]) });
  assert.deepEqual(untouched, []);
  const missing = verifyCommitted({ trusted: new Map(), computed: new Map([['check/format', [clean]]]), committed: new Map() });
  assert.deepEqual(missing.map((v) => [v.code, v.level]), [[MISSING, 'warning']]);
});

test('progress writes whole lines off a terminal and rewrites running lines on one', () => {
  let t = Date.UTC(2026, 0, 1, 12, 0, 0);
  const plain: string[] = [];
  const sink = createProgress({ write: (s) => plain.push(String(s)), now: () => t, planned: 100 });
  const step = sink.step('lint', 'fe', 100);
  t += 11_000;
  step.tick(50, 40, 10);
  step.end();
  assert.ok(plain.every((line) => line.endsWith('\n') && !line.includes('\r')));
  assert.match(plain[1] ?? '', /^\[\d\d:\d\d:\d\d \+11s 50%\] lint fe 50\/100 \(50%\) reused 40 checked 10\n$/);
  const tty: string[] = [];
  const live = createProgress({ write: (s) => tty.push(String(s)), now: () => t, tty: true }).step('format', 'prettier', 10);
  live.tick(5, 0, 5);
  live.end();
  assert.ok(tty[1]?.startsWith('\r'));
  assert.ok(tty[2]?.startsWith('\r') && tty[2].endsWith('\n'));
  assert.equal(elapsedText(187_000), '3m07s');
  assert.equal(elapsedText(42_000), '42s');
});

test('the run log lives in the untracked tool cache, named by the app folder and the hash of its real path', () => {
  const dir = toolCacheDir('/some/where/my-app', { STARCI_CACHE_HOME: '/cache' });
  assert.match(dir.replaceAll('\\', '/'), /\/cache\/my-app-[0-9a-f]{12}\/app-check$/);
});

// A part voids the lint records of the side that reads it: for each part one side that must reuse and one that must not.
test('a part of one side leaves the lint records of the other side alone, a part of both voids both', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ['file:be/eslint.config.mjs', ['be']], ['file:fe/eslint.config.mjs', ['fe']], ['file:fe/stylelint.config.mjs', ['fe']],
    ['lock:lint', ['be', 'fe']], ['judge:lint', ['be', 'fe']], ['cache-format', ['be', 'fe']], ['file:eslint.config.mjs', ['be', 'fe']], ['file:ext/manifest.json', ['be', 'fe']], ['file:ext/rules/eslint/x.mts', ['be', 'fe']],
  ];
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('lint/be', [rec('a.ts', 'x\n')]);
  seed.replace('lint/fe', [rec('a.ts', 'x\n')]);
  seed.flush();
  for (const [part, voided] of cases) {
    const next = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts, { name: part, sha256: 'changed' }] } }));
    for (const side of ['be', 'fe']) assert.equal(next.decide('lint', side).mode, voided.includes(side) ? 'full' : 'diff', `${part} for ${side}`);
    assert.equal(next.decide('lint').mode, 'full', `${part} asked for no side`);
  }
  // What the records hold themselves voids neither side (check-cache-lint-door.spec.mts plays what each judges again).
  for (const part of ['hfs', 'pkg:@starci/hfs', 'pkg:@starci/eslint-canon-be', 'pkg:@starci/eslint-canon-fe', 'pkg:@starci/eslint-grammar', 'pkg:@starci/stylelint-canon', 'pkg:@starci/tsconfig',
    'file:hfs.json', 'file:be/src/tests/fixtures/x/tsconfig.json', 'shape:package.json', 'shape:fe/apps/web/package.json', 'shape:packages/x/package.json', 'scripts:package.json']) {
    const next = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts.filter(({ name }) => name !== part), { name: part, sha256: 'changed' }] } }));
    for (const side of ['be', 'fe', undefined]) assert.equal(next.decide('lint', side).mode, 'diff', `${part} for ${String(side)}`);
  }
  // The flush of a run that judged one side drops the other side's records only when the part reaches them.
  const beOnly = createDiskSession(options(root, ['a.ts'], { fingerprint: { ...PORTABLE, parts: [...PORTABLE.parts, { name: 'file:be/eslint.config.mjs', sha256: 'changed' }] } }));
  beOnly.replace('lint/be', [rec('a.ts', 'x\n')]);
  assert.deepEqual(beOnly.flush().removed, []);
  assert.ok(fs.existsSync(path.join(root, '.starcistacks/cache/lint/fe')));
});

test('a folder a run did not judge keeps its records and is judged by the parts they were made under', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const moved = { ...PORTABLE, parts: [{ name: 'hfs', sha256: 'h1' }, { name: 'lock:lint', sha256: 'eslint-2' }] };
  const seed = createDiskSession(options(root, ['a.ts']));
  seed.replace('lint/fe', [rec('a.ts', 'x\n')]);
  seed.flush();
  // A run that judges another folder writes the new fingerprint.
  const other = createDiskSession(options(root, ['a.ts'], { fingerprint: moved }));
  other.replace('check/format', [rec('a.ts', 'x\n')]);
  assert.deepEqual(other.flush().removed, []);
  const next = createDiskSession(options(root, ['a.ts'], { fingerprint: moved }));
  assert.match(next.decide('lint', 'fe').reason, /the lint parts of the fingerprint differ \(lock:lint\)/);
  // Under the parts they were made under again, they are reused.
  assert.equal(createDiskSession(options(root, ['a.ts'])).decide('lint', 'fe').mode, 'diff');
  // Judged, the folder follows the fingerprint again.
  next.replace('lint/fe', [rec('a.ts', 'x\n')]);
  next.flush();
  assert.equal(createDiskSession(options(root, ['a.ts'], { fingerprint: moved })).decide('lint', 'fe').mode, 'diff');
  assert.equal(fs.existsSync(path.join(root, '.starcistacks/cache/lint/fe/made-under.parts')), false);
});

test('records kept under older parts are never green after the parts moved again, and parts two branches joined prove nothing', (t) => {
  const root = repo({ 'a.ts': 'x\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (lock: string) => ({ ...PORTABLE, parts: [{ name: 'hfs', sha256: 'h1' }, { name: 'lock:lint', sha256: lock }] });
  const run = (lock: string) => createDiskSession(options(root, ['a.ts'], { fingerprint: at(lock) }));
  const seed = run('one');
  seed.replace('lint/fe', [rec('a.ts', 'x\n')]);
  seed.flush();
  for (const lock of ['two', 'three']) {
    const other = run(lock);
    other.replace('check/format', [rec('a.ts', 'x\n')]);
    other.flush();
    const next = run(lock);
    assert.equal(next.decide('lint', 'fe').mode, 'full', lock);
    assert.deepEqual(next.records('lint/fe'), [], lock);
  }
  assert.equal(run('one').decide('lint', 'fe').mode, 'diff');
  const kept = path.join(root, '.starcistacks/cache/lint/fe/made-under.parts');
  fs.appendFileSync(kept, `${JSON.stringify({ name: 'lock:lint', sha256: 'three' })}\n`);
  assert.equal(run('one').decide('lint', 'fe').mode, 'full');
  assert.equal(run('three').decide('lint', 'fe').mode, 'full');
});

// Two branches' records joined by the union merge stand under one fingerprint file: each record says what judged it.
test('a record judged under other parts is not served, whatever fingerprint file stands beside it', (t) => {
  const root = repo({ 'a.ts': 'x\n', 'b.ts': 'y\n' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const under = (lock: string) => createDiskSession(options(root, ['a.ts', 'b.ts'], { fingerprint: { ...PORTABLE, parts: [{ name: 'hfs', sha256: 'h1' }, { name: 'lock:lint', sha256: lock }] } }));
  const file = path.join(root, '.starcistacks/cache/lint/be/root.jsonl');
  const old = under('one');
  old.replace('lint/be', [rec('b.ts', 'y\n')]);
  old.flush();
  const branch = fs.readFileSync(file, 'utf8');
  const raised = under('two');
  raised.replace('lint/be', [rec('a.ts', 'x\n')]);
  raised.flush();
  fs.appendFileSync(file, branch);
  const next = under('two');
  assert.equal(next.decide('lint', 'be').mode, 'diff');
  assert.deepEqual(next.records('lint/be').map((record) => record.path), ['a.ts']);
});
