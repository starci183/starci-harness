// proves: HFS_SLOT_REQUIRED_MISSING
// proves: HFS_SLOT_REQUIRED_MISSING
// proves: HFS_MIN_INSTANCES
// proves: HFS_MIN_INSTANCES
// proves: HFS_REQUIRED_FILE_MISSING
// proves: HFS_REQUIRED_FILE_MISSING
// proves: HFS_UNTRACKED_ROOT_ENTRY
// proves: HFS_UNTRACKED_ROOT_ENTRY
// proves: HFS_EMPTY_DIR
// proves: HFS_EMPTY_DIR
// proves: HFS_GHOST_TREE
// proves: HFS_GHOST_TREE
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkRepo as checkRepoWith, checkRepository as checkRepositoryWith } from './check.mjs';
import type { CheckFinding, CheckRepoInput, CheckRepositoryInput } from './check.mjs';
import { loadSlotManifest } from '../slot/slots.mjs';
import { APP, TWO_FE_APPS } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import type { AppDeclaration } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import { specPins } from '../../../../test/helpers/spec-pins.mjs';
import { cleanRepoCopy, removeCleanRepos } from '../../../../test/helpers/clean-repo-copy.mjs';

const SLOT_REQUIRED_MISSING = 'HFS_SLOT_REQUIRED_MISSING';
const MIN_INSTANCES = 'HFS_MIN_INSTANCES';
const REQUIRED_FILE_MISSING = 'HFS_REQUIRED_FILE_MISSING';
const UNTRACKED_ROOT_ENTRY = 'HFS_UNTRACKED_ROOT_ENTRY';
const EMPTY_DIR = 'HFS_EMPTY_DIR';
const GHOST_TREE = 'HFS_GHOST_TREE';

const manifest = loadSlotManifest();
const checkRepo = (options: Omit<CheckRepoInput, 'manifest'>) => checkRepoWith({ ...options, manifest });
const checkRepository = (options: Omit<CheckRepositoryInput, 'manifest'>) => checkRepositoryWith({ ...options, manifest });
const repoOf = (declaration: AppDeclaration, mutate?: (dir: string) => unknown) => cleanRepoCopy(declaration, { typescript: true, mutate });
test.after(removeCleanRepos);

const put = (dir: string, relative: string, text = 'export {};\n') => {
  const target = path.join(dir, ...relative.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
};
const drop = (dir: string, relative: string) => fs.rmSync(path.join(dir, ...relative.split('/')), { recursive: true, force: true });
const mkdir = (dir: string, relative: string) => fs.mkdirSync(path.join(dir, ...relative.split('/')), { recursive: true });
const only = (result: { findings: CheckFinding[] }, code: string) => result.findings.filter((f) => f.code === code);

test(`violating: a missing required file is ${SLOT_REQUIRED_MISSING}, per slot and per app of a side with several apps`, () => {
  const be = checkRepo({ pins: specPins(), repoRoot: repoOf(APP, (dir) => drop(dir, '.nvmrc')) });
  assert.equal(be.ok, false);
  const [rootFile] = only(be, SLOT_REQUIRED_MISSING);
  assert.equal(rootFile?.path, '.nvmrc');
  assert.equal(rootFile?.slot, 'app.tool-config');

  const fe = checkRepo({ pins: specPins(), repoRoot: repoOf(TWO_FE_APPS, (dir) => drop(dir, 'fe/apps/admin/src/app/global-error.tsx')) });
  const [perApp] = only(fe, SLOT_REQUIRED_MISSING);
  assert.equal(only(fe, SLOT_REQUIRED_MISSING).length, 1);
  assert.equal(perApp?.app, 'admin');
  assert.equal(perApp?.slot, 'fe.app.next');

  const feature = checkRepo({ pins: specPins(), repoRoot: repoOf(APP, (dir) => drop(dir, 'be/src/features/api/orders/index.ts')) });
  assert.deepEqual(only(feature, SLOT_REQUIRED_MISSING).map((f) => f.path), ['be/src/features/api/orders/index.ts']);
});

test('a file that lies beside the instances of a folder slot is judged for its place and is no instance that lacks files', () => {
  const stray = 'be/src/features/api/orders-homes.spec.ts';
  const result = checkRepo({ pins: specPins(), repoRoot: repoOf(APP, (dir) => put(dir, stray)) });
  assert.deepEqual(only(result, SLOT_REQUIRED_MISSING), []);
  assert.deepEqual(only(result, 'BE_KIND_EMPTY').map((f) => f.path), [stray]);
});

test(`valid: every required file and instance tracked leaves ${SLOT_REQUIRED_MISSING} and ${MIN_INSTANCES} silent`, () => {
  for (const declaration of [APP, TWO_FE_APPS]) {
    const result = checkRepo({ pins: specPins(), repoRoot: repoOf(declaration) });
    assert.deepEqual(only(result, SLOT_REQUIRED_MISSING), []);
    assert.deepEqual(only(result, MIN_INSTANCES), []);
  }
});

test(`violating: a be side without a feature is ${MIN_INSTANCES}`, () => {
  const result = checkRepo({ pins: specPins(), repoRoot: repoOf(APP, (dir) => drop(dir, 'be/src/features')) });
  const [finding] = only(result, MIN_INSTANCES);
  assert.equal(finding?.slot, 'be.feature');
  assert.equal(finding?.min, 1);
  assert.equal(finding?.count, 0);
});

test(`violating: the molds report a feature without its index as ${REQUIRED_FILE_MISSING}`, () => {
  const dir = repoOf(APP, (d) => put(d, 'be/src/modules/domain/order/a.ts'));
  const result = checkRepository({ pins: specPins(), repoRoot: dir });
  const [finding] = only(result, REQUIRED_FILE_MISSING);
  assert.equal(result.ok, false);
  assert.equal(finding?.level, 'error');
  assert.equal(finding?.source, 'mold');
  assert.equal(finding?.path, 'be/src/modules/domain/order/index.ts');
  assert.equal(result.molds.status, 'ran');
});

test(`valid: a clean app is clean to its molds, with no ${REQUIRED_FILE_MISSING}`, () => {
  for (const declaration of [APP, TWO_FE_APPS]) {
    const result = checkRepository({ pins: specPins(), repoRoot: repoOf(declaration) });
    assert.deepEqual(only(result, REQUIRED_FILE_MISSING), []);
  }
});

test(`violating: an empty directory is ${EMPTY_DIR}, the topmost one however many sit below it`, () => {
  const dir = repoOf(APP, (d) => { mkdir(d, 'be/src/modules/business/a/b'); mkdir(d, 'be/src/modules/business/c'); });
  const found = only(checkRepo({ pins: specPins(), repoRoot: dir }), EMPTY_DIR);
  assert.deepEqual(found.map((f) => [f.path, f.below]), [['be/src/modules/business', 3]]);
  assert.equal(found[0]?.level, 'error');
});

test(`valid: one file below makes a chain not empty, and ignored slots are not reported for ${EMPTY_DIR}`, () => {
  const chain = repoOf(APP, (d) => { mkdir(d, 'be/src/modules/x/y/z'); put(d, 'be/src/modules/kept/deep/er/file.ts'); });
  assert.deepEqual(only(checkRepo({ pins: specPins(), repoRoot: chain }), EMPTY_DIR).map((f) => f.path), ['be/src/modules/x']);
  const ignored = repoOf(APP, (d) => { mkdir(d, 'be/dist/empty'); mkdir(d, 'node_modules/pkg/empty'); mkdir(d, 'coverage/lcov'); });
  const result = checkRepo({ pins: specPins(), repoRoot: ignored });
  assert.deepEqual(only(result, EMPTY_DIR), []);
  assert.deepEqual(only(result, GHOST_TREE), []);
});

test(`valid: an empty directory git ignores (the Sonar scanner's temp directory) is no ${EMPTY_DIR} and no ${GHOST_TREE}`, () => {
  const dir = repoOf(APP, (d) => { fs.appendFileSync(path.join(d, '.gitignore'), '\n.scannerwork/\n'); mkdir(d, '.scannerwork/.sonartmp/1'); mkdir(d, 'be/src/modules/bussiness'); put(d, 'be/src/modules/business/a.ts'); });
  const result = checkRepo({ pins: specPins(), repoRoot: dir });
  assert.ok(!only(result, EMPTY_DIR).some((f) => String(f.path).startsWith('.scannerwork')), 'the scanner directory is git-ignored');
  assert.ok(only(result, EMPTY_DIR).some((f) => f.path === 'be/src/modules/bussiness'), 'a leftover git does not ignore is still reported');
});

test(`violating: an empty directory beside a lookalike sibling is ${GHOST_TREE} (business / bussiness)`, () => {
  const dir = repoOf(APP, (d) => { put(d, 'be/src/modules/business/a.ts'); mkdir(d, 'be/src/modules/bussiness'); mkdir(d, 'be/src/modules/platform-extras'); });
  const result = checkRepo({ pins: specPins(), repoRoot: dir });
  const ghosts = only(result, GHOST_TREE);
  assert.equal(ghosts.length, 1, 'platform-extras is far from every sibling');
  assert.deepEqual([ghosts[0]?.path, ghosts[0]?.of, ghosts[0]?.distance], ['be/src/modules/bussiness', 'be/src/modules/business', 1]);
  assert.ok(only(result, EMPTY_DIR).some((f) => f.path === 'be/src/modules/bussiness'), 'the ghost is also an empty directory');
});

test(`valid: lookalike siblings that both hold files are not a ${GHOST_TREE}`, () => {
  const dir = repoOf(APP, (d) => { put(d, 'be/src/modules/order/a.ts'); put(d, 'be/src/modules/ordr/a.ts'); mkdir(d, 'be/src/modules/orderXYZ'); });
  assert.deepEqual(only(checkRepo({ pins: specPins(), repoRoot: dir }), GHOST_TREE), []);
});

test(`violating: an entry git neither tracks nor ignores is ${UNTRACKED_ROOT_ENTRY}`, () => {
  const dir = repoOf(APP);
  put(dir, 'nul');
  put(dir, 'scratch/notes.txt');
  put(dir, 'be/dist/main.js');
  put(dir, '.gitignore', 'ignored-by-git.txt\n');
  put(dir, 'ignored-by-git.txt');
  const result = checkRepo({ pins: specPins(), repoRoot: dir });
  assert.deepEqual(only(result, UNTRACKED_ROOT_ENTRY).map((f) => f.path).sort(), ['nul', 'scratch']);
  assert.equal(result.ok, false);
});

test(`valid: a clean app has no ${UNTRACKED_ROOT_ENTRY} and the tree checks skip an explicit file list`, () => {
  assert.deepEqual(only(checkRepo({ pins: specPins(), repoRoot: repoOf(APP) }), UNTRACKED_ROOT_ENTRY), []);
  const dir = repoOf(APP, (d) => mkdir(d, 'be/src/modules/business'));
  const result = checkRepo({ pins: specPins(), repoRoot: dir, files: ['hfs.json'], declaration: { ...APP } });
  assert.deepEqual(only(result, EMPTY_DIR), []);
});
