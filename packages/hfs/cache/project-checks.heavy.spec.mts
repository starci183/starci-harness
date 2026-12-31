// proves: HFS_PROJECT_CHECK_FAILED
// proves: HFS_PROJECT_CHECK_FAILED
// `project-check-failed` and contexts/work/lane.md (cache/project-checks.mts, runtime/scripts/lib/project-ext.mts): the project checks the project's
// ext/manifest.json `checks` declares run as the `checks` step of `starci app check`, green on exit 0 and HFS_PROJECT_CHECK_FAILED with the exit and
// the output otherwise; the declaration's shape.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { declaredChecks, PROJECT_CHECK_FAILED, runProjectChecks } from './project-checks.mjs';
import type { CommandRun } from './steps.mjs';
import { CHECK_GRAPH } from './schedule.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';
import { PROJECT_EXT_INVALID, loadProjectExt } from '../runtime/scripts/lib/project-ext.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

const DECLARATION = { hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } };

/** An app root holding `files` (app-relative path -> text). */
function appWith(t: TestContext, files: Record<string, string>): string {
  const root = mkdtemp(t, 'starci-project-checks-');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** The parity port as a plain child: what the governed one runs, and every argv it was asked for. */
function recordingRun(): { run: CommandRun; asked: { label: string; argv: readonly string[]; cwd: string; kind: string }[] } {
  const asked: { label: string; argv: readonly string[]; cwd: string; kind: string }[] = [];
  const run: CommandRun = async ({ kind, label, cwd, argv, env }) => {
    asked.push({ kind, label, cwd, argv });
    const [command = '', ...args] = argv;
    const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
  return { run, asked };
}

/** The extension manifest that declares `checks`. */
const manifestOf = (checks: unknown): string => JSON.stringify({ schema: 'starci/project-ext', api: 1, checks });
/** The problems of an extension that declares `checks`, in an app holding the file ext/checks/x.mts. */
const checksOf = (t: TestContext, checks: unknown): string[] => {
  const root = appWith(t, { 'hfs.json': JSON.stringify(DECLARATION), 'ext/manifest.json': manifestOf(checks), 'ext/checks/x.mts': 'export {};\n', 'ext/checks/y.mts': 'export {};\n' });
  const ext = loadProjectExt(root);
  assert.ok(ext.problems.every((problem) => problem.code === PROJECT_EXT_INVALID));
  return ext.problems.map((problem) => problem.message);
};

test('the checks step runs every declared check from the app root: exit 0 is one green line, any other exit is HFS_PROJECT_CHECK_FAILED with its exit, its why and its last lines', async (t) => {
  const root = appWith(t, {
    'hfs.json': JSON.stringify(DECLARATION),
    'ext/manifest.json': manifestOf([
      { id: 'tool-names', run: 'ext/checks/tool-names.mts', why: 'no retired tool id is written anywhere' },
      { id: 'seed-ids', run: 'ext/rules/project/seed-ids.mts', why: 'every seed id is unique' },
      { id: 'gone', run: 'ext/checks/gone.mts', why: 'a file that was deleted' },
    ]),
    'ext/checks/tool-names.mts': "import fs from 'node:fs';\nprocess.stdout.write(fs.existsSync('hfs.json') ? 'tool-names: clean\\n' : 'not at the app root\\n');\nprocess.exit(fs.existsSync('hfs.json') ? 0 : 1);\n",
    'ext/rules/project/seed-ids.mts': "for (let i = 0; i < 30; i += 1) console.log(`line ${i}`);\nconsole.error('seeds/a.yaml:3 duplicate id lead-1');\nprocess.exit(3);\n",
  });
  const { run, asked } = recordingRun();
  const result = await runProjectChecks({ repoRoot: root, run, env: process.env });
  assert.deepEqual(asked.map((call) => [call.kind, call.label, call.argv.slice(1), path.resolve(call.cwd)]), [
    ['build', 'app check project check tool-names', ['ext/checks/tool-names.mts'], path.resolve(root)],
    ['build', 'app check project check seed-ids', ['ext/rules/project/seed-ids.mts'], path.resolve(root)],
  ], 'each declared file through the governed port, with this Node, from the app root; a missing file is never run');
  assert.equal(asked[0]?.argv[0], process.execPath);
  assert.deepEqual(result.lines, [
    '  project check tool-names (ext/checks/tool-names.mts): green (exit 0): tool-names: clean',
    '  project check seed-ids (ext/rules/project/seed-ids.mts): red (exit 3)',
    '  project check gone (ext/checks/gone.mts): red, the file is missing',
  ]);
  assert.deepEqual(result.findings.map((finding) => [finding.code, finding.level, finding.path]), [
    [PROJECT_CHECK_FAILED, 'error', 'ext/rules/project/seed-ids.mts'],
    [PROJECT_CHECK_FAILED, 'error', 'ext/checks/gone.mts'],
  ]);
  const red = String(result.findings[0]?.message);
  assert.match(red, /^project check seed-ids \(ext\/rules\/project\/seed-ids\.mts\) failed \(exit 3\); it guards: every seed id is unique\n/u);
  assert.match(red, /seeds\/a\.yaml:3 duplicate id lead-1$/u, 'the last line it printed');
  assert.equal(red.split('\n').length, 1 + 20, 'the last 20 lines, no more');
  assert.match(String(result.findings[1]?.message), /runs ext\/checks\/gone\.mts, which the app does not hold: restore the file or remove the check from ext\/manifest\.json checks/u);
});

test('an app that declares no check runs none and says so in one line; the checks step is never cached', async (t) => {
  const root = appWith(t, { 'hfs.json': JSON.stringify(DECLARATION) });
  const { run, asked } = recordingRun();
  assert.deepEqual(await runProjectChecks({ repoRoot: root, run, env: process.env }), { findings: [], lines: ['  project checks: none declared (ext/manifest.json checks)'] });
  assert.deepEqual(asked, []);
  assert.deepEqual(declaredChecks(appWith(t, { 'hfs.json': JSON.stringify(DECLARATION), 'ext/manifest.json': '{' })), [], 'an unreadable manifest is the extension check\'s (`ext-invalid`), not this step\'s');
  const step = CHECK_GRAPH.find((spec) => spec.id === 'checks');
  assert.ok(step?.after.includes('prepare') && step.after.includes('lint'), 'project checks use generated inputs and the lint report');
  assert.match(step?.cache ?? '', /^none \(never cached/u);
  assert.ok(CHECK_GRAPH.find((spec) => spec.id === 'sonar-scan')?.after.includes('checks'), 'the Sonar scan waits for the project checks like every other finding');
});

test('the manifest checks is a non-empty list of {id, run, why}: a unique kebab-case id, a unique ext/checks/*.mts file that is there, a reason; anything else is HFS_EXT_INVALID, and hfs.json holds no checks', (t) => {
  assert.deepEqual(checksOf(t, [{ id: 'tool-names', run: 'ext/checks/x.mts', why: 'no retired tool id is written' }]), []);
  for (const bad of [
    [], 'ext/checks/x.mts', [{ id: 'x', run: 'scripts/x-check.mts', why: 'w' }], [{ id: 'x', run: 'scripts/checks/x.mts', why: 'w' }], [{ id: 'x', run: 'ext/checks/x.mjs', why: 'w' }],
    [{ id: 'x', run: 'ext/checks/sub/x.mts', why: 'w' }], [{ id: 'X_y', run: 'ext/checks/x.mts', why: 'w' }], [{ id: 'x', run: 'ext/checks/x.mts', why: ' ' }],
    [{ id: 'x', run: 'ext/checks/x.mts' }], [{ id: 'x', run: 'ext/checks/x.mts', why: 'w', args: ['--self-test'] }],
  ]) assert.match(checksOf(t, bad).join('|'), /checks is a list of \{ id, run, why \}/u, JSON.stringify(bad));
  assert.match(checksOf(t, [{ id: 'x', run: 'ext/checks/x.mts', why: 'w' }, { id: 'x', run: 'ext/checks/y.mts', why: 'w' }]).join('|'), /check x: the id is declared twice/u);
  assert.match(checksOf(t, [{ id: 'x', run: 'ext/checks/x.mts', why: 'w' }, { id: 'y', run: 'ext/checks/x.mts', why: 'w' }]).join('|'), /check y: ext\/checks\/x\.mts is the file of another check too/u);
  assert.match(checksOf(t, [{ id: 'gone', run: 'ext/checks/gone.mts', why: 'w' }]).join('|'), /check gone: ext\/checks\/gone\.mts is declared and is not there/u, 'a declared check that cannot be found is red');
  const inDeclaration = declarationShapeProblems({ ...DECLARATION, checks: [{ id: 'x', run: 'ext/checks/x.mts', why: 'w' }] }, ['be', 'fe']);
  assert.ok(inDeclaration.some((problem) => /unknown key checks: a project adds its own laws and checks in its ext\/ folder/u.test(problem)), JSON.stringify(inDeclaration));
});

test('`project-check-failed` refuses duplicate ids across program roots and never launches a rule or an invalid check', async (t) => {
  const program = { id: 'shape', run: 'ext/rules/project/shape.mts', why: 'shape' };
  for (const checks of [[program, { ...program, run: 'ext/checks/shape.mts' }], [{ ...program, run: 'ext/rules/hfs/shape.mts' }], [{ ...program, id: 'other' }]]) {
    const repoRoot = appWith(t, { 'ext/manifest.json': manifestOf(checks), [program.run]: '', 'ext/checks/shape.mts': '' });
    assert.ok(loadProjectExt(repoRoot).problems.length > 0);
    const { run, asked } = recordingRun();
    await runProjectChecks({ repoRoot, run, env: {} });
    assert.deepEqual(asked, []);
  }
});

test('`project-check-failed` runs every check on every run and hands it the files of packages/ the lint of this run judged', async (t) => {
  const program = 'ext/rules/project/shape.mts';
  const repoRoot = appWith(t, { 'ext/manifest.json': manifestOf([{ id: 'shape', run: program, why: 'shape' }]), [program]: '' });
  const seen: { blocking: string | undefined; files: unknown }[] = [];
  const run: CommandRun = async ({ env }) => {
    const file = env['STARCI_PROJECT_PACKAGES_LINT_FILES'] ?? '';
    seen.push({ blocking: env['STARCI_PROJECT_PACKAGES_LINT_BLOCKING'], files: file === '' ? null : JSON.parse(fs.readFileSync(file, 'utf8')) });
    return { status: 0, stdout: '', stderr: '' };
  };
  await runProjectChecks({ repoRoot, run, env: {} });
  await runProjectChecks({ repoRoot, run, env: {} });
  await runProjectChecks({ repoRoot, run, env: {}, packagesLint: ['packages/b.ts', 'packages/a.ts'] });
  assert.deepEqual(seen, [{ blocking: '0', files: null }, { blocking: '0', files: null }, { blocking: '1', files: ['packages/a.ts', 'packages/b.ts'] }], 'the same tree is judged each time');
});

test('a check that still declares what it reads is refused in one line that says to delete the keys', (t) => {
  const check = { run: 'ext/checks/x.mts', why: 'w' };
  const problems = checksOf(t, [{ ...check, id: 'x', reads: ['be'] }, { ...check, id: 'y', run: 'ext/checks/y.mts', reads: ['be'], refs: ['origin/dev:db'] }]);
  assert.equal(problems.length, 1, problems.join('|'));
  assert.match(problems[0] ?? '', /2 of the checks declare reads or refs: .*Delete both keys/u);
});
