// Generated code sits in folders git does not track, so a fresh worktree has none. Whatever reads it comes after the step that writes it, judges nothing when that step failed, and what
// lint recorded holds only for the generated files it read: a run over a tree without them once kept its errors for the runs after.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type LinterRunner } from '../lint/run.mjs';
import type { CommandStep, StepResult } from '../runtime/scripts/api/node/plan.mjs';
import { write } from '../test/helpers/structure-fixture.mjs';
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

