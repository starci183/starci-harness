// proves: HFS_LOCKFILE_STALE
// `lockfile-stale`: a tracked package-lock.json states the ranges of the package.json files it stands for, the root lock and a nested one alike.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRepo } from './check.mjs';
import { specPins } from '../../../../test/helpers/spec-pins.mjs';

const CODE = 'HFS_LOCKFILE_STALE';
// The docs site is declared: a path whose place is refused gets no further line (refused-place.mts).
const DECLARATION = { hfs: 3, kind: 'app', project: 'proof', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } }, docs: { sites: [{ name: 'guide', stack: 'nextra', locales: ['vi', 'en'], defaultLocale: 'vi' }] } };

/** A package.json and the entry a lock that was made from it holds. */
const DOCS = { dependencies: { 'left-pad': '1.3.0' }, devDependencies: { typescript: '5.9.3' }, peerDependencies: { react: '^19.0.0' }, optionalDependencies: { fsevents: '2.3.3' } };

interface Tree {
  write(file: string, value: unknown): void;
  findings(only?: string[]): ReturnType<typeof checkRepo>['findings'];
}

function tree(t: TestContext): Tree {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-lock-stale-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const files = new Set<string>();
  const write = (file: string, value: unknown): void => {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), JSON.stringify(value));
    files.add(file);
  };
  write('hfs.json', DECLARATION);
  return {
    write,
    findings: (only) => checkRepo({ repoRoot, pins: specPins(), files: [...files], ...(only ? { only } : {}) }).findings.filter((finding) => finding.code === CODE),
  };
}

const lockOf = (entries: Record<string, unknown>) => ({ lockfileVersion: 3, packages: { ...entries, 'node_modules/left-pad': { version: '1.3.0', dependencies: { other: '1.0.0' } } } });

test(`${CODE}@a nested lock one version behind is a finding, and remaking it ends the finding`, (t) => {
  const app = tree(t);
  app.write('docs/guide/package.json', { ...DOCS, devDependencies: { typescript: '6.0.0' } });
  app.write('docs/guide/package-lock.json', lockOf({ '': DOCS }));
  const [stale, ...rest] = app.findings();
  assert.equal(rest.length, 0);
  assert.equal(stale?.path, 'docs/guide/package-lock.json');
  for (const part of ['docs/guide/package.json', 'devDependencies typescript', '"6.0.0"', '"5.9.3"', '`npm install --package-lock-only` in docs/guide']) {
    assert.ok(stale?.message?.includes(part), `${part}: ${stale?.message ?? ''}`);
  }
  app.write('docs/guide/package-lock.json', lockOf({ '': { ...DOCS, devDependencies: { typescript: '6.0.0' } } }));
  assert.deepEqual(app.findings(), []);
  app.write('docs/guide/package.json', DOCS);
  assert.equal(app.findings().length, 1, 'a change of the manifest alone brings it back');
});

test(`${CODE}@every section is compared both ways`, (t) => {
  const app = tree(t);
  app.write('docs/guide/package.json', DOCS);
  app.write('docs/guide/package-lock.json', lockOf({ '': { dependencies: { gone: '1.0.0', 'left-pad': '1.3.0' } } }));
  assert.deepEqual(app.findings().map((finding) => [finding['section'], finding['dependency'], finding['declared'], finding['locked']]), [
    ['dependencies', 'gone', null, '1.0.0'],
    ['devDependencies', 'typescript', '5.9.3', null],
    ['peerDependencies', 'react', '^19.0.0', null],
    ['optionalDependencies', 'fsevents', '2.3.3', null],
  ]);
});

test(`${CODE}@a workspace entry behind in the root lock is a finding`, (t) => {
  const app = tree(t);
  const root = { private: true, workspaces: ['fe/packages/*'] };
  app.write('package.json', root);
  app.write('fe/packages/ui/package.json', { name: '@proof/ui', dependencies: { 'left-pad': '1.3.0' } });
  app.write('package-lock.json', lockOf({ '': {}, 'fe/packages/ui': { dependencies: { 'left-pad': '1.0.0' } } }));
  assert.deepEqual(app.findings().map((finding) => [finding.path, finding['manifest'], finding['dependency']]), [['package-lock.json', 'fe/packages/ui/package.json', 'left-pad']]);
});

test(`${CODE}@clean locks pass, and a lock or an entry with no tracked package.json is not judged`, (t) => {
  const app = tree(t);
  app.write('docs/guide/package.json', { ...DOCS, dependencies: { 'left-pad': '1.3.0', fsevents: '2.3.3' } });
  app.write('docs/guide/package-lock.json', lockOf({ '': DOCS, '../shared': { dependencies: { a: '1.0.0' } } }));
  app.write('tools/alone/package-lock.json', lockOf({ '': DOCS }));
  assert.deepEqual(app.findings(), []);
});

test(`${CODE}@a run limited to files judges the lock whose manifest or self is among them`, (t) => {
  const app = tree(t);
  app.write('docs/guide/package.json', { ...DOCS, devDependencies: { typescript: '6.0.0' } });
  app.write('docs/guide/package-lock.json', lockOf({ '': DOCS }));
  assert.equal(app.findings(['docs/guide/package.json']).length, 1);
  assert.equal(app.findings(['docs/guide/package-lock.json']).length, 1);
  assert.deepEqual(app.findings(['hfs.json']), []);
});
