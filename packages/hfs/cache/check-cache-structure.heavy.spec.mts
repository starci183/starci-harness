// The result cache of the structure pass (`--gate hfs`) and of the secrets family: contexts/work/lane.md. Every test runs the real pass
// (the content rules, the managed files, the unused-symbol analysis) over a small two-sided app in a temp git repository, with the architecture machine and the contract emit
// as doubles that count their runs. What one edit re-judges and what a warm run keeps; check-cache-structure-inputs holds what the records are keyed on. The app has a git-ignored generated input the fe program includes, the case that never reused its whole-program steps.
import test, { after, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.mjs';
import { HFS_FOLDER } from './hfs-family.mjs';
import { PORTABLE, appRepo, changed, write } from '../test/helpers/check-cache-structure-support.mjs';
import { runPassParallel } from '../test/helpers/structure-rest-node.mjs';

const WHOLE_PROGRAM = (side: string): string[] => [`${side} machine`, `${side} unused-symbol`];
const FILE_RULES = (files: readonly string[]): string[] => files.map((file) => `${file} file-rules`);
const sorted = (list: readonly string[]): string[] => [...list].sort();
/** The records a run rewrote other than the always-run rules' own findings (step `hfs`). */
const steps = (keys: readonly string[]): string[] => keys.filter((key) => !key.endsWith(' hfs'));

const cleanups: (() => void)[] = [];
after(() => { for (const clean of cleanups) clean(); });
let firstPass: Promise<{ root: string; hfs: Awaited<ReturnType<typeof runPassParallel>>['hfs'] }> | undefined;
/** The `FILES` app after its cold pass of both families, made once for the file when a test first asks. No test writes to it. */
const judged = (): NonNullable<typeof firstPass> => firstPass ??= (async () => {
  const root = appRepo({ after: (clean: () => void) => { cleanups.push(clean); } } as unknown as TestContext);
  return { root, hfs: (await runPassParallel(root, { secrets: true })).hfs };
})();

/** A test's own copy of that app, its cache included (a record holds content, never the folder it was made in), and what the cold pass recorded. */
async function warmRepo(t: TestContext): Promise<{ root: string; cold: Awaited<ReturnType<typeof runPassParallel>>['hfs'] }> {
  const from = await judged();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-structure-warm-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(from.root, root, { recursive: true });
  return { root, cold: structuredClone(from.hfs) };
}

test('S2 a tracked file edited during the run gets no per-file record, the files nobody touched keep theirs', async (t) => {
  const root = appRepo(t);
  const during = (side: string): void => { if (side === 'be') write(root, 'be/src/notes.ts', 'export const notes = "edited during the run";\n'); };
  const { hfs } = await runPassParallel(root, { during });
  const keys = new Set(hfs.map((record) => `${record.path} ${record.step}`));
  assert.ok(!keys.has('be/src/notes.ts file-rules'), 'the edited file has no per-file record');
  assert.ok(keys.has('be/src/other.ts file-rules') && keys.has('fe/src/page.ts file-rules'), 'the files nobody touched keep theirs');
  const next = await runPassParallel(root);
  assert.ok(next.hfs.some((record) => record.path === 'be/src/notes.ts' && record.step === 'file-rules'), 'the next run judges the edited file and records it');
});

test("S2 a one-file edit re-runs that file's per-file rules and the side's whole-program steps, nothing else of the files", async (t) => {
  const { root, cold } = await warmRepo(t);
  write(root, 'fe/src/list.ts', 'export const list = 3;\n');
  const next = await runPassParallel(root);
  assert.deepEqual(next.calls, ['fe']);
  assert.deepEqual(steps(changed(cold, next.hfs)).filter((key) => !key.includes(' rule:')), sorted([...FILE_RULES(['fe/src/list.ts']), 'fe/src/list.ts unit:package-imports', ...WHOLE_PROGRAM('fe')]));
});

test('S2 a deleted file drops its records and an added file gets its own; the files nobody touched keep theirs', async (t) => {
  const { root, cold } = await warmRepo(t);
  git(root, ['rm', '-q', 'be/src/other.ts']);
  write(root, 'be/src/third.ts', 'export const third = 3;\n');
  git(root, ['add', 'be/src/third.ts']);
  const next = await runPassParallel(root);
  assert.deepEqual(next.calls, ['be']);
  const rewritten = steps(changed(cold, next.hfs));
  assert.ok(rewritten.includes('be/src/other.ts file-rules'), 'the deleted file\'s record is gone');
  assert.ok(rewritten.includes('be/src/third.ts file-rules'), 'the added file is judged');
  assert.ok(!rewritten.includes('fe/src/page.ts file-rules') && !rewritten.some((key) => key.startsWith('fe ') && !key.startsWith('fe rule:')), 'the other side and its files are untouched');
  const keys = new Set(next.hfs.map((record) => `${record.path} ${record.step}`));
  assert.ok(!keys.has('be/src/other.ts file-rules') && keys.has('be/src/third.ts file-rules'));
});

test('S3 a secrets-only run keeps the structure family\'s whole-program records, and an hfs run reuses what it recorded', async (t) => {
  const { root } = await warmRepo(t);
  const alone = await runPassParallel(root, { hfs: false, secrets: true });
  assert.deepEqual(alone.calls, []);
  assert.ok(alone.hfs.some((record) => record.path === 'fe' && record.step === 'machine'), 'the fe machine record survived');
  const next = await runPassParallel(root);
  assert.deepEqual(next.calls, [], 'the structure family still reuses both sides');
  assert.equal(next.pass.report?.checked, 0);
});

test('a family that runs in full (a changed fingerprint) judges everything and reuses nothing', async (t) => {
  const { root } = await warmRepo(t);
  const other = { ...PORTABLE, parts: [{ name: 'cache-format', sha256: 'f2' }] };
  const full = await runPassParallel(root, { secrets: true, fingerprint: other });
  assert.equal(full.pass.report?.mode, 'full');
  assert.equal(full.pass.secretsReport?.mode, 'full');
  assert.equal(full.pass.report?.reused, 0);
  assert.equal(full.pass.secretsReport?.reused, 0);
  assert.deepEqual(sorted(full.calls), ['be', 'fe']);
});

test('the cache folder it writes is byte-stable: a second identical run rewrites nothing', async (t) => {
  const { root } = await warmRepo(t);
  await runPassParallel(root);
  const folder = path.join(root, '.starcistacks/cache', ...HFS_FOLDER.split('/'));
  const snapshot = (): string => JSON.stringify(fs.readdirSync(folder, { recursive: true }).map(String).sort().map((entry) => [entry, fs.statSync(path.join(folder, entry)).isFile() ? fs.readFileSync(path.join(folder, entry), 'utf8') : null]));
  const before = snapshot();
  await runPassParallel(root);
  assert.equal(snapshot(), before);
});

test('the committed cache folder is judged live and never keyed: a tracked cache does not make a warm run re-judge anything', async (t) => {
  const { root } = await warmRepo(t);
  git(root, ['add', '-A', '-f', '.starcistacks']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'cache']);
  await runPassParallel(root, { secrets: true });
  const warm = await runPassParallel(root, { secrets: true });
  assert.equal(warm.pass.report?.checked, 0);
  assert.equal(warm.pass.secretsReport?.checked, 0);
  assert.ok(!warm.hfs.some((record) => record.path.startsWith('.starcistacks/cache/') && record.step === 'file-rules'), 'no record of the cache folder\'s own files');
});
