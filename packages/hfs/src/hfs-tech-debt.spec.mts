// The known debts of an app (contexts/project/work/tech-debt.yaml): `.starcistacks/tech-debt/<id>.yaml`, one file a debt, of the schema
// starci/tech-debt. The check refuses a file of another form, a path that is gone, a `review` the release has reached and a `moved` that does not
// say why the release moved. Every case runs the whole check over a small app, so the registration and the stack shape are judged with the rule.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judgedForEnv } from '../runtime/scripts/hfs/check-env.mjs';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import type { LockResult } from '../scaffold/app.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { APP } from './helpers/hfs-cli-fixture.mjs';
import { specPins } from './helpers/spec-pins.mjs';

// proves: HFS_TECH_DEBT

const KEEP = '.starcistacks/tech-debt/.gitkeep';
const FILE = '.starcistacks/tech-debt/slow-report.yaml';
const CODE_PATH = 'be/src/modules/domain/report/report.service.ts';
const DEBT: Record<string, string> = {
  schema: 'starci/tech-debt', title: 'The monthly report takes a minute to open.', kind: 'performance', harm: 'A clerk waits for the page.',
  workaround: 'Open it before the meeting.', paths: '[be/src/modules/domain/report]', since: '2026-01-05', review: 'v2.0.0', moved: '[]',
};
const debt = (over: Record<string, string | undefined> = {}): string =>
  Object.entries({ ...DEBT, ...over }).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${String(value)}\n`).join('');

/** The findings the whole check holds against the debts of an app of `version` with these files. */
function judged(t: TestContext, files: Record<string, string>, version = '1.4.0') {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-tech-debt-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const all = { 'hfs.json': JSON.stringify(APP), 'package.json': JSON.stringify({ name: 'demo', version }), [CODE_PATH]: 'export const report = 1;\n', ...files };
  for (const [file, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), content);
  }
  return checkRepo({ repoRoot, harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), files: Object.keys(all) }).findings.filter((finding) => (finding.path ?? '').startsWith('.starcistacks/tech-debt'));
}
const says = (findings: ReturnType<typeof judged>, pattern: RegExp): void => {
  assert.deepEqual(findings.map((finding) => finding.code), ['HFS_TECH_DEBT'], findings.map((finding) => finding.message).join('\n'));
  assert.match(findings[0]?.message ?? '', pattern);
};

test('an app without the folder is refused, and told what to make', (t) => {
  const findings = judged(t, {});
  assert.deepEqual(findings.map((finding) => finding.code), ['HFS_SLOT_REQUIRED_MISSING']);
  assert.match(findings[0]?.message ?? '', /make \.starcistacks\/tech-debt\/\.gitkeep/u);
});

test('an app that keeps the folder with `.gitkeep` alone, and an app with a whole debt, have no finding', (t) => {
  assert.deepEqual(judged(t, { [KEEP]: '' }), []);
  assert.deepEqual(judged(t, { [FILE]: debt() }), []);
  assert.deepEqual(judged(t, { [FILE]: debt({ paths: `[${CODE_PATH}]` }) }), [], 'a path may name a file');
});

test('a file of another form is refused by the schema: a missing field, an unknown field, a wrong value, text that is no YAML', (t) => {
  says(judged(t, { [FILE]: debt({ harm: undefined }) }), /missing harm/u);
  says(judged(t, { [FILE]: debt({ owner: 'a-person' }) }), /\$\.owner: unknown key/u);
  says(judged(t, { [FILE]: debt({ schema: undefined }) }), /missing schema/u);
  says(judged(t, { [FILE]: debt({ kind: 'feature' }) }), /\$\.kind/u);
  says(judged(t, { [FILE]: debt({ review: 'next' }) }), /\$\.review/u);
  says(judged(t, { [FILE]: debt({ paths: '[]' }) }), /\$\.paths/u);
  says(judged(t, { [FILE]: 'title: [' }), /not YAML/u);
});

test('a `.gitkeep` beside a debt is refused', (t) => {
  says(judged(t, { [KEEP]: '', [FILE]: debt() }), /delete it/u);
});

test('the app the scaffold writes has the folder and no finding about it', (t) => {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-tech-debt-scaffold-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const lock = (root: string): LockResult => { fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n'); return { ok: true }; };
  const { root, files } = scaffoldApp({ name: 'demo', harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), into, presets: bundledPresets(), lock, initGit: init });
  assert.ok(files.includes(KEEP), KEEP);
  assert.deepEqual(checkRepo({ repoRoot: root, harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), files }).findings.filter((finding) => (finding.path ?? '').startsWith('.starcistacks/tech-debt')), []);
});

test('a name that is no id and any other kind of file in the folder are refused', (t) => {
  for (const file of ['.starcistacks/tech-debt/Slow_Report.yaml', '.starcistacks/tech-debt/README.md', '.starcistacks/tech-debt/old/slow-report.yaml']) {
    const findings = judged(t, { [file]: debt() });
    says(findings, /<id>\.yaml/u);
  }
});

test('a path that no longer exists is refused', (t) => {
  says(judged(t, { [FILE]: debt({ paths: '[be/src/modules/domain/report, be/src/modules/domain/gone]' }) }), /be\/src\/modules\/domain\/gone/u);
  says(judged(t, { [FILE]: debt({ paths: '[be/src/modules/domain/rep]' }) }), /domain\/rep\b/u);
});

test('a review the version being released has reached is refused by the release check', (t) => {
  for (const version of ['2.0.0', '2.0.1', '2.0.0-rc.1', '10.0.0']) says(judged(t, { [FILE]: debt() }, version), /reached review v2\.0\.0/u);
  assert.deepEqual(judged(t, { [FILE]: debt() }, '1.99.9'), []);
  assert.deepEqual(judged(t, { [FILE]: debt() }, '2.0.0').map((finding) => finding.report), [undefined]);
});

test('a due code cleanup warns locally and blocks production, while invalid records and user-facing debt still block both', (t) => {
  const cleanup = judged(t, { [FILE]: debt({ kind: 'code' }) }, '2.0.0');
  assert.deepEqual(judgedForEnv(cleanup, 'local').map((finding) => finding.level), ['warning']);
  assert.deepEqual(judgedForEnv(cleanup, 'prod').map((finding) => finding.level), ['error']);
  for (const overrides of [{ kind: 'bug' }, { kind: 'performance' }, { kind: 'code', paths: '[gone]' }]) {
    const issues = judged(t, { [FILE]: debt(overrides) }, '2.0.0');
    assert.equal(judgedForEnv(issues, 'local').filter((finding) => finding.level === 'error').length, 1);
    assert.ok(judgedForEnv(issues, 'prod').every((finding) => finding.level === 'error'));
  }
});

test('a moved whose last `to` is not `review`, or without a why, is refused', (t) => {
  assert.deepEqual(judged(t, { [FILE]: debt({ review: 'v3.0.0', moved: '[{from: v2.0.0, to: v3.0.0, why: The new store comes first.}]' }) }), []);
  says(judged(t, { [FILE]: debt({ review: 'v3.0.0', moved: '[{from: v2.0.0, to: v2.5.0, why: The new store comes first.}]' }) }), /last `to` is v2\.5\.0/u);
  says(judged(t, { [FILE]: debt({ review: 'v3.0.0', moved: '[{from: v2.0.0, to: v3.0.0}]' }) }), /says no why/u);
  says(judged(t, { [FILE]: debt({ review: 'v3.0.0', moved: '[{from: v2.0.0, to: v3.0.0, why: " "}]' }) }), /says no why/u);
});
