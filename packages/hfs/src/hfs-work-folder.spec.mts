// proves: HFS_STARCIWORK_FORBIDDEN, HFS_STACKS_SHAPE
// The Work of an app lives in .starcistacks/ (concepts/, writing/, uat/, brand/, master-plan.yaml), each folder holding what its slot lists; the retired folder
// beside it is ONE error that names the command which moves it, tracked or only left on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { RESERVED_STACK_FOLDERS } from '../runtime/scripts/hfs/rules/stacks.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';
import { LEGACY_WORK_CODE, LEGACY_WORK_DIR } from '../runtime/scripts/lib/legacy-work.mjs';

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

test(`HFS_STARCIWORK_FORBIDDEN: the retired folder is one error that says where each part goes, however many files it holds`, (t) => {
  const { put, run } = appOf(t);
  const old = ['.gitignore', 'workspace.yaml', 'master-plan.yaml', 'brand/index.yaml', 'concepts/README.md', 'concepts/orders.md', 'prompts/shared/voice.md', 'features/orders/index.yaml']
    .map((file) => `${LEGACY_WORK_DIR}/${file}`);
  put(...old);
  const about = run(old, true).filter((finding) => String(finding.path).startsWith(LEGACY_WORK_DIR) || String(finding.message).includes(LEGACY_WORK_DIR));
  assert.deepEqual(about.map(({ code, path: file, level }) => ({ code, file, level })), [{ code: LEGACY_WORK_CODE, file: LEGACY_WORK_DIR, level: 'error' }]);
  const said = String(about[0]?.message);
  for (const part of ['concepts/', 'brand/', 'master-plan.yaml', '.starcistacks/writing/', 'workspace.yaml', 'hfs.json', '.gitignore', 'contexts/project/work/old-folder.yaml']) assert.ok(said.includes(part), `${part}: ${said}`);
  assert.doesNotMatch(said, /starci app|npm run|--execute/u, 'no command converts an app: its files are edited');
  assert.ok(fs.existsSync(new URL('../../../contexts/project/work/old-folder.yaml', import.meta.url)), 'the truth the message names exists');
});

test(`HFS_STARCIWORK_FORBIDDEN: its title and meaning name the retired folder, not the folder that replaced it`, () => {
  const codes = parseYaml(fs.readFileSync(new URL('../runtime/modules/core/failure-codes.yaml', import.meta.url), 'utf8')) as Record<string, Record<string, string>>;
  const entry = codes[LEGACY_WORK_CODE] ?? {};
  for (const key of ['title', 'title_vi', 'meaning_vi']) assert.equal(/\.starci\w+/u.exec(entry[key] ?? '')?.[0], LEGACY_WORK_DIR, key);
});

test(`HFS_STARCIWORK_FORBIDDEN: a folder only on disk is the same one error, and an app without it has none`, (t) => {
  const { repoRoot, put, run } = appOf(t);
  put(`${LEGACY_WORK_DIR}/evidence/look/a.png`);
  const codes = () => run(['hfs.json'], true).filter((finding) => finding.code === LEGACY_WORK_CODE).map(({ path: file }) => file);
  assert.deepEqual(codes(), [LEGACY_WORK_DIR]);
  fs.rmSync(path.join(repoRoot, LEGACY_WORK_DIR), { recursive: true, force: true });
  assert.deepEqual(codes(), []);
});

test(`HFS_STARCIWORK_FORBIDDEN: a side's own folder is named, and the check cache that mirrors the old names is not Work`, (t) => {
  const { put, run } = appOf(t);
  const files = [`fe/${LEGACY_WORK_DIR}/brand/index.yaml`, `.starcistacks/cache/check/hfs/${LEGACY_WORK_DIR}.jsonl`, `.starcistacks/cache/check/hfs/${LEGACY_WORK_DIR}/concepts.jsonl`];
  put(...files);
  assert.deepEqual(run(files).filter((finding) => finding.code === LEGACY_WORK_CODE).map(({ path: file }) => file), [`fe/${LEGACY_WORK_DIR}`]);
});

test(`HFS_STACKS_SHAPE: the Work in .starcistacks/ holds what its slots list and nothing else`, (t) => {
  const { put, run } = appOf(t);
  const at = (file: string) => `.starcistacks/${file}`;
  const legal = ['master-plan.yaml', 'brand/brand.md', 'brand/index.yaml', 'brand/assets/direction/list.html', 'concepts/README.md', 'concepts/orders.md',
    'concepts/index.yaml', 'concepts/orders/index.yaml', 'writing/README.md', 'writing/shared/voice.md', 'writing/items/part-1/rules.md', 'uat/sign-in.yaml'].map(at);
  const refused = ['concepts/orders/notes.md', 'concepts/run.log', 'writing/items/data.yaml', 'writing/secrets/x.enc', 'uat/1-390.png', 'uat/sign-in/result.json', 'index.yaml'].map(at);
  const folders = ['features/orders/index.yaml', 'evidence/look/a.png'].map(at); // one finding a folder
  put(...legal, ...refused, ...folders);
  const named = (files: string[]) => run(files).filter((finding) => finding.code === 'HFS_STACKS_SHAPE' && files.some((file) => file === finding.path || file.startsWith(`${String(finding.path)}/`))).map(({ path: file }) => String(file));
  assert.deepEqual(named(legal), []);
  assert.deepEqual([...new Set(named([...legal, ...refused, ...folders]))].sort(), [...refused, at('features'), at('evidence')].sort());
});

test('brand, concepts, writing, uat, canvas, images and seeds can never be an environment', () => {
  for (const name of ['brand', 'concepts', 'writing', 'uat', 'canvas', 'images', 'seeds']) assert.ok(RESERVED_STACK_FOLDERS.has(name), name);
});
