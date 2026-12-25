// proves: HFS_WORK_AGENT_DATA
// The managed .gitignore block admits every Work file the slots of .starcistacks/ list and refuses agent output beside it, so the commit hook's hygiene
// (managed/hygiene.mts) never refuses a file `starci app check` accepts, and refuses what it does not. Live failure: the writing rules of StarCi Next were a declared
// slot while the ignore file still refused them, so every commit of one was rejected.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';
import { hygieneFindings, judge } from '../managed/hygiene.mjs';

const template = fs.readFileSync(path.join(import.meta.dirname, '..', 'templates', 'app', 'gitignore'), 'utf8').split('\n').filter((line) => !line.includes('{{')).join('\n');
const ADMITTED = ['master-plan.yaml', 'brand/brand.md', 'brand/index.yaml', 'brand/assets/direction/list.html', 'concepts/README.md', 'concepts/orders.md', 'concepts/index.yaml', 'concepts/orders/index.yaml',
  'writing/README.md', 'writing/shared/voice.md', 'uat/sign-in.yaml'].map((file) => `.starcistacks/${file}`);
const REFUSED = ['concepts/run.log', 'concepts/shot.png', 'writing/draft.json', 'uat/1-390.png', 'uat/sign-in/result.json', 'evidence/look/a.png', 'logs/x.md', 'runtime.sqlite'].map((file) => `.starcistacks/${file}`);

test('HFS_WORK_AGENT_DATA: the managed .gitignore block admits the Work and the hook refuses agent output beside it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-work-ignore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = withoutGitLocalEnv(process.env);
  execFileSync('git', ['init', '-q'], { cwd: root, env, stdio: 'ignore' });
  fs.writeFileSync(path.join(root, '.gitignore'), template);
  for (const file of [...ADMITTED, ...REFUSED]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'x\n');
  }
  const ignored = spawnSync('git', ['check-ignore', ...ADMITTED, ...REFUSED], { cwd: root, env, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  assert.deepEqual(ignored.sort(), [...REFUSED].sort());
  assert.deepEqual(hygieneFindings([...ADMITTED, ...REFUSED], new Set(ignored)).filter((finding) => finding.code === 'HFS_WORK_AGENT_DATA').map((finding) => finding.file).sort(), [...REFUSED].sort());
  // The whole hook path, which asks git itself what is ignored.
  assert.deepEqual(judge(root, [...ADMITTED, ...REFUSED]).findings.filter((finding) => finding.code === 'HFS_WORK_AGENT_DATA').map((finding) => finding.file).sort(), [...REFUSED].sort());
});
