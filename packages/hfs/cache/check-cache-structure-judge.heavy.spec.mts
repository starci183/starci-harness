// contexts/work/lane.md: a record of the content rules (cache/structure-memo.mts) carries the code that judged and what hfs.json says of the app, so it falls
// with either by itself. The fingerprint of the family stands still here.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as judges from './judge-digest.mjs';
import { createFakeSession } from './fake-session.mjs';
import { RecordSet } from './records.mjs';
import { createStructureMemo } from './structure-memo.mjs';
import { appRepo, changed, FILES, write } from '../test/helpers/check-cache-structure-support.mjs';
import { runPassParallel } from '../test/helpers/structure-rest-node.mjs';

const TEXT = { 'a.md': 'one\n', 'b.md': 'two\n' };

/** What one pass of a memo under `judge` judged afresh, by kind. */
function judged(root: string, records: RecordSet, judge: string): string[] {
  const { memo, counts } = createStructureMemo({ session: createFakeSession({ root, files: TEXT }), records, reuse: true, root, tracked: Object.keys(TEXT), judge });
  memo.files(root, Object.keys(TEXT), [{ id: 'r', run: () => [] }]);
  memo.keyed(root, 'k', () => []);
  memo.unit(root, 'u', 'a.md', '', [] as string[], () => []);
  return [`files ${String(counts.filesChecked)}`, `keyed ${String(counts.keyedChecked)}`, `units ${String(counts.unitsChecked)}`];
}

test('every kind of record of the content rules falls with the code that judged it', (t: TestContext) => {
  const root = appRepo(t, TEXT);
  const records = new RecordSet([]);
  const all = ['files 2', 'keyed 1', 'units 1'], none = ['files 0', 'keyed 0', 'units 0'];
  assert.deepEqual(judged(root, records, 'code 1'), all);
  assert.deepEqual(judged(root, records, 'code 1'), none);
  assert.deepEqual(judged(root, records, 'code 2'), all);
  assert.deepEqual(judged(root, records, 'code 2'), none);
});

test('a file owes only the changed rule, except where its inputs or the shared judge also moved', (t: TestContext) => {
  const root = appRepo(t, TEXT), records = new RecordSet();
  const run = (version: string, judge = 'shared', files: Record<string, string> = TEXT, reuse = true) => {
    const fileJudges = new Map([['first', version], ['second', 'fixed']]);
    const session = createFakeSession({ root, files });
    const scope = createStructureMemo({ session, records, reuse, root, tracked: Object.keys(files), judge, fileJudges });
    const calls: string[] = [];
    const rules = [...fileJudges].map(([id, message]) => ({
      id, run: (paths: string[]) => {
        calls.push(id + ' ' + paths.join(','));
        return paths.map((file) => ({ path: file, code: id, message, level: 'error' as const }));
      },
    }));
    const findings = scope.memo.files(root, Object.keys(files), rules);
    scope.memo.keyed(root, 'other', () => []);
    return { calls, findings, other: scope.counts.keyedChecked };
  };
  const all = ['first a.md,b.md', 'second a.md,b.md'];
  assert.deepEqual(run('old').calls, all);
  assert.deepEqual(run('old').calls, []);
  const moved = run('new');
  assert.deepEqual(moved.calls, [all[0]]);
  assert.equal(moved.other, 0);
  assert.deepEqual(moved.findings.map((f) => f.message), ['new', 'new', 'fixed', 'fixed']);
  assert.deepEqual(run('new').calls, []);
  const saved = records.toArray();
  assert.deepEqual(moved.findings, run('new', 'shared', TEXT, false).findings);
  assert.deepEqual(records.toArray(), saved, 'the order of findings is identical to a full run');
  assert.deepEqual(run('third', 'shared', { ...TEXT, 'b.md': 'edited' }).calls, [all[0], 'second b.md']);
  const shared = run('third', 'changed');
  assert.deepEqual(shared.calls, all);
  assert.equal(shared.other, 1);
  assert.deepEqual(run('third', 'changed').calls, []);
});

test('the installed check entry assigns private functions by registration, keeping shared and opaque reads wide', (t: TestContext) => {
  const root = appRepo(t, TEXT);
  const live = judges.fileRuleJudge(root, new URL('../runtime/scripts/hfs/check-structure.mjs', import.meta.url));
  assert.ok(live);
  assert.ok(live.fileJudges.has('secret') && live.fileJudges.has('bypass-marker'));
  write(root, 'package.json', '{"name":"fixture"}');
  const entry = pathToFileURL(path.join(root, 'check.mjs'));
  const registration = "import { inspect } from './rules.mjs'; export function perFileRules() { return [{ id: 'demo', run: (files) => inspect(files) }]; }";
  write(root, 'check.mjs', registration);
  const read = (source: string) => {
    write(root, 'rules.mjs', source);
    const answer = judges.fileRuleJudge(root, entry);
    assert.ok(answer);
    return answer;
  };
  const before = read('export function inspect(files) { return []; }');
  const after = read('export function inspect(files) { return files; }');
  assert.equal(before.code, after.code);
  assert.notEqual(before.fileJudges.get('demo'), after.fileJudges.get('demo'));
  const opaque = read('export function inspect(files) { return import(files[0]); }');
  assert.equal(opaque.fileJudges.size, 0);
  assert.notEqual(opaque.code, before.code);
  write(root, 'check.mjs', registration + " export const indirect = (file) => require(file);");
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0, 'a dynamic require can reach the same rule');
  write(root, 'shared.mjs', "export const readRule = (file) => require(file);");
  write(root, 'check.mjs', registration + " import { readRule } from './shared.mjs'; export const indirect = (file) => readRule(file);");
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0, 'an imported loader can reach the same rule');
  write(root, 'check.mjs', registration + " export const indirect = () => import('./rules.mjs');");
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0);
  write(root, 'check.mjs', registration.replace("id: 'demo'", "id: 'demo', ['id']: 'other'"));
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0);
  write(root, 'check.mjs', registration + " import './shared.mjs';");
  write(root, 'shared.mjs', "export const indirect = () => import('./rules.mjs');");
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0);
  write(root, 'shared.mjs', "export const indirect = () => require('./rules.mjs');");
  assert.equal(read('export function inspect(files) { return []; }').fileJudges.size, 0);
  write(root, 'check.mjs', registration + ' export function another(files) { return inspect(files); }');
  const shared = read('export function inspect(files) { return []; }');
  assert.equal(shared.fileJudges.size, 0);
  assert.notEqual(shared.code, read('export function inspect(files) { return files; }').code);
});

test('changing the database path rule leaves the structure judgments reusable and the public database checker callable', async (t) => {
  const root = appRepo(t);
  const db = new URL('../runtime/scripts/hfs/rules/database.mjs', import.meta.url);
  const database = await import('../runtime/scripts/hfs/rules/database.mjs');
  const api = await import('@starci/hfs/runtime/scripts/hfs/check.mjs');
  assert.equal(api.checkDatabase, database.checkDatabase);
  assert.equal(typeof api.checkDatabase, 'function');
  const old = fs.readFileSync(db, 'utf8');
  const edited = old.replace(' is SQL under ', ' is misplaced SQL under ');
  assert.notEqual(edited, old);
  const before = (await runPassParallel(root)).hfs;
  assert.ok(before.some((entry) => entry.step === 'file-rules'));
  const prior = judges.fileRuleJudge(root, db);
  assert.ok(prior);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function changedDatabase(this: unknown, file: unknown, ...options: unknown[]) {
    if (typeof file === 'string' && pathToFileURL(file).href === db.href && options[0] === 'utf8') return edited;
    return read.apply(this, [file, ...options] as unknown as Parameters<typeof fs.readFileSync>);
  });
  const next = judges.fileRuleJudge(root, db);
  assert.ok(next);
  assert.notEqual(next.code, prior.code, 'the SQL rule code itself changed');
  const after = (await runPassParallel(root)).hfs;
  assert.deepEqual(changed(before, after), []);
});

test('a finding that hfs.json lifts is lifted at the next run', async (t) => {
  const root = appRepo(t, { ...FILES, 'db/migrations/main/20260101000000_geo.sql': 'create extension if not exists vector;\n' });
  const codes = async (): Promise<number> => ((await runPassParallel(root)).pass.result as { findings: { code: string; message?: string }[] }).findings.filter((one) => one.code === 'DB_EXTENSION_ALLOWED' && /non-trusted/u.test(one.message ?? '')).length;
  assert.equal(await codes(), 1);
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as Record<string, unknown>;
  write(root, 'hfs.json', JSON.stringify({ ...declared, databases: { main: { extensions: ['vector'] } } }));
  assert.equal(await codes(), 0);
});
