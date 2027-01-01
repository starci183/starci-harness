// proves: HFS_STACKS_SHAPE
// The Work of an app lives in .starcistacks/ (concepts/, writing/, uat/, brand/, master-plan.yaml), each folder holding what its slot lists; the retired folder
// beside them, like any folder the shape does not declare, is refused by the general rules, tracked or only left on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkRepo } from './check.mjs';
import { RESERVED_STACK_FOLDERS } from '../rules/stack/stacks.mjs';
import { withoutGitLocalEnv } from '../../lib/git.mjs';

const declaration = {
  hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } },
};

function appOf(t: { after: (fn: () => void) => void }) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-work-folder-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  execFileSync('git', ['-C', repoRoot, 'init', '-q'], { env: withoutGitLocalEnv(process.env), stdio: 'ignore' });
  const put = (...files: string[]) => {
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
      fs.writeFileSync(path.join(repoRoot, file), file.endsWith('.yaml') ? '{}\n' : '');
    }
  };
  const run = (files: string[], tree = false) => checkRepo({ repoRoot, declaration, files, tree }).findings;
  return { repoRoot, put, run };
}

/** A Work folder the shape does not declare. */
const OUTSIDE = '.work';

test('a folder the shape does not declare is refused once, as a folder, by the general path rule', (t) => {
  const { put, run } = appOf(t);
  const files = [`${OUTSIDE}/concepts/orders.md`, `fe/${OUTSIDE}/brand/index.yaml`];
  put(...files);
  // one line per folder no slot knows, not one per file
  const about = run(files, true).filter((finding) => String(finding.path).includes(OUTSIDE) && finding.code === 'HFS_SLOT_UNDECLARED');
  assert.deepEqual(about.map((finding) => String(finding.path)).sort(), [`${OUTSIDE}/`, `fe/${OUTSIDE}/`]);
});

test('such a folder only left on disk is an untracked entry of the root', (t) => {
  const { repoRoot, put, run } = appOf(t);
  put(`${OUTSIDE}/evidence/a.png`);
  const named = () => run(['hfs.json'], true).filter((finding) => finding.code === 'HFS_UNTRACKED_ROOT_ENTRY' && finding.path === OUTSIDE);
  assert.equal(named().length, 1);
  fs.rmSync(path.join(repoRoot, OUTSIDE), { recursive: true, force: true });
  assert.equal(named().length, 0);
});

test(`HFS_STACKS_SHAPE: the Work in .starcistacks/ holds what its slots list and nothing else`, (t) => {
  const { put, run } = appOf(t);
  const at = (file: string) => `.starcistacks/${file}`;
  const legal = ['master-plan.yaml', 'brand/brand.md', 'brand/index.yaml', 'brand/assets/direction/list.html', 'concepts/README.md', 'concepts/orders.md',
    'concepts/index.yaml', 'concepts/orders/index.yaml', 'writing/README.md', 'writing/shared/voice.md', 'writing/items/part-1/rules.md', 'uat/sign-in.yaml'].map(at);
  const refused = ['concepts/orders/notes.md', 'concepts/run.log', 'writing/items/data.yaml', 'writing/secrets/x.enc.yaml', 'uat/1-390.png', 'uat/sign-in/result.json', 'index.yaml'].map(at);
  const folders = ['features/orders/index.yaml', 'evidence/look/a.png'].map(at); // one finding a folder
  put(...legal, ...refused, ...folders);
  const named = (files: string[]) => run(files).filter((finding) => finding.code === 'HFS_STACKS_SHAPE' && files.some((file) => file === finding.path || file.startsWith(`${String(finding.path)}/`))).map(({ path: file }) => String(file));
  assert.deepEqual(named(legal), []);
  assert.deepEqual([...new Set(named([...legal, ...refused, ...folders]))].sort(), [...refused, at('features'), at('evidence')].sort());
});

test('brand, concepts, writing, uat, canvas, images and seeds can never be an environment', () => {
  for (const name of ['brand', 'concepts', 'writing', 'uat', 'canvas', 'images', 'seeds']) assert.ok(RESERVED_STACK_FOLDERS.has(name), name);
});
