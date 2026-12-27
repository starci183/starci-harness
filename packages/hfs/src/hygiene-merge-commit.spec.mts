// proves: HFS_PLAINTEXT_SECRET
// proves: HFS_BYPASS_MARKER
// proves: FE_BRAND_CANVAS_LITERAL
// The staged guard of a MERGE commit (managed/hygiene.mts, `starci app check --staged` in the pre-commit hook) judges what the commit changes against the
// merged-in parent (MERGE_HEAD), never the content that branch brought in: that content is already on the branch it came from, where that branch's own
// gates own it (the NIVO dev-green-2 incident: a lane merging dev was refused for findings it did not write). A conflict resolution that adds a
// plaintext secret or a bypass marker is a change of the merge and is still refused, and a commit that is no merge is judged as before.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { mergeParentOf, runWorkHygiene } from '../managed/hygiene.mjs';

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): void => {
  const run = spawnSync('git', ['-c', 'user.email=fixture@example.invalid', '-c', 'user.name=fixture', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
};
const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

/** The marker the bypass table reads (an inline eslint disable) and a tracked env file, which the secret guard refuses by being. */
const MARKER = '// eslint-disable-next-line no-undef\nexport const marked = 1;\n';
const ENV_FILE = 'TOKEN=fixture\n';

/**
 * A repository mid-merge: `main` holds a shared file, `dev` (the merged-in parent) adds a marker file, an env file and a marker at the top of the shared
 * file, the lane adds its own clean file and edits the shared file's last line. `git merge --no-commit` leaves the clean merge staged with MERGE_HEAD set.
 */
function midMerge(t: TestContext): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-merge-hygiene-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  write(root, 'scripts/shared.mjs', 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\nexport const e = 5;\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'checkout', '-q', '-b', 'dev');
  write(root, 'scripts/from-dev.mjs', MARKER);
  write(root, 'config/.env', ENV_FILE);
  write(root, 'scripts/shared.mjs', `${MARKER}export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\nexport const e = 5;\n`);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'dev brings findings');
  git(root, 'checkout', '-q', '-b', 'lane', 'main');
  write(root, 'scripts/lane.mjs', 'export const lane = 1;\n');
  write(root, 'scripts/shared.mjs', 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\nexport const e = 50;\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'lane work');
  git(root, 'merge', '-q', '--no-commit', '--no-ff', 'dev');
  return root;
}

const hygiene = async (root: string): Promise<{ code: number; lines: string[] }> => {
  const lines: string[] = [];
  const code = await runWorkHygiene({ cwd: root, out: (line) => lines.push(line) });
  return { code, lines };
};

test('a merge with a clean resolution passes although the merged-in parent carries a secret and bypass markers', async (t) => {
  const root = midMerge(t);
  assert.notEqual(mergeParentOf(root), null, 'the fixture is mid-merge');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(!lines.some((line) => line.startsWith('HFS_')), lines.join('\n'));
});

test('a merge whose resolution adds a bypass marker or a secret fails, and only that file is named', async (t) => {
  const root = midMerge(t);
  write(root, 'scripts/resolved.mjs', MARKER);
  write(root, 'scripts/lane-keys/.env', ENV_FILE);
  git(root, 'add', '-A');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 1, lines.join('\n'));
  const findings = lines.filter((line) => line.startsWith('HFS_'));
  assert.ok(findings.some((line) => line.startsWith('HFS_BYPASS_MARKER scripts/resolved.mjs')), lines.join('\n'));
  assert.ok(findings.some((line) => line.startsWith('HFS_PLAINTEXT_SECRET scripts/lane-keys/.env')), lines.join('\n'));
  assert.ok(!findings.some((line) => line.includes('from-dev.mjs') || line.includes('config/.env') || line.includes('scripts/shared.mjs')), 'what dev brought is not the merge\'s finding');
});

test('a merge whose resolution adds a second marker to a file the parent already marks fails on the new one', async (t) => {
  const root = midMerge(t);
  write(root, 'scripts/shared.mjs', `${MARKER}export const a = 1;\n// eslint-disable-next-line no-console\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\nexport const e = 50;\n`);
  git(root, 'add', '-A');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 1, lines.join('\n'));
  const findings = lines.filter((line) => line.startsWith('HFS_BYPASS_MARKER'));
  assert.equal(findings.length, 1, lines.join('\n'));
  assert.match(findings[0] ?? '', /scripts\/shared\.mjs:\d+ spells eslint-disable.*no-console/);
});

test('a normal commit with a secret or a bypass marker still fails', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-plain-hygiene-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  write(root, 'scripts/ok.mjs', 'export const ok = 1;\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  assert.equal(mergeParentOf(root), null, 'no merge is in progress');
  write(root, 'config/.env', ENV_FILE);
  write(root, 'scripts/bad.mjs', MARKER);
  git(root, 'add', '-A');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 1, lines.join('\n'));
  assert.ok(lines.some((line) => line.startsWith('HFS_PLAINTEXT_SECRET config/.env')), lines.join('\n'));
  assert.ok(lines.some((line) => line.startsWith('HFS_BYPASS_MARKER scripts/bad.mjs')), lines.join('\n'));
});

const GEN = '.starcistacks/canvas/gen';

test('a commit whose canvas generator writes a colour fails on that file; a token and the board of the kit copy pass', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-canvas-hygiene-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  write(root, `${GEN}/10-items.mts`, 'export const css = ".card{background:var(--surface)}";\n');
  write(root, `${GEN}/kit/board.css`, '.board{background:#efefef}\n');
  write(root, `${GEN}/20-detail.mts`, 'export const width = 1;\nexport const css = ".card{background:oklch(98% 0 0)}";\n');
  git(root, 'add', '-A');
  write(root, `${GEN}/20-detail.mts`, 'export const width = 1;\n');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 1, lines.join('\n'));
  assert.deepEqual(lines.filter((line) => line.startsWith('FE_BRAND_CANVAS_LITERAL')).map((line) => line.split(' writes ')[0]), [`FE_BRAND_CANVAS_LITERAL ${GEN}/20-detail.mts ${GEN}/20-detail.mts:2`], 'the index is judged, not the work tree');
  git(root, 'add', '-A');
  assert.equal((await hygiene(root)).code, 0);
});

test('a merge is refused only for the colour it adds itself to a canvas generator', async (t) => {
  const root = midMerge(t);
  git(root, 'commit', '-q', '-m', 'merged');
  git(root, 'checkout', '-q', 'dev');
  write(root, `${GEN}/10-items.mts`, 'export const css = "color:#fff";\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'dev brings a colour');
  git(root, 'checkout', '-q', 'lane');
  git(root, 'merge', '-q', '--no-commit', '--no-ff', 'dev');
  assert.equal((await hygiene(root)).code, 0);
  write(root, `${GEN}/20-detail.mts`, 'export const css = "color:#000";\n');
  git(root, 'add', '-A');
  const { code, lines } = await hygiene(root);
  assert.equal(code, 1, lines.join('\n'));
  assert.deepEqual(lines.filter((line) => line.startsWith('FE_BRAND_CANVAS_LITERAL')).map((line) => line.split(' ')[1]), [`${GEN}/20-detail.mts`]);
});
