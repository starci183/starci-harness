// Spec: the partial trust of a red cache verify (release/cache-verify-verdict.mts, cache-verify-lock.mts refineLock, gate.mts cachePlan and rowCommand). A red verify
// caused only by failed family checks lets the release reuse every other family; a forged or rewritten record, or any verdict it cannot read, reuses nothing.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from '../runtime/engine/temp-root.mjs';
import { FAMILIES } from '../cache/types.mjs';
import { checkVerdictOf, FAMILY_READS, parseCheckVerdict, partialTrust, shardFamily, type CheckVerdict, type VerifyJob } from './cache-verify-verdict.mjs';
import { lockOf, refineLock, type VerifyRun } from './cache-verify-lock.mjs';
import { cachePlan, rowCommand, APP_CHECK_COMMAND } from './gate.mjs';
import { writeCheckVerdict } from '../src/main.mjs';
import type { VerbContext } from './index.mjs';
import { git } from '../cache/git.mjs';

const SHA = 'a'.repeat(40);
const job = (name: string, conclusion = 'success', status = 'completed'): VerifyJob => ({ name, conclusion, status });
const shard = (family: string, conclusion = 'success'): VerifyJob => job(`verify (--gate ${family})`, conclusion);
const verdict = (family: string, over: Partial<CheckVerdict> = {}): string => JSON.stringify({ ...checkVerdictOf({ head: SHA, families: [family as never], side: undefined, ok: true, forged: 0, recordsChanged: false }), ...over });
/** The jobs and verdicts of a verify run where `red` shards failed: each family a shard, each verdict clean, the red ones saying their check failed. */
const run = (red: readonly string[], all: readonly string[] = ['hfs', 'format', 'types', 'test']): { jobs: VerifyJob[]; verdicts: string[] } => ({
  jobs: [...all.map((family) => shard(family, red.includes(family) ? 'failure' : 'success')), job('verdict', 'failure')],
  verdicts: all.map((family) => verdict(family, { ok: !red.includes(family) })),
});
const trust = (red: readonly string[], tweak: (r: { jobs: VerifyJob[]; verdicts: string[] }) => { jobs: VerifyJob[] | null; verdicts: string[] | null } = (r) => r) => {
  const made = tweak(run(red));
  return partialTrust(SHA, made.jobs, made.verdicts);
};

test('red by a failed check: every other family is reused, the failed one runs fresh', () => {
  const found = trust(['hfs']);
  assert.deepEqual(found.families, ['hfs']);
  assert.match((found as { line: string }).line, /red only because the hfs check failed, with no forged or rewritten record$/u);
  assert.deepEqual(trust(['test', 'types']).families, ['types', 'test', 'sonar'], 'two red families, in family order, and the family that reads the test records');
  const lint = partialTrust(SHA, [job('verify (--gate lint --side be)', 'failure'), job('verify (--gate lint --side fe)'), job('verdict', 'failure')], [verdict('lint', { ok: false, side: 'be' }), verdict('lint', { side: 'fe' })]);
  assert.deepEqual(lint.families, ['lint'], 'a lint side that failed distrusts the lint family, never a guess at one side');
});

test('a family that reads another family records is distrusted with its source (the quality baselines read the test records)', () => {
  assert.deepEqual(FAMILY_READS, { sonar: ['test'] });
  const found = partialTrust(SHA, [shard('test', 'failure'), shard('sonar'), job('verdict', 'failure')], [verdict('test', { ok: false }), verdict('sonar')]);
  assert.deepEqual(found.families, ['test', 'sonar']);
  assert.match((found as { line: string }).line, /the test check failed.*\(sonar reads their records\)/u);
  assert.deepEqual(partialTrust(SHA, [shard('types', 'failure'), shard('sonar'), job('verdict', 'failure')], [verdict('types', { ok: false }), verdict('sonar')]).families, ['types'], 'a family nothing reads takes no reader');
});

test('red by a forged or rewritten record: nothing is reused', () => {
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, verdict('types', { forged: 1 })] })).families, undefined, 'a forged record in a green shard');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: r.verdicts.map((text) => (text.includes('"test"') ? verdict('test', { ok: false, forged: 2 }) : text)) })).families, undefined, 'a forged record in the red shard');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, verdict('format', { recordsChanged: true })] })).families, undefined, 'a shard left the records different from the commit');
  assert.equal(trust([], (r) => ({ ...r, jobs: [...r.jobs.slice(0, -1), shard('types', 'failure'), job('verdict', 'failure')] })).families, undefined, 'a red shard whose verdict says it passed (it died elsewhere)');
});

test('a missing or unreadable verdict, jobs, or anything unexpected reuses nothing', () => {
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: null })).families, undefined, 'no artifact could be fetched');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: null })).families, undefined, 'the jobs cannot be read');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: r.verdicts.filter((text) => !text.includes('"test"')) })).families, undefined, 'the red shard has no verdict');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, 'not json'] })).families, undefined, 'a verdict that is not JSON');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, JSON.stringify({ schema: 'other' })] })).families, undefined, 'another schema');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, verdict('format', { head: 'b'.repeat(40) })] })).families, undefined, 'a verdict for another sha');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, verdict('format', { recordsChanged: null })] })).families, undefined, 'git could not say');
  assert.equal(trust(['test'], (r) => ({ ...r, verdicts: [...r.verdicts, JSON.stringify({ ...JSON.parse(verdict('format')), families: ['hfs', 'format'] })] })).families, undefined, 'a verdict naming two families');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: [...r.jobs, job('verify (--gate nonsense)')] })).families, undefined, 'a shard this release cannot name');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: [...r.jobs, job('verify (--gate format)', '', 'in_progress')] })).families, undefined, 'a shard that did not finish');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: [...r.jobs, job('publish', 'failure')] })).families, undefined, 'another job that failed');
  assert.equal(trust([]).families, undefined, 'a red run no shard explains');
  assert.equal(partialTrust(SHA, [], []).families, undefined, 'no shard job at all');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: [...r.jobs, job('image-verify (x)', 'failure')] })).families?.join(), 'test,sonar', 'an image proof judges image keys, not the check cache');
  assert.equal(trust(['test'], (r) => ({ ...r, jobs: [...r.jobs, job('image-pins', 'failure')] })).families?.join(), 'test,sonar', 'a gone pin says nothing of the check cache');
});

test('shard names and verdict files are read strictly', () => {
  assert.equal(shardFamily('verify (--gate test)'), 'test');
  assert.equal(shardFamily('verify (--gate lint --side packages)'), 'lint');
  for (const bad of ['verify (--gate bogus)', 'verify (--gate test --fresh)', 'verify', 'image-verify (--gate test)', 'verify (--gate test --side)']) assert.equal(shardFamily(bad), undefined, bad);
  const ok = verdict('test');
  assert.ok(parseCheckVerdict(ok));
  for (const bad of [JSON.stringify({ ...JSON.parse(ok), forged: -1 }), JSON.stringify({ ...JSON.parse(ok), forged: 1.5 }), JSON.stringify({ ...JSON.parse(ok), ok: 'yes' }), JSON.stringify({ ...JSON.parse(ok), head: '' }), JSON.stringify({ ...JSON.parse(ok), families: [] }), JSON.stringify({ ...JSON.parse(ok), families: ['nope'] }), JSON.stringify({ ...JSON.parse(ok), side: 3 }), '[]', 'null']) assert.equal(parseCheckVerdict(bad), undefined, bad);
});

test('every module of the cache that reads another family folder is named in FAMILY_READS', () => {
  const dir = path.join(import.meta.dirname, '..', 'cache');
  const folders = new Map<string, string>();
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.mts') && !name.endsWith('.d.mts') && !name.endsWith('.spec.mts'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const match of text.matchAll(/export const (\w+_FOLDER) = ['"`]([^'"`]+)['"`]/gu)) folders.set(match[1] as string, match[2] as string);
  }
  // Each module may read its own family's folders; the readers of a folder another family writes are the only cross-family reads.
  const own: Record<string, readonly string[]> = {
    'boot-entry-check.mts': ['VERDICT_FOLDER'], 'recorded-reads.mts': ['PRINTED_FOLDER'], 'check-verdicts.mts': ['VERDICT_FOLDER'], 'format-family.mts': ['FORMAT_FOLDER'], 'hfs-family.mts': ['HFS_FOLDER', 'SECRETS_FOLDER'], 'structure-judge.mts': ['SECRETS_FOLDER'],
    'parity-family.mts': ['BUILD_FOLDER'], 'test-family.mts': ['TEST_FOLDER'], 'types-family.mts': ['TYPES_FOLDER'], 'wiring-family.mts': ['WIRING_FOLDER'],
    'quality-baselines.mts': ['SONAR_FOLDER', 'CODECOV_FOLDER', 'TEST_FOLDER'],
  };
  const reads: string[] = [];
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.mts') && !name.endsWith('.d.mts') && !name.endsWith('.spec.mts'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const match of text.matchAll(/(?:session\.records|localRecordsOf)\((?:session, )?(\w+)\)/gu)) {
      const folder = match[1] as string;
      if (/^[A-Z_]+_FOLDER$/u.test(folder) && !(own[file] ?? []).includes(folder) && file !== 'lint-family.mts') reads.push(`${file} reads ${folder}`);
    }
  }
  assert.deepEqual(reads, [], 'a module reads a folder this spec does not list for it: if another family writes it, add the reader to FAMILY_READS and to this list');
  assert.equal(folders.get('TEST_FOLDER') !== undefined, true);
  assert.deepEqual(Object.entries(FAMILY_READS).flatMap(([reader, sources]) => (sources ?? []).map((source) => `${reader}<-${source}`)), ['sonar<-test'], 'quality-baselines reads the test records and is the only cross-family read');
  assert.ok(FAMILIES.includes('sonar'));
});

/** A context whose gh answers the jobs and the verdict download of run 9, and nothing else. */
function ghContext(t: TestContext, answer: { jobs: unknown; verdicts: string[] | 'fail' }): VerbContext {
  const root = fs.mkdtempSync(path.join(tempRoot(), 'hfs-verify-verdict-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const spawn = (command: string, args: string[]) => {
    if (command !== 'gh') return { status: 1, stdout: '' };
    if (args[0] === 'run' && args[1] === 'view') return answer.jobs === 'fail' ? { status: 1, stdout: '' } : { status: 0, stdout: JSON.stringify({ jobs: answer.jobs }) };
    if (args[0] === 'run' && args[1] === 'download') {
      if (answer.verdicts === 'fail') return { status: 1, stdout: '' };
      const into = args[args.indexOf('--dir') + 1] as string;
      answer.verdicts.forEach((text, index) => { fs.mkdirSync(path.join(into, `verify-verdict-${String(index)}`)); fs.writeFileSync(path.join(into, `verify-verdict-${String(index)}`, 'verify-verdict.json'), text); });
      return { status: 0, stdout: '' };
    }
    return { status: 1, stdout: '' };
  };
  return { cwd: root, spawn, now: () => 1000, env: {} } as unknown as VerbContext;
}

const redRun: VerifyRun = { databaseId: 9, status: 'completed', conclusion: 'failure', headSha: SHA, createdAt: '2026-12-13T00:00:00Z', url: 'https://ci.example.invalid/9' };

test('a locked verify becomes partial through the jobs and verdicts gh gives; any gh failure keeps it locked', (t) => {
  const locked = lockOf([redRun], [], SHA);
  assert.equal(locked.state, 'locked');
  const made = run(['test']);
  const partial = refineLock(ghContext(t, { jobs: made.jobs, verdicts: made.verdicts }), locked);
  assert.equal(partial.state, 'partial');
  assert.deepEqual(partial.distrust, ['test', 'sonar']);
  assert.match(partial.line, /reuses every other family and runs test, sonar fresh/u);
  assert.equal(refineLock(ghContext(t, { jobs: made.jobs, verdicts: 'fail' }), locked).state, 'locked', 'no verdict could be fetched');
  assert.equal(refineLock(ghContext(t, { jobs: 'fail', verdicts: made.verdicts }), locked).state, 'locked', 'no jobs could be read');
  const forged = refineLock(ghContext(t, { jobs: made.jobs, verdicts: [...made.verdicts, verdict('types', { forged: 1 })] }), locked);
  assert.equal(forged.state, 'locked');
  assert.match(forged.line, /no partial trust: a shard found 1 forged/u);
  assert.equal(refineLock(ghContext(t, { jobs: made.jobs, verdicts: made.verdicts }), lockOf([{ databaseId: 9, status: 'completed', conclusion: 'failure', url: 'u' }])).state, 'locked', 'a run with no sha is never read');
  assert.equal(refineLock(ghContext(t, { jobs: made.jobs, verdicts: made.verdicts }), lockOf([{ ...redRun, conclusion: 'success' }])).state, 'open', 'only a locked verify is refined');
});

test('a historical build or wiring shard forces a full fresh release check', (t) => {
  const ctx = ghContext(t, { jobs: [], verdicts: [] });
  for (const family of ['build', 'wiring']) {
    assert.equal(shardFamily(shard(family).name!), undefined);
    assert.equal(parseCheckVerdict(verdict(family)), undefined);
    const made = run([family], ['types', family]);
    const lock = refineLock(ctx, lockOf([redRun], [], SHA), { jobs: () => made.jobs, verdicts: () => made.verdicts });
    assert.equal(lock.state, 'locked');
    const plan = cachePlan(ctx, 'main', SHA, { readLock: () => lock });
    assert.equal(plan.fresh, true);
    assert.deepEqual(plan.freshFamilies, []);
    assert.deepEqual(rowCommand(APP_CHECK_COMMAND, plan.fresh, plan.freshFamilies), [...APP_CHECK_COMMAND, '--fresh']);
  }
});

test('a partial verify plans a diff-only release whose app-check row recomputes the failed families, and a green or locked one is as before', (t) => {
  const made = run(['test', 'types']);
  const ctx = ghContext(t, { jobs: [], verdicts: [] });
  const plan = cachePlan(ctx, 'main', SHA, { readLock: () => refineLock(ctx, lockOf([redRun], [], SHA), { jobs: () => made.jobs, verdicts: () => made.verdicts }) });
  assert.equal(plan.fresh, false);
  assert.deepEqual(plan.freshFamilies, ['types', 'test', 'sonar']);
  assert.equal(plan.cache.use, 'partial');
  assert.equal(plan.cache.because, 'verify-partial');
  assert.deepEqual(plan.cache.families, ['types', 'test', 'sonar']);
  assert.match(plan.line, /diff-only against the committed cache except types, test, sonar, which run fresh/u);
  assert.deepEqual(rowCommand(APP_CHECK_COMMAND, false, ['types', 'test']), [...APP_CHECK_COMMAND, '--fresh-gate', 'types', '--fresh-gate', 'test']);
  assert.deepEqual(rowCommand(APP_CHECK_COMMAND, false, []), APP_CHECK_COMMAND);
  assert.deepEqual(rowCommand(APP_CHECK_COMMAND, true, ['types']), [...APP_CHECK_COMMAND, '--fresh'], 'a fresh run needs no family list');
  assert.deepEqual(rowCommand(['unit-probe'], false, ['types']), ['unit-probe'], 'only the app-check row changes');
  const locked = cachePlan(ctx, 'main', SHA, { readLock: () => lockOf([redRun], [], SHA) });
  assert.equal(locked.fresh, true);
  assert.equal(locked.cache.use, 'fresh');
  const green = cachePlan(ctx, 'main', SHA, { readLock: () => lockOf([{ ...redRun, conclusion: 'success' }]) });
  assert.equal(green.cache.use, 'diff');
  assert.deepEqual(green.freshFamilies, []);
});

test('--verdict writes the sha, the families, the pass, the forged count and whether the cache folder differs from the commit', (t) => {
  const root = fs.mkdtempSync(path.join(tempRoot(), 'hfs-verdict-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const args of [['init', '-q'], ['config', 'user.email', 't@t'], ['config', 'user.name', 't'], ['config', 'commit.gpgsign', 'false']]) assert.equal(git(root, args).ok, true);
  fs.mkdirSync(path.join(root, '.starcistacks', 'cache'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks', 'cache', 'fingerprint.jsonl'), '{}\n');
  assert.equal(git(root, ['add', '-A', '-f']).ok, true);
  assert.equal(git(root, ['commit', '-q', '-m', 'base']).ok, true);
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  const file = path.join(root, 'out', 'verdict.json');
  writeCheckVerdict(file, root, { families: ['test', 'hfs'], side: undefined, ok: false, forged: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { schema: 'hfs/check-verdict', head, families: ['hfs', 'test'], side: null, ok: false, forged: 1, recordsChanged: false });
  fs.writeFileSync(path.join(root, '.starcistacks', 'cache', 'fingerprint.jsonl'), '{"changed":1}\n');
  writeCheckVerdict(file, root, { families: ['lint'], side: 'be', ok: true, forged: 0 });
  const changed = parseCheckVerdict(fs.readFileSync(file, 'utf8'));
  assert.equal(changed?.recordsChanged, true);
  assert.equal(changed?.side, 'be');
  const bare = fs.mkdtempSync(path.join(tempRoot(), 'hfs-verdict-nogit-'));
  t.after(() => fs.rmSync(bare, { recursive: true, force: true }));
  writeCheckVerdict(path.join(bare, 'verdict.json'), bare, { families: ['lint'], side: undefined, ok: true, forged: 0 });
  assert.equal(parseCheckVerdict(fs.readFileSync(path.join(bare, 'verdict.json'), 'utf8')), undefined, 'a folder git cannot read writes a verdict no reader trusts (no sha, no answer about the records)');
});
