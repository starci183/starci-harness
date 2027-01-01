// proves: HFS_APP_GALLERY_REGION_LOST
// `app-gallery-invalid` against the lane base (rules/gallery-coupling.mts, contexts/app/brand.md): `starci app check` refuses a part a shape record drops in silence, and
// every record the skeleton writes is valid.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { starterDeclaration } from '../../../../../scaffold/app.mjs';
import { recordTextProblems } from '../../gallery/shape-yaml.mjs';
import { kindOfFolder } from './gallery-shapes.mjs';
import { bundledPresets } from '../../../../../managed/index.mjs';
import { nativeOrchestrate } from '../../../../../test/fixtures/orchestrate.mts';
import { main } from '../../../../../src/main.mjs';

test('the starter records are valid', () => {
  const skeleton = fileURLToPath(new URL('../../../../../templates/fe/skeleton/', import.meta.url));
  const files = fs.globSync('apps/*/src/**/shape.yaml', { cwd: skeleton });
  assert.ok(files.length >= 11);
  for (const file of files) {
    const folder = `fe/${path.dirname(file).replaceAll('\\', '/')}`;
    assert.deepEqual(recordTextProblems(fs.readFileSync(path.join(skeleton, file), 'utf8'), kindOfFolder(folder), { exists: () => true, shared: () => null }), [], file);
  }
});

const FILE = 'fe/apps/web/src/features/pages/LeadPage/shape.yaml';
const FEATURE = 'fe/apps/web/src/features/pages/LeadPage/index.tsx';
const record = (parts: string, has: string): string => `title: Lead
area: leads
at: /leads/[id]
purpose: One lead.
parts:
${parts}shapes:
  main: {title: One, has: [${has}], loading: false}
considered: []
review: null
`;
const part = (id: string): string => `  ${id}: {title: T, component: Section, place: open, why: w}\n`;
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
};
const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
/** An app on a lane whose base (origin/dev) holds the record with two parts. */
function app(t: TestContext): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-shape-base-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.email', 'a@b.c'], ['user.name', 'n'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']] as const) git(root, 'config', key, value);
  write(root, 'hfs.json', `${JSON.stringify(starterDeclaration('fixture', undefined), null, 2)}\n`);
  write(root, 'fe/apps/web/src/app/[locale]/leads/[id]/page.tsx', 'import { LeadPage } from "@/features/pages/LeadPage"\nexport default LeadPage\n');
  write(root, FEATURE, 'export const LeadPage = () => null\n');
  write(root, FILE, record(part('header') + part('timeline'), 'header, timeline'));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'one');
  git(root, 'update-ref', 'refs/remotes/origin/dev', git(root, 'rev-parse', 'HEAD'));
  git(root, 'switch', '-q', '-c', 'lane/x');
  return root;
}

test('`starci app check` refuses a lost part in both environments, on the lane base', async (t) => {
  const root = app(t);
  // a front end alone: the contract emit of a back end needs an installed one
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: Record<string, unknown> };
  write(root, 'hfs.json', JSON.stringify({ ...declared, sides: { fe: declared.sides['fe'] } }));
  write(root, FILE, record(part('header'), 'header'));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'two');
  for (const env of ['prod', 'local']) {
    let stdout = '';
    let stderr = '';
    const code = await main(['check', '--gate', 'hfs', '--json', '--env', env], { cwd: root, presets: bundledPresets(), orchestrate: nativeOrchestrate, env: { PATH: process.env.PATH }, stdout: (text: string) => { stdout += text; }, stderr: (text: string) => { stderr += text; } });
    assert.equal(code, 1, stderr);
    const findings = (JSON.parse(stdout) as { findings: { code: string; level: string; report?: boolean }[] }).findings.filter((finding) => finding.code === 'HFS_APP_GALLERY_REGION_LOST');
    assert.deepEqual(findings.map((finding) => [finding.level, finding.report ?? false]), [['error', false]], env);
  }
});
