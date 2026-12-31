// What the records of the structure pass (`--gate hfs`) and of the secrets family are keyed on (contexts/work/lane.md): the lint run, the dependencies beside a file and
// the README beside a stack manifest; and what a warm secrets run reuses. The real pass over a small two-sided app in a temp git repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { trackedFiles, type MachineFn } from '../runtime/scripts/hfs/check.mjs';
import { FAKE_KEY, FILES, appRepo, hashes, write } from '../test/helpers/check-cache-structure-support.mjs';
import { runPassParallel } from '../test/helpers/structure-rest-node.mjs';

test('one architecture record serves a run whose lint judged a file and one without lint, and hides no violation from the second', async (t) => {
  const root = appRepo(t);
  const nativeLint = new Map([['be', new Set(['src/notes.ts'])]]);
  const violations = [{ ruleId: 'BE_JWT_ALG_PINNED', path: 'src/notes.ts', message: 'unpinned' }, { ruleId: 'BE_JWT_ALG_PINNED', path: 'src/other.ts', message: 'unpinned' }, { ruleId: 'BE_ERROR_HOME', path: 'src/notes.ts', message: 'twice' }];
  const calls: string[] = [];
  const machine: MachineFn = ({ repositoryRoot }) => { const side = path.basename(repositoryRoot); calls.push(side); return { ok: side !== 'be', files: 1, kinds: [], violations: side === 'be' ? violations : [], errors: [] }; };
  const machineOf = async (lint?: typeof nativeLint): Promise<string[]> => (await runPassParallel(root, { machine, ...(lint === undefined ? {} : { nativeLint: lint }) })).pass.result.findings
    .filter((finding) => finding.code.startsWith('BE_JWT') || finding.code === 'BE_ERROR_HOME').map((finding) => `${finding.code} ${String(finding.path)}`).sort();
  const whole = ['BE_ERROR_HOME be/src/notes.ts', 'BE_JWT_ALG_PINNED be/src/notes.ts', 'BE_JWT_ALG_PINNED be/src/other.ts'];
  assert.deepEqual(await machineOf(nativeLint), whole.filter((line) => line !== 'BE_JWT_ALG_PINNED be/src/notes.ts'), 'only the delegated rule on the covered file is left to lint');
  assert.deepEqual(await machineOf(), whole, 'the run without lint judges it, from the same record');
  assert.deepEqual(await machineOf(nativeLint), whole.filter((line) => line !== 'BE_JWT_ALG_PINNED be/src/notes.ts'));
  assert.deepEqual(calls, ['be', 'fe'], 'the machine ran once a side');
});

test('S2 package evidence follows the edited file and the current dependency alias on cache hits', async (t) => {
  const root = appRepo(t, { ...FILES, 'package.json': '{}', 'be/src/notes.ts': "import 'sender'" });
  const inspect = async () => (await runPassParallel(root)).pass.result.findings.filter(item => item.code.startsWith('HFS_PACKAGE_')).map(item => item.code);
  assert.deepEqual(await inspect(), []);
  write(root, 'package.json', '{"dependencies":{"sender":"npm:nodemailer@7"}}');
  assert.deepEqual(await inspect(), ['HFS_PACKAGE_BYPASS']);
  assert.deepEqual(await inspect(), ['HFS_PACKAGE_BYPASS']);
  write(root, 'be/src/notes.ts', 'export const note = 1;');
  assert.deepEqual(await inspect(), []);
});

test('S3 secrets: a warm run reuses every file, a new secret in an edited file is found, a removed one disappears', async (t) => {
  const root = appRepo(t);
  const cold = await runPassParallel(root, { hfs: false, secrets: true });
  const total = trackedFiles(root).filter((file) => !file.startsWith('.starcistacks/cache/')).length;
  assert.equal(cold.pass.secretsReport?.mode, 'full');
  assert.equal(cold.pass.secretsReport?.checked, total);
  const warm = await runPassParallel(root, { hfs: false, secrets: true });
  assert.equal(warm.pass.secretsReport?.mode, 'diff');
  assert.equal(warm.pass.secretsReport?.checked, 0);
  assert.equal(warm.pass.secretsReport?.reused, total);
  assert.deepEqual(warm.calls, [], 'the secrets family runs no machine');
  write(root, 'be/src/notes.ts', `export const notes = '${FAKE_KEY}';\n`);
  const leaked = await runPassParallel(root, { hfs: false, secrets: true });
  assert.equal(leaked.pass.secretsReport?.checked, 1);
  assert.equal(leaked.pass.secretsReport?.reused, total - 1);
  assert.equal(leaked.pass.secretsReport?.newFindings, 1);
  const plaintext = (run: Awaited<ReturnType<typeof runPassParallel>>): (string | undefined)[] => run.pass.result.findings.filter((finding) => finding.code === 'HFS_PLAINTEXT_SECRET').map((finding) => finding.path);
  assert.deepEqual(plaintext(leaked), ['be/src/notes.ts']);
  const again = await runPassParallel(root, { hfs: false, secrets: true });
  assert.equal(again.pass.secretsReport?.checked, 0, 'the finding is itself reused');
  assert.equal(again.pass.secretsReport?.newFindings, 1, 'the family keeps no verdict to compare with');
  assert.deepEqual(plaintext(again), ['be/src/notes.ts']);
  write(root, 'be/src/notes.ts', 'export const notes = 1;\n');
  const fixed = await runPassParallel(root, { hfs: false, secrets: true });
  assert.equal(fixed.pass.secretsReport?.checked, 1);
  assert.equal(fixed.pass.secretsReport?.newFindings, 0);
  assert.deepEqual(plaintext(fixed), []);
});

test('S3 a README\'s secret findings are keyed on the stack manifest beside it', async (t) => {
  const root = appRepo(t, { ...FILES, 'docs/README.md': '# docs\n' });
  const cold = await runPassParallel(root, { hfs: false, secrets: true });
  write(root, 'docs/.starcistacks/application-stacks.yaml', 'x: 1\n');
  const next = await runPassParallel(root, { hfs: false, secrets: true });
  assert.equal(cold.pass.secretsReport?.mode, 'full');
  assert.equal(next.pass.secretsReport?.mode, 'diff');
  assert.equal(next.pass.secretsReport?.checked, 1, 'only the README beside the new manifest is judged again');
  assert.notEqual(hashes(cold.hfs).get('docs/README.md\0file-rules'), hashes(next.hfs).get('docs/README.md\0file-rules'));
});
