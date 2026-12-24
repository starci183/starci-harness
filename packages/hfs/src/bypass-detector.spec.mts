// proves: HFS_BYPASS_MARKER
// proves: HFS_BYPASS_MARKER
// No bypass lands unnoticed (a loosening is always red). One marker table (scripts/lib/bypass-markers.mts) serves both readers of a tree as it stands:
//   - the runtime's loosening-state self-check (scripts/lib/loosening-state.mts, specified by src/loosening-state.spec.mts);
//   - the product rule HFS_BYPASS_MARKER (scripts/hfs/rules/bypass-markers.mts) and `starci app check --staged` (the pre-commit hook), which judge a tree and the index.
// The forbidden spellings live in fixtures/loosening/, the declared fixture folder of knowledge/hfs/design-truths.yaml.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bypassesIn } from '../runtime/scripts/lib/bypass-markers.mjs';
import { bypassMarkerFindings } from '../runtime/scripts/hfs/rules/bypass-markers.mjs';
import { judge as hygieneJudge, runWorkHygiene } from '../managed/hygiene.mjs';
import { FORBIDDEN, LOOKALIKES } from './fixtures/loosening/forms.mjs';
import { FORBIDDEN_INDEX, LOOKALIKES_INDEX } from './fixtures/bypass-index.mjs';

const markers = [...FORBIDDEN, ...FORBIDDEN_INDEX].filter((form) => form.kind === 'bypass');

for (const form of markers) {
  test(`the table reads ${form.id}`, () => {
    assert.ok(bypassesIn(form.file, form.text).length > 0, form.text);
  });
}

for (const lookalike of [...LOOKALIKES, ...LOOKALIKES_INDEX]) {
  test(`the table leaves ${lookalike.id}`, () => {
    assert.deepEqual(bypassesIn(lookalike.file, lookalike.text), []);
  });
}

test('the table reports the line and the label of a marker, and a file of no kind has none', () => {
  const [hit] = bypassesIn('fe/src/a.tsx', 'const a = 1;\n// eslint-disable-next-line x\n');
  assert.ok(hit);
  assert.deepEqual([hit.line, hit.label], [2, 'eslint-disable']);
  assert.deepEqual(bypassesIn('README.md', '// eslint-disable\n'), []);
  assert.equal(bypassesIn('node_modules/x/index.js', '// eslint-disable\n').length, 1, 'a file is read wherever it is tracked');
});

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
};
const write = (root: string, file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const form = (id: string) => FORBIDDEN.find((entry) => entry.id === id)!.text;

/** A git repository holding `files` in its index (the staged guard reads the index); removed after the test. */
const stagedRepo = (t: TestContext, files: Record<string, string>) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-bypass-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  git(root, 'add', '-A');
  return root;
};

test('HFS_BYPASS_MARKER: the tree rule and the staged pre-commit guard refuse a bypass the canon lint does not read', async (t) => {
  const root = stagedRepo(t, {
    'fe/src/ok.ts': 'export const ok = 1;\n',
    'scripts/bad.mjs': `export const bad = 1;\n${form('eslint-disable line')}`,
    '.husky/pre-commit': form('or true in a hook'),
  });
  const files = ['fe/src/ok.ts', 'scripts/bad.mjs', '.husky/pre-commit'];
  const found = bypassMarkerFindings({ repoRoot: root, files });
  assert.deepEqual(found.map((finding) => finding.path), ['scripts/bad.mjs', '.husky/pre-commit']);
  assert.ok(found.every((finding) => finding.code === 'HFS_BYPASS_MARKER' && finding.level === 'error'));
  const lines: string[] = [];
  assert.equal(await runWorkHygiene({ cwd: root, out: (line) => lines.push(line) }), 1);
  assert.equal(lines.filter((line) => line.startsWith('HFS_BYPASS_MARKER ')).length, 2, lines.join('\n'));
  assert.match(lines.find((line) => line.includes('scripts/bad.mjs')) ?? '', /scripts\/bad\.mjs:2 spells/);
});

test('HFS_BYPASS_MARKER: inline disable and type-escape directives in app source fail the HFS gate, while skipped tests in TypeScript specs stay with R48', (t) => {
  const root = stagedRepo(t, {
    'fe/src/bad-eslint.ts': `export const a = 1;\n${form('eslint-disable line')}`,
    'fe/src/bad-style.css': `${form('stylelint-disable')}\n.x { color: red; }\n`,
    'fe/src/bad-ts-ignore.tsx': `export const b = 1;\n${form('ts-ignore')}`,
    'fe/src/bad-ts-expect.ts': `export const c = 1;\n${form('ts-expect-error')}`,
    'fe/src/bad-ts-nocheck.ts': `${form('ts-nocheck')}export const d = 1;\n`,
    'be/src/bad.service.spec.ts': form('describe.skip'),
  });
  const files = ['fe/src/bad-eslint.ts', 'fe/src/bad-style.css', 'fe/src/bad-ts-ignore.tsx', 'fe/src/bad-ts-expect.ts', 'fe/src/bad-ts-nocheck.ts', 'be/src/bad.service.spec.ts'];
  const expected = ['fe/src/bad-eslint.ts', 'fe/src/bad-style.css', 'fe/src/bad-ts-expect.ts', 'fe/src/bad-ts-ignore.tsx', 'fe/src/bad-ts-nocheck.ts'];
  const found = bypassMarkerFindings({ repoRoot: root, files });
  assert.deepEqual(found.map((f) => f.path).sort(), expected);
  assert.ok(found.every((f) => f.code === 'HFS_BYPASS_MARKER' && f.level === 'error'));
  const staged = hygieneJudge(root, files).findings;
  assert.equal(staged.length, expected.length);
  assert.ok(staged.every((f) => f.code === 'HFS_BYPASS_MARKER'));
  for (const file of expected) assert.ok(staged.some((f) => f.message.startsWith(`${file}:`)), file);
});

test('HFS_BYPASS_MARKER: a relaxed gate configuration of an app is the same code, and its managed lists stay with the drift check', (t) => {
  const root = stagedRepo(t, {
    'codecov.yml': form('codecov target below the per-file floor'),
    'be/tsconfig.json': form('tsconfig strict off'),
    'sonar-project.properties': form('extra sonar exclusion'),
    'modules/kernel/approvals.yaml': form('an approvals file'),
  });
  const found = bypassMarkerFindings({ repoRoot: root, files: ['codecov.yml', 'be/tsconfig.json', 'sonar-project.properties', 'modules/kernel/approvals.yaml'] });
  // be/tsconfig.json is a side's tsconfig: its strictness is HFS_TS_STRICT's (R22), never a second finding here.
  assert.deepEqual(found.map((finding) => finding.path).sort(), ['codecov.yml', 'modules/kernel/approvals.yaml']);
  assert.ok(found.every((finding) => finding.code === 'HFS_BYPASS_MARKER'));
});

test(`HFS_BYPASS_MARKER: the tree rule and the staged guard refuse an inline disable in a front-end script the lint does not read`, (t) => {
  const root = stagedRepo(t, { 'fe/scripts/bad.mjs': `export const bad = 1;\n${form('eslint-disable line')}` });
  assert.equal(bypassMarkerFindings({ repoRoot: root, files: ['fe/scripts/bad.mjs'] })[0]!.code, 'HFS_BYPASS_MARKER');
  assert.equal(hygieneJudge(root, ['fe/scripts/bad.mjs']).findings[0]!.code, 'HFS_BYPASS_MARKER');
});
test(`HFS_BYPASS_MARKER: the tree rule and the staged guard accept a clean front end`, (t) => {
  const root = stagedRepo(t, { 'fe/src/ok.ts': 'export const ok = 1;\n' });
  assert.deepEqual(bypassMarkerFindings({ repoRoot: root, files: ['fe/src/ok.ts'] }), []);
  assert.deepEqual(hygieneJudge(root, ['fe/src/ok.ts']).findings, []);
});

test('the pre-commit hook ends on every failing step: the stylelint step cannot be skipped', () => {
  const hook = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-commit', import.meta.url), 'utf8');
  // A function the steps read their files from is no step of its own; it may only ask git, so no lint hides in it.
  const FUNCTION = /^\w+\(\) \{\r?\n[^]*?^\}\r?\n/gmu;
  for (const [body] of hook.matchAll(FUNCTION)) assert.doesNotMatch(body, /\bstarci\b|\bnp[mx]\b|\beslint\b|\bstylelint\b|\bprettier\b|\|\| *(?:true|:)/u);
  const commands = hook.replace(FUNCTION, '').split(/\r?\n/).filter((line) => line.trim() && !line.trimStart().startsWith('#') && !line.includes('{{'));
  const pipelines = commands.join('\n').split(/\n(?=\S)/);
  assert.ok(pipelines.length >= 6, 'the staged guard, eslint per side, stylelint, prettier');
  for (const pipeline of pipelines) assert.match(pipeline, /\|\| exit \$\?\s*$/, `${pipeline.split('\n')[0]} ends the hook when it fails`);
  assert.match(hook, /starci app check --staged \|\| exit/);
  assert.match(hook, /starci npm exec -- stylelint "\$@"/);
  assert.doesNotMatch(hook, /if \[ -n "\$styles" \]/);
  assert.deepEqual(bypassesIn('.husky/pre-commit', hook), [], 'the hook the canon renders holds no bypass of its own');
});
