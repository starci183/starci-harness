// proves: HFS_DEP_VERSION_SKEW
// proves: HFS_DEP_VERSION_SKEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openHfs } from './slots.mjs';
import { depFindings } from '../rules/app/deps.mjs';

const CODE = 'HFS_DEP_VERSION_SKEW';
const WORKSPACE = 'fe/packages/ui/package.json';

test(`${CODE}@reject a conflicting dependency and accept the aligned version`, (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-direct-deps-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const files = ['package.json', WORKSPACE];
  fs.mkdirSync(path.dirname(path.join(repoRoot, WORKSPACE)), { recursive: true });
  const declaration = {
    hfs: 3, kind: 'app', project: 'proof', sides: {
      be: { apps: [{ name: 'api', kind: 'api' }] },
      fe: { apps: [{ name: 'web', kind: 'next' }], optionalSlots: ['fe.package.ui'] },
    },
  };
  fs.writeFileSync(path.join(repoRoot, 'hfs.json'), JSON.stringify(declaration));
  const { repo } = openHfs({ repoRoot });
  fs.writeFileSync(path.join(repoRoot, 'package.json'), JSON.stringify({ private: true, workspaces: ['fe/packages/*'], dependencies: { 'left-pad': '1.3.0' } }));
  fs.writeFileSync(path.join(repoRoot, WORKSPACE), JSON.stringify({ name: '@proof/ui', dependencies: { 'left-pad': '1.0.0' } }));
  const args = { repoRoot, files, repo }; // not an object literal: depFindings reads only repoRoot and files
  assert.equal(depFindings(args)[0]!.code, CODE);
  fs.writeFileSync(path.join(repoRoot, WORKSPACE), JSON.stringify({ name: '@proof/ui', dependencies: { 'left-pad': '1.3.0' } }));
  assert.deepEqual(depFindings(args), []);
});

test(`${CODE}@reject a nested copy in a root lock larger than a source file may be`, (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-large-lock-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  fs.writeFileSync(path.join(repoRoot, 'package.json'), JSON.stringify({ private: true, dependencies: { 'left-pad': '1.3.0' } }));
  const packages = { 'node_modules/left-pad': { version: '1.3.0' }, 'node_modules/other': { version: '1.0.0', integrity: 'x'.repeat(1_100_000) }, 'node_modules/other/node_modules/left-pad': { version: '1.0.0' } };
  fs.writeFileSync(path.join(repoRoot, 'package-lock.json'), JSON.stringify({ packages }));
  assert.deepEqual(depFindings({ repoRoot, files: ['package.json', 'package-lock.json'] }).map((finding) => finding.code), [CODE]);
});
