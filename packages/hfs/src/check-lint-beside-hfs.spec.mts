// Lint runs beside the analyses, and the rules of hfs come after both. A finding the machine and lint both make is reported once, by lint, and only for a file lint judged:
// whatever lint could not judge keeps the machine's finding. Shown over whole runs of the check, with the machine itself, whichever of the two ends first.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runLinter, type LinterRunner } from '../lint/run.mjs';
import { askedFiles, checkApp, lintApp } from './fixtures/lint-app.mts';
import { nativeCommand } from './fixtures/orchestrate.mts';

const verifier = (name: string): string => `import { jwtVerify } from 'jose';\nexport const ${name} = (token: string, key: unknown) => jwtVerify(token, key, { algorithms: ['HS256'] });\n`;

const [FIRST, SECOND, ACTION] = ['src/modules/integrations/first/first.jwks.ts', 'src/modules/integrations/second/second.jwks.ts', 'apps/web/src/modules/orders/send-order.ts'];
const APP: Record<string, string> = {
  [`be/${FIRST}`]: verifier('first'), [`be/${SECOND}`]: verifier('second'), [`fe/${ACTION}`]: "'use server';\nexport const sendOrder = async (): Promise<null> => null;\n",
};

const RULES: Record<string, string> = { [`be/${FIRST}`]: 'starci-be/jwt-alg-pinned', [`be/${SECOND}`]: 'starci-be/jwt-alg-pinned', [`fe/${ACTION}`]: 'starci-fe/no-server-action' };
/** ESLint over the fixture: each file with a fault gets the message of its rule, a file named in `unread` the one of a parser that gave up, and names no rule. */
const eslint = (root: string, unread: readonly string[] = []): LinterRunner => async (spec) => ({
  results: askedFiles(spec).map((filePath) => {
    const name = path.relative(root, filePath).split(path.sep).join('/');
    const at = { severity: 2, line: 1, column: 1 };
    return { filePath, messages: unread.includes(name) ? [{ ...at, ruleId: null, fatal: true, message: 'Parsing error: unexpected token' }] : RULES[name] === undefined ? [] : [{ ...at, ruleId: RULES[name], message: RULES[name] }] };
  }),
});
/** The same, with the ESLint child of `be` ending out of heap on every file. */
const outOfHeap = (root: string): LinterRunner => async (spec) => (path.basename(spec.cwd) === 'be'
  ? runLinter(spec, async () => ({ status: 134, signal: null, stdout: '', stderr: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n' })) : eslint(root)(spec));

type Ends = 'lint first' | 'analyses first';
const gate = (): { open: () => void; opened: Promise<void> } => { let open = (): void => undefined; const opened = new Promise<void>((resolve) => { open = resolve; }); return { open, opened }; };

/** One check without a record; the machine's findings as `code path`, what lint reported as `rule path`. `ends` holds the later of the two until the other has ended. */
async function check(root: string, gates: readonly string[], lint?: LinterRunner, ends?: Ends): Promise<{ machine: string[]; lint: string[] }> {
  fs.rmSync(path.join(root, '.starcistacks'), { recursive: true, force: true });
  const [linted, analysed] = [gate(), gate()];
  let [linting, analysing] = [0, 0];
  const report = await checkApp(root, gates, async (spec) => {
    linting += 1;
    if (ends === 'analyses first') await analysed.opened;
    try { return await (lint as LinterRunner)(spec); } finally { linting -= 1; if (linting === 0) linted.open(); }
  }, async (step) => {
    if (!step.args.some((arg) => arg.endsWith('side-analysis-worker.mjs'))) return nativeCommand(step);
    analysing += 1;
    if (ends === 'lint first') await linted.opened;
    try { return await nativeCommand(step); } finally { analysing -= 1; if (analysing === 0) analysed.open(); }
  });
  const byLint = (finding: { engine?: string }): boolean => finding.engine === 'eslint';
  return {
    machine: report.findings.filter((finding) => !byLint(finding)).map((finding) => `${String(finding.code)} ${String(finding.path)}`),
    lint: report.findings.filter(byLint).map((finding) => `${String(finding.rule)} ${String(finding.path)}`).sort(),
  };
}

const JWT = [`BE_JWT_ALG_PINNED be/${FIRST}`, `BE_JWT_ALG_PINNED be/${SECOND}`];
const SERVER_ACTION = `FE_SERVER_ACTION_FORBIDDEN fe/${ACTION}`;
const reported = (...files: string[]): string[] => files.map((file) => `${String(RULES[file])} ${file}`).sort();

test('lint beside the analyses drops the findings lint reports itself and no other, whichever ends first', async (t) => {
  const root = lintApp(t, APP);
  const { machine: alone } = await check(root, ['hfs']);
  for (const finding of [...JWT, SERVER_ACTION]) assert.ok(alone.includes(finding), `the machine makes ${finding}: ${alone.join('\n')}`);
  const without = (...dropped: string[]): string[] => alone.filter((finding) => !dropped.includes(finding));
  assert.ok(without(...JWT, SERVER_ACTION).length > 0, 'the machine has findings lint knows nothing of');
  for (const ends of ['lint first', 'analyses first'] as const) {
    const judged = await check(root, ['lint', 'hfs'], eslint(root), ends);
    assert.deepEqual(judged.machine, without(...JWT, SERVER_ACTION), `${ends}: lint judged every file; what is left keeps its order`);
    assert.deepEqual(judged.lint, reported(`be/${FIRST}`, `be/${SECOND}`, `fe/${ACTION}`), `${ends}: each dropped finding is one of lint`);

    const unread = await check(root, ['lint', 'hfs'], eslint(root, [`be/${SECOND}`]), ends);
    assert.deepEqual(unread.machine, without(JWT[0] as string, SERVER_ACTION), `${ends}: a file ESLint could not parse keeps the finding of the machine`);

    const died = await check(root, ['lint', 'hfs'], outOfHeap(root), ends);
    assert.deepEqual(died.machine, alone, `${ends}: a lint that ran out of heap judged nothing, so nothing is dropped`);
  }
});
