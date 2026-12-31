// The `oxlint` step of `app check`: which files each side hands over, how a finding is read, and what counts as no verdict (contexts/work/lane.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFakeSession } from './fake-session.mjs';
import { BACK_END_RULES, FRONT_END_RULES, NOT_IN_SPECS, OXLINT_CONFIG, createOxlintRun, oxlintBin, oxlintFiles, oxlintScopes, ruleOf, runOxlintForApp, type OxlintScope } from './oxlint-family.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';

const TRACKED = ['package.json', 'be/package.json', 'be/apps/api/src/main.ts', 'be/src/a.ts', 'be/jest.config.mjs', 'fe/apps/web/src/app/page.tsx', 'fe/apps/web/next.config.ts', 'fe/packages/ui/src/index.ts', 'fe/packages/sdk/src/__generated__/wire.ts', 'packages/kit/src/index.ts', 'packages/kit/tsconfig.json'];
const ROOT = path.resolve('app-root');
const diagnostic = (over: object = {}) => ({ message: 'Promises must be awaited', code: 'typescript(no-floating-promises)', filename: 'be/src/a.ts', labels: [{ span: { line: 3, column: 5 } }], ...over });
const printed = (diagnostics: object[], files = 2): string => JSON.stringify({ diagnostics, number_of_files: files });
const answer = (stdout: string, code = 0) => { const asked: HeavyNodeRequest[] = []; return { asked, execute: (request: HeavyNodeRequest) => { asked.push(request); return Promise.resolve({ status: code, signal: null, stdout, stderr: '' }); } }; };
const runOf = (stdout: string, code = 0) => { const { asked, execute } = answer(stdout, code); return { asked, run: createOxlintRun({ appRoot: ROOT, execute, bin: 'oxlint' }) }; };
const BE: OxlintScope = { side: 'be', targets: ['be'] };

test('each side is one run over the folders that hold its sources; a config, a manifest and generated code open none', () => {
  assert.deepEqual(oxlintScopes(TRACKED), [
    { side: 'be', targets: ['be'] },
    { side: 'fe', targets: ['fe/apps/web/src', 'fe/packages/ui/src'] },
    { side: 'packages', targets: ['packages/kit/src'] },
  ]);
  assert.deepEqual(oxlintScopes(['package.json']), []);
});

test('named files are handed over themselves, each in the run of its side', () => {
  assert.deepEqual(oxlintScopes(TRACKED, ['fe/apps/web/src/app/page.tsx', 'be/src/a.ts', 'package.json']), [{ side: 'be', targets: ['be/src/a.ts'] }, { side: 'fe', targets: ['fe/apps/web/src/app/page.tsx'] }]);
});

test('a run takes the one shipped configuration, no other, and drops the rules of the other side', async () => {
  const { asked, run } = runOf(printed([]));
  for (const scope of oxlintScopes(TRACKED)) await run(scope);
  const allowed = asked.map(({ args }) => args.flatMap((arg, at) => args[at - 1] === '--allow' ? [arg] : []));
  assert.deepEqual(allowed, [[...FRONT_END_RULES], [...BACK_END_RULES], []]);
  for (const { args, cwd } of asked) {
    assert.equal(cwd, ROOT);
    assert.equal(args[args.indexOf('--config') + 1], OXLINT_CONFIG);
    assert.ok(args.includes('--disable-nested-config') && args.includes('--type-aware'));
  }
});

test('every rule a table names stands in the configuration, as an error', () => {
  const config = JSON.parse(fs.readFileSync(OXLINT_CONFIG, 'utf8')) as { rules: Record<string, string | [string, ...unknown[]]>; options: Record<string, unknown> };
  for (const rule of [...FRONT_END_RULES, ...BACK_END_RULES, ...NOT_IN_SPECS]) assert.ok(rule in config.rules, rule);
  for (const [rule, value] of Object.entries(config.rules)) assert.equal(Array.isArray(value) ? value[0] : value, 'error', rule);
  assert.equal(config.options['respectEslintDisableDirectives'], false);
});

test('a finding names the file, the place and the rule as the configuration writes it', async () => {
  const { run } = runOf(printed([diagnostic(), diagnostic({ code: 'eslint-plugin-react-hooks(exhaustive-deps)', filename: path.join(ROOT, 'fe', 'x.tsx') })]), 1);
  assert.deepEqual((await run(BE)).findings, [
    { path: 'be/src/a.ts', line: 3, column: 5, rule: 'typescript/no-floating-promises', message: 'Promises must be awaited' },
    { path: 'fe/x.tsx', line: 3, column: 5, rule: 'react/exhaustive-deps', message: 'Promises must be awaited' },
  ]);
  assert.equal(ruleOf(undefined), 'oxlint/unreadable', 'a file that does not parse is a finding');
});

test('a spec is not held to the rules of plain style, and is held to the others', async () => {
  const spec = { filename: 'be/src/a.spec.ts' };
  const { run } = runOf(printed([diagnostic(spec), diagnostic({ ...spec, code: 'eslint(no-await-in-loop)' }), diagnostic({ ...spec, filename: 'be/src/a.e2e-spec.ts', code: 'eslint(no-void)' }), diagnostic({ code: 'eslint(no-void)' })]), 1);
  assert.deepEqual((await run(BE)).findings.map((found) => [found.path, found.rule]), [['be/src/a.spec.ts', 'typescript/no-floating-promises'], ['be/src/a.ts', 'eslint/no-void']]);
});

test('a run that broke, judged no file or printed no verdict is an error, never clean', async () => {
  for (const [stdout, code] of [['', 0], ['Failed to find tsgolint', 1], [printed([], 0), 0], [printed([]), 1], [printed([diagnostic()]), 2], ['{"diagnostics":[]}', 0]] as const) await assert.rejects(runOf(stdout, code).run(BE), /oxlint gave no verdict for be/u, `${String(code)} ${stdout}`);
  // A folder outside this repository: under it, the package's own install would be found.
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-no-oxlint-'));
  try {
    assert.throws(() => oxlintBin(bare), /oxlint and oxlint-tsgolint are not installed/u);
  } finally {
    fs.rmSync(bare, { recursive: true, force: true });
  }
});

test('the step judges every side on every run, reports what it judged and keeps nothing', async () => {
  const { asked, run } = runOf(printed([diagnostic()]), 1);
  const session = createFakeSession({ files: Object.fromEntries(TRACKED.map((file) => [file, ''])), root: ROOT });
  for (let time = 1; time <= 2; time += 1) {
    const judged = await runOxlintForApp(session, { repoRoot: ROOT, tracked: TRACKED, run });
    assert.equal(asked.length, 3 * time);
    assert.deepEqual([judged.checked, judged.report.checked, judged.report.reused], [6, 6, 0]);
    assert.deepEqual(judged.findings[0], { code: 'typescript/no-floating-promises', level: 'error', engine: 'oxlint', path: 'be/src/a.ts', line: 3, column: 5, message: 'be/src/a.ts:3: Promises must be awaited' });
  }
});

test('--files judges the named files, and says so when it judges none of them', async () => {
  const { asked, run } = runOf(printed([], 1));
  const said: string[] = [];
  const judge = (files: string[]) => oxlintFiles({ repoRoot: ROOT, files, run, explain: (reason) => { said.push(reason); } });
  assert.equal((await judge(['be/src/a.ts'])).checked, 1);
  assert.equal(asked[0]?.args.at(-1), 'be/src/a.ts');
  assert.equal((await judge(['package.json'])).checked, 0);
  assert.deepEqual([asked.length, said.length], [1, 1]);
});
