// proves: HFS_STARCIWORK_FORBIDDEN
// The app admits no per-feature Work documents: its boundary refuses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

test(`HFS_STARCIWORK_FORBIDDEN: judge tracked and local Work leftovers`, (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-work-boundary-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  execFileSync('git', ['-C', repoRoot, 'init', '-q'], { env: withoutGitLocalEnv(process.env), stdio: 'ignore' });
  const declaration = {
    hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } },
  };
  const feature = '.starciwork/features/orders/index.yaml';
  const allowed = ['.starciwork/.gitignore', '.starciwork/workspace.yaml', '.starciwork/brand/index.yaml',
    '.starciwork/concepts/index.yaml', '.starciwork/concepts/where-things-live/index.yaml',
    '.starciwork/concepts/README.md', '.starciwork/concepts/orders.md'];
  for (const file of [...allowed, feature]) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), file.endsWith('.yaml') ? '{}\n' : '');
  }
  const findings = (files: string[], tree = false) => checkRepo({ repoRoot, declaration, files, tree }).findings
    .filter((finding) => finding.code === 'HFS_STARCIWORK_FORBIDDEN');
  const tracked = findings([...allowed, feature]);
  assert.deepEqual(tracked.map(({ code, path: file, level }) => ({ code, file, level })), [{
    code: 'HFS_STARCIWORK_FORBIDDEN', file: feature, level: 'error',
  }]);
  const untracked = findings(allowed, true);
  assert.deepEqual(untracked.map(({ code, path: file }) => ({ code, file })), [{
    code: 'HFS_STARCIWORK_FORBIDDEN', file: '.starciwork/features',
  }], 'removing a leftover from the index must not hide the local forbidden tree');

  fs.rmSync(path.join(repoRoot, '.starciwork', 'features'), { recursive: true, force: true });
  assert.deepEqual(findings(allowed, true), [], 'workspace metadata, brand evidence and the concept records remain legal');

  const note = '.starciwork/concepts/where-things-live/notes.md';
  fs.writeFileSync(path.join(repoRoot, note), '');
  assert.deepEqual(findings([...allowed, note]).map(({ path: file }) => file), [note],
    'a concept folder holds its record only');
  fs.rmSync(path.join(repoRoot, note));
  assert.deepEqual(findings(['.starciwork/.gitignore'], true), [], 'untracked brand and concept folders are legal local Work');

  // The app's own authoring prompts: Markdown at any depth under prompts/, nothing else there.
  const prompts = ['.starciwork/prompts/README.md', '.starciwork/prompts/shared/voice.md', '.starciwork/prompts/items/part-1/rules.md'];
  const promptData = '.starciwork/prompts/items/data.yaml';
  for (const file of [...prompts, promptData]) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), '');
  }
  assert.deepEqual(findings([...allowed, ...prompts]), [], 'the authoring prompts are legal Work');
  assert.deepEqual(findings(['.starciwork/.gitignore'], true), [], 'an untracked prompts folder is legal local Work');
  assert.deepEqual(findings([...prompts, promptData]).map(({ path: file }) => file), [promptData], 'prompts/ holds Markdown only');
  const all = checkRepo({ repoRoot, declaration, files: [...allowed, ...prompts], tree: false }).findings;
  assert.deepEqual(all.filter((finding) => prompts.includes(finding.path as string)), [], 'no slot finding names a prompt');
});
