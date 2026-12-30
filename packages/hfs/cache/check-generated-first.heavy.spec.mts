// Generated code sits in folders git does not track, so a fresh worktree has none. Whatever reads it comes after the step that writes it, judges nothing when that step failed, and what
// lint recorded holds only for the generated files it read: a run over a tree without them once kept its errors for the runs after.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { silentProgress } from './progress.mjs';
import { createDiskSession } from './session.mjs';
import { cachedLinters, type LinterRunner } from '../lint/run.mjs';
import type { CommandStep, StepResult } from '../runtime/scripts/api/node/plan.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { PORTABLE, write } from '../test/helpers/check-cache-structure-support.mjs';
import { askedFiles, checkApp, lintApp } from '../test/fixtures/lint-app.mts';
import { nativeCommand, outcomeStep } from '../test/fixtures/orchestrate.mts';

const [READER, OTHER, TYPES] = ['fe/apps/web/src/modules/orders/orders.ts', 'fe/apps/web/src/modules/orders/labels.ts', 'fe/apps/web/src/modules/api/__generated__/types.ts'];
const FILES: Record<string, string> = {
  [READER]: "import type { Order } from '../api/__generated__/types';\nexport const idOf = (order: Order): string => order.id;\n",
  [OTHER]: "export const label = 'orders';\n",
};
const WITH_CODEGEN: Record<string, string> = { ...FILES, 'package.json': JSON.stringify({ name: 'demo', private: true, scripts: { codegen: 'node codegen.mjs' } }) };
const ORDER = 'export interface Order { readonly id: string }\n';

/** ESLint with one typed rule: a file whose import has no types is unsafe. `judged` takes the files it was given. */
const typedLint = (root: string, judged: string[]): LinterRunner => async (spec) => ({
  results: askedFiles(spec).map((filePath) => {
    judged.push(path.relative(root, filePath).split(path.sep).join('/'));
    const missing = [...fs.readFileSync(filePath, 'utf8').matchAll(/from '(\.[^']+)'/gu)].some((found) => !fs.existsSync(path.join(path.dirname(filePath), `${String(found[1])}.ts`)));
    return { filePath, messages: missing ? [{ severity: 2, line: 1, column: 1, ruleId: '@typescript-eslint/no-unsafe-return', message: 'unsafe' }] : [] };
  }),
});
/** The commands of a run whose `npm run codegen` writes the types, or fails. */
const codegen = (root: string, ran: string[], fails = false) => async (step: CommandStep): Promise<StepResult> => {
  if (step.command !== 'npm run') return nativeCommand(step);
  ran.push(step.args[0] ?? '');
  if (!fails) write(root, TYPES, ORDER);
  return outcomeStep(step.id, { status: fails ? 1 : 0, signal: null, stdout: '', stderr: fails ? 'the schema cannot be read\n' : '' });
};
const codes = (report: Awaited<ReturnType<typeof checkApp>>): string[] => {
  assert.deepEqual(report.lintErrors, []);
  return report.findings.map((finding) => finding.rule ?? finding.code ?? '');
};

test('lint alone in a fresh worktree reads the generated code: it is written first', async (t) => {
  const root = lintApp(t, WITH_CODEGEN);
  const [judged, ran]: [string[], string[]] = [[], []];
  const report = await checkApp(root, ['lint'], typedLint(root, judged), codegen(root, ran));
  assert.deepEqual([ran, codes(report), report.exit], [['codegen'], [], 0]);
  assert.ok(judged.includes(READER));
});

test('a failed generation is the finding; what reads the code is named as not judged, and the rules that do not are judged', async (t) => {
  const root = lintApp(t, { ...WITH_CODEGEN, 'be/.env.production': 'DATABASE_PASSWORD=hunter2hunter2\n' });
  const [judged, ran, asked]: [string[], string[], string[]] = [[], [], []];
  const command = codegen(root, ran, true);
  const report = await checkApp(root, ['lint', 'hfs', 'types'], typedLint(root, judged), async (step) => { asked.push(step.id); return command(step); });
  assert.equal(report.exit, 1);
  assert.equal(codes(report).filter((code) => code === 'TYPES_CODEGEN_FAILED').length, 1);
  assert.equal(judged.length, 0, 'lint did not run');
  assert.deepEqual(asked, ['app check types codegen', 'app check hfs rules'], 'no analysis and no tsc ran');
  assert.ok(!codes(report).some((code) => code === 'FE_WIRE_GENERATED' || code === 'TS_DIAGNOSTIC' || code.includes('unsafe')), codes(report).join(' '));
  assert.ok(codes(report).includes('HFS_PLAINTEXT_SECRET') || report.findings.some((finding) => finding.path === 'be/.env.production'), 'the other rules still speak');
  const said = report.predictions.find((line) => line.includes('not judged')) ?? '';
  for (const part of ['lint', 'machine (be)', 'machine (fe)', 'unused-symbol (fe)', 'types be', 'generated code']) assert.ok(said.includes(part), `${part} is named: ${said}`);
  const mended = await checkApp(root, ['lint'], typedLint(root, judged), codegen(root, ran));
  assert.deepEqual([codes(mended), mended.exit, judged.includes(READER)], [[], 0, true], 'the next run judges it');
});

/** The cached lint of one check, its records on disk as an installed build keeps them (a build that runs from its own checkout writes none): what it found and the files ESLint was given. */
async function cachedLint(root: string): Promise<[string[], string[]]> {
  const judged: string[] = [];
  const session = createDiskSession({ root, tracked: trackedFiles(root), env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const { eslint } = await cachedLinters({ repoRoot: root, app: readRepoDeclaration(loadSlotManifest(), root), run: typedLint(root, judged), session });
  assert.deepEqual([eslint.errors, session.flush().warnings], [[], []]);
  return [eslint.findings.map((finding) => finding.rule), judged.filter((file) => !file.startsWith('packages/')).sort()];
}

test('a lint record holds for the generated files it read: one that appears, changes or goes has its readers linted again, and no other file', async (t) => {
  const root = lintApp(t, FILES);
  const run = (): ReturnType<typeof cachedLint> => cachedLint(root);
  const unsafe = '@typescript-eslint/no-unsafe-return';
  const [absent, all] = await run();
  assert.deepEqual(absent, [unsafe]);
  assert.ok(all.includes(READER) && all.includes(OTHER));
  assert.deepEqual(await run(), [[unsafe], []], 'the same tree is reused');
  write(root, TYPES, ORDER);
  assert.deepEqual(await run(), [[], [READER]], 'the types appeared');
  assert.deepEqual(await run(), [[], []]);
  write(root, TYPES, ORDER.replace('string', 'number'));
  assert.deepEqual(await run(), [[], [READER]], 'the types changed');
  fs.rmSync(path.join(root, TYPES));
  assert.deepEqual(await run(), [[unsafe], [READER]], 'the types are gone');
});

test('a lint record holds for the workspace packages it read, and for those they depend on', async (t) => {
  const pkg = (name: string, needs: Record<string, string> = {}): string => JSON.stringify({ name, private: true, types: './src/index.ts', dependencies: needs });
  const root = lintApp(t, {
    'package.json': JSON.stringify({ name: 'demo', private: true, workspaces: ['packages/*'] }),
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { 'packages/kit': {}, 'packages/base': {}, 'node_modules/@demo/kit': { resolved: 'packages/kit', link: true }, 'node_modules/@demo/base': { resolved: 'packages/base', link: true } } }),
    'packages/kit/package.json': pkg('@demo/kit', { '@demo/base': '*' }), 'packages/kit/src/index.ts': "export type { Id } from '@demo/base';\n",
    'packages/base/package.json': pkg('@demo/base'), 'packages/base/src/index.ts': 'export type Id = string;\n', 'packages/base/src/index.spec.ts': 'void 0;\n',
    [OTHER]: FILES[OTHER] as string, [READER]: "import type { Id } from '@demo/kit';\nexport const same = (id: Id): Id => id;\n",
  });
  fs.mkdirSync(path.join(root, 'node_modules/@demo'), { recursive: true });
  for (const name of ['kit', 'base']) fs.symlinkSync(path.join(root, 'packages', name), path.join(root, 'node_modules/@demo', name), 'junction');
  const run = async (): Promise<string[]> => (await cachedLint(root))[1];
  await run();
  assert.deepEqual(await run(), []);
  write(root, 'packages/base/src/index.ts', 'export type Id = number;\n');
  assert.deepEqual(await run(), [READER], 'a package the imported one takes its types from');
  write(root, 'packages/base/src/index.spec.ts', 'void 1;\n');
  assert.deepEqual(await run(), [], 'nobody imports a spec');
});
