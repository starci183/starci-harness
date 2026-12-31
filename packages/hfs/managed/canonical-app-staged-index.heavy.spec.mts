// The staged managed guard (`starci app check --staged`) judges what the Git index holds, whatever the working copy shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, gitEnv, run, scaffolded } from '../test/helpers/canonical-app.mjs';
import { addGallerySite } from '../test/helpers/gallery-site.mjs';

/** Add a synthetic regular file to the index only, leaving the rendered checkout untouched. */
function indexOnly(root: string, name: string, text: string): void {
  const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, env: gitEnv, input: text, encoding: 'utf8', windowsHide: true });
  assert.equal(blob.status, 0, blob.stderr);
  git(root, 'update-index', '--add', '--cacheinfo', '100644', blob.stdout.trim(), name);
}

test('the staged managed guard checks retired workflows even when absent on disk', async (t) => {
  const root = await scaffolded(t);
  const file = '.github/workflows/k3s-deploy.yml';
  assert.equal(fs.existsSync(path.join(root, file)), false);
  indexOnly(root, file, 'name: obsolete\n');
  const result = await run(['check', '--staged'], { cwd: root });
  assert.equal(result.code, 1, result.out + result.err);
  assert.ok(result.out.includes(file + ' is no longer used') && result.out.includes('index'), result.out);
  assert.equal(fs.existsSync(path.join(root, file)), false);
});

test('the staged managed guard renders the workspace inventory in the index', async (t) => {
  const root = await scaffolded(t);
  indexOnly(root, 'packages/sample/package.json', '{"name":"sample"}\n');
  indexOnly(root, 'packages/sample/src/index.ts', 'export {};\n');
  const result = await run(['check', '--staged'], { cwd: root });
  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.out, /eslint\.config\.mjs is missing/u);
  assert.ok(result.out.includes('index'), result.out);
  assert.equal(fs.existsSync(path.join(root, 'packages/sample')), false);
});

test('the staged managed guard checks the index even when only the working copy was repaired', async (t) => {
  const root = await scaffolded(t);
  // the app asked for the gallery site, so its lockfile is one of those the guard reads
  await addGallerySite(root, 'bundled');
  git(root, 'add', '--', 'fe/gallery');
  const file = '.editorconfig';
  const disk = path.join(root, file);
  const original = fs.readFileSync(disk, 'utf8');
  const fault = original.replace('indent_size = 4', 'indent_size = 8');
  assert.notEqual(fault, original);
  const checkIndex = async (name: string) => {
    const result = await run(['check', '--staged'], { cwd: root });
    assert.equal(result.code, 1, result.out + result.err);
    assert.ok(result.out.includes(name) && result.out.includes('index'), result.out);
    assert.equal(fs.readFileSync(disk, 'utf8'), original);
  };
  fs.writeFileSync(disk, fault);
  git(root, 'add', '--', file);
  fs.writeFileSync(disk, original);
  await checkIndex(file);
  git(root, 'rm', '--cached', '-f', '--', file);
  await checkIndex(file);
  git(root, 'add', '--', file);
  for (const name of ['hfs.json', '.starcistacks/application-stacks.yaml']) {
    const declaration = path.join(root, name);
    const clean = fs.readFileSync(declaration);
    fs.writeFileSync(declaration, '{}\n');
    git(root, 'add', '--', name);
    fs.writeFileSync(declaration, clean);
    await checkIndex(name);
    git(root, 'add', '--', name);
  }
  indexOnly(root, 'package.json', '{');
  await checkIndex('package.json');
  git(root, 'add', '--', 'package.json');
  const lock = 'fe/gallery/package-lock.json';
  const lockPath = path.join(root, lock);
  const originalLock = fs.existsSync(lockPath) ? fs.readFileSync(lockPath) : null;
  fs.writeFileSync(lockPath, '{}\n');
  git(root, 'add', '--', lock);
  if (originalLock) fs.writeFileSync(lockPath, originalLock);
  else fs.unlinkSync(lockPath);
  await checkIndex(lock);
  git(root, 'add', '--', lock);
  fs.writeFileSync(path.join(root, 'README.md'), fs.readFileSync(path.join(root, 'README.md'), 'utf8') + '\nLocal note.\n');
  const restored = await run(['check', '--staged'], { cwd: root });
  assert.equal(restored.code, 0, restored.out + restored.err);
});
