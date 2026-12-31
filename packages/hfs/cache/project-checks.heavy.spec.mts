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
import { createFakeSession } from './fake-session.mjs';
import { VERDICT_FOLDER } from './check-verdicts.mjs';
import type { CacheRecord } from './types.mjs';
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

test('`project-check-failed` keys reuse on the program, tracked inputs and blocking package coverage, and clears stale records', async (t) => {
  const program = 'ext/rules/project/shape.mts';
  const check = { id: 'shape', run: program, why: 'shape', reads: ['data'] };
  const files = { 'ext/manifest.json': manifestOf([check]), [program]: '// original\n', 'data/one': 'x' };
  const attempt = async (tree: Record<string, string>, records: readonly CacheRecord[] = [], packagesLint: string[] = [], mode: 'full' | 'diff' = 'diff') => {
    const repoRoot = appWith(t, tree);
    const session = createFakeSession({ root: repoRoot, mode, files: tree, records: { [VERDICT_FOLDER]: records } });
    const env = { ...process.env, STARCI_PROJECT_PACKAGES_LINT_BLOCKING: '1', STARCI_PROJECT_PACKAGES_LINT_FILES: 'inherited' };
    let calls = 0;
    await runProjectChecks({ repoRoot, session, packagesLint, env, run: async ({ argv, cwd, env: child }) => {
      calls += 1;
      assert.equal(spawnSync(argv[0] ?? '', argv.slice(1), { cwd, env: child }).status, 0);
      assert.equal(child['STARCI_PROJECT_PACKAGES_LINT_BLOCKING'], packagesLint.length ? '1' : '0');
      const file = child['STARCI_PROJECT_PACKAGES_LINT_FILES'] ?? '';
      if (packagesLint.length) assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), packagesLint);
      else assert.equal(file, '');
      return { status: 0, stdout: '', stderr: '' };
    } });
    return { calls, records: session.replaced.get(VERDICT_FOLDER) ?? [] };
  };
  const first = await attempt(files);
  assert.equal(first.calls, 1);
  assert.equal((await attempt(files, first.records)).calls, 0);
  assert.equal((await attempt(files, first.records, [], 'full')).calls, 1);
  const noReads = { ...files, 'ext/manifest.json': manifestOf([{ ...check, reads: undefined }]) };
  assert.deepEqual(await attempt(noReads, first.records), { calls: 1, records: [] });
  assert.equal((await attempt(files, first.records, ['packages/kit/src/a.ts'])).calls, 1);
  assert.equal((await attempt({ ...files, [program]: '// edited\n' }, first.records)).calls, 1);
  assert.equal((await attempt({ ...files, 'data/one': 'changed' }, first.records)).calls, 1);
  const moved = 'ext/checks/shape.mts';
  assert.equal((await attempt({ ...files, [moved]: '// original\n', 'ext/manifest.json': manifestOf([{ ...check, run: moved }]) }, first.records)).calls, 1);
  assert.deepEqual(await attempt({ 'ext/manifest.json': files['ext/manifest.json'], [program]: '// original\n' }, first.records), { calls: 1, records: [] });
  assert.deepEqual(await attempt({}, first.records), { calls: 0, records: [] });
});

/** An app whose lockfile resolves two packages, and a check that loads one of them, a helper of its own and a file it does not declare. */
const LOADING = {
  'hfs.json': JSON.stringify(DECLARATION),
  'ext/manifest.json': manifestOf([{ id: 'shape', run: 'ext/checks/shape.mts', why: 'shape', reads: ['data'] }]),
  'ext/checks/shape.mts': "import fs from 'node:fs';\nimport { limit } from './limit.mts';\nimport { size } from 'used';\nif (fs.readdirSync('data').length > limit || size > 9) process.exit(1);\nif (fs.existsSync('notes/skip.md')) fs.readFileSync('notes/extra.md');\n",
  'ext/checks/limit.mts': 'export const limit = 5;\n',
  'data/one': 'x', 'notes/skip.md': 'a', 'notes/extra.md': 'a',
};
const PACKAGES = { 'node_modules/used/package.json': JSON.stringify({ name: 'used', version: '1.0.0', type: 'module', exports: './index.js' }), 'node_modules/used/index.js': 'export const size = 1;\n', 'node_modules/unused/package.json': JSON.stringify({ name: 'unused', version: '1.0.0' }) };
const lockOf = (versions: Record<string, string>): string => JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Object.entries(versions).map(([name, version]) => [`node_modules/${name}`, { version, integrity: `sha512-${name}-${version}` }])) });
const LOCK = lockOf({ used: '1.0.0', unused: '1.0.0', '@starci/hfs': '1.0.0' });

/** Runs the declared checks for real over `tree`, with the records of an earlier run; answers how many ran. */
async function judged(t: TestContext, tree: Record<string, string>, records: readonly CacheRecord[] = [], untracked: Record<string, string> = {}): Promise<{ calls: number; records: readonly CacheRecord[]; lines: string[] }> {
  const repoRoot = appWith(t, { ...tree, ...PACKAGES, ...untracked });
  const session = createFakeSession({ root: repoRoot, files: tree, records: { [VERDICT_FOLDER]: records } });
  const { run, asked } = recordingRun();
  const { lines } = await runProjectChecks({ repoRoot, session, run, env: process.env });
  return { calls: asked.length, records: session.replaced.get(VERDICT_FOLDER) ?? [], lines };
}

test('a verdict stands on what the check read: a raise of a package it does not load, or of the harness, repeats nothing', async (t) => {
  const tree = { ...LOADING, 'package-lock.json': LOCK };
  const first = await judged(t, tree);
  assert.deepEqual(first.lines, ['  project check shape (ext/checks/shape.mts): green (exit 0)']);
  assert.equal((await judged(t, tree, first.records)).calls, 0, 'nothing moved');
  assert.equal((await judged(t, { ...tree, 'package-lock.json': lockOf({ used: '1.0.0', unused: '2.0.0', '@starci/hfs': '2.0.0' }) }, first.records)).calls, 0, 'neither raise reaches the check');
  assert.equal((await judged(t, { ...tree, 'other/file.md': 'new' }, first.records)).calls, 0);
});

test('a verdict falls with anything the check read: a package it loads, a helper it imports, a file it never declared, a file that appears where it looked', async (t) => {
  const tree = { ...LOADING, 'package-lock.json': LOCK };
  const first = await judged(t, tree);
  const again = async (change: Record<string, string>): Promise<number> => (await judged(t, { ...tree, ...change }, first.records)).calls;
  assert.equal(await again({ 'package-lock.json': lockOf({ used: '1.0.1', unused: '1.0.0', '@starci/hfs': '1.0.0' }) }), 1, 'a package it loads');
  assert.equal(await again({ 'ext/checks/limit.mts': 'export const limit = 0;\n' }), 1, 'a helper it imports');
  assert.equal(await again({ 'notes/extra.md': 'b' }), 1, 'a file it read without declaring it');
  assert.equal(await again({ 'data/two': 'y' }), 1, 'a new file under what it declares');
  const { 'notes/skip.md': _gone, ...without } = tree;
  const blind = await judged(t, without);
  assert.equal((await judged(t, tree, blind.records)).calls, 1, 'a file it looked for and did not find');
});

test('the output names a check that cannot be followed and one that declares no reads, each with its reason and its seconds', async (t) => {
  const checks = [{ id: 'shape', run: 'ext/checks/shape.mts', why: 'shape', reads: ['data'] }, { id: 'program', run: 'ext/checks/program.mts', why: 'program', reads: ['data'] }, { id: 'silent', run: 'ext/checks/silent.mts', why: 'silent' }];
  const tree = { ...LOADING, 'package-lock.json': LOCK, 'ext/manifest.json': manifestOf(checks), 'ext/checks/program.mts': "import { execSync } from 'node:child_process';\nexecSync('node --version');\n", 'ext/checks/silent.mts': 'export {};\n' };
  const first = await judged(t, tree);
  const [followed, unkept] = first.lines.slice(-2);
  assert.match(followed ?? '', /^ {2}project checks that cannot be followed, judged again after a change of any package or of the harness: 1, \d+\.\d s: program \d+\.\d s \(.*node.*\)$/u);
  assert.match(unkept ?? '', /^ {2}project checks judged on every run: 1, \d+\.\d s: silent \d+\.\d s \(it declares no reads\)$/u);
  const again = await judged(t, tree, first.records);
  assert.equal(again.calls, 1);
  assert.deepEqual(again.lines.filter((line) => line.includes('cannot be followed')), [], 'a verdict that stands repeats nothing');
});

test('a red whose own child was killed is no verdict: it is judged again, and an older green under its key is gone', async (t) => {
  // The check answers 1 of itself; the build it started died.
  const killed = "import { spawnSync } from 'node:child_process';\nimport fs from 'node:fs';\nconst dies = fs.existsSync('low-memory');\nconst { status } = spawnSync(process.execPath, ['-e', dies ? 'process.abort()' : '0']);\nif (status !== 0) process.exit(1);\n";
  const tree = { ...LOADING, 'package-lock.json': LOCK, 'ext/checks/shape.mts': killed };
  const older = await judged(t, tree);
  assert.equal(older.records.length, 1);
  const red = await judged(t, tree, older.records, { 'low-memory': '' });
  assert.equal(red.calls, 1);
  assert.match(red.lines[0] ?? '', /red \(exit 1\)/u);
  assert.deepEqual(red.records, []);
  const green = await judged(t, tree, red.records);
  assert.equal(green.calls, 1);
  assert.equal(green.records.length, 1);
  const program = { ...tree, 'ext/checks/shape.mts': "import { execSync } from 'node:child_process';\nimport fs from 'node:fs';\nexecSync('node --version');\nif (fs.existsSync('low-memory')) process.exit(1);\n" };
  const unseen = await judged(t, program);
  assert.equal(unseen.records.length, 1);
  assert.deepEqual((await judged(t, program, unseen.records, { 'low-memory': '' })).records, [], 'nobody can say whether the children of an unfollowed red lived');
});

test('a check whose child cannot be followed keeps the key of the whole lockfile and the harness', async (t) => {
  const tree = { ...LOADING, 'ext/checks/shape.mts': "import { execSync } from 'node:child_process';\nexecSync('node --version');\n", 'package-lock.json': LOCK };
  const first = await judged(t, tree);
  assert.equal((await judged(t, tree, first.records)).calls, 0);
  assert.equal((await judged(t, { ...tree, 'package-lock.json': lockOf({ used: '1.0.0', unused: '2.0.0' }) }, first.records)).calls, 1);
});

/** A check that lists and reads what it declares (`data`), imports a helper, and reads and lists a folder it does not declare; red when a file of `data` says the helper's word. */
const JUDGING = "import fs from 'node:fs';\nimport { word } from './word.mts';\nfs.readFileSync('notes/extra.md');\nfs.readdirSync('notes');\nfor (const name of fs.readdirSync('data')) if (fs.readFileSync(`data/${name}`, 'utf8').includes(word)) process.exit(1);\n";
const UNFOLLOWABLE = "import { execSync } from 'node:child_process';\nexecSync('node --version');\n";

const treeOfCheck = (program: string): Record<string, string> => ({
  'hfs.json': JSON.stringify(DECLARATION),
  'ext/manifest.json': manifestOf([{ id: 'shape', run: 'ext/checks/shape.mts', why: 'shape', reads: ['data'] }]),
  'ext/checks/shape.mts': program,
  'ext/checks/word.mts': "export const word = 'BAD';\n",
  'data/one': 'x', 'data/two': 'y', 'notes/extra.md': 'a',
  'package-lock.json': LOCK,
});

interface Kept { readonly records: readonly CacheRecord[]; readonly local: readonly CacheRecord[] }

/** Runs the declared check for real in a git work tree holding `tree` as tracked files and `added` as files git does not track yet. */
async function inRepositoryOf(t: TestContext, tree: Record<string, string>, kept: Kept = { records: [], local: [] }, added: Record<string, string> = {}): Promise<Kept & { calls: number; red: boolean; lines: string[] }> {
  const repoRoot = appWith(t, { ...tree, ...PACKAGES, '.gitignore': 'node_modules/\n' });
  for (const args of [['init', '-q'], ['add', '--', '.gitignore', ...Object.keys(tree)]]) assert.equal(spawnSync('git', args, { cwd: repoRoot }).status, 0, args.join(' '));
  for (const [file, text] of Object.entries(added)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  const session = createFakeSession({ root: repoRoot, files: tree, records: { [VERDICT_FOLDER]: kept.records }, local: { [VERDICT_FOLDER]: kept.local } });
  const { run, asked } = recordingRun();
  const { findings, lines } = await runProjectChecks({ repoRoot, session, run, env: process.env });
  return { calls: asked.length, red: findings.length > 0, lines, records: session.replaced.get(VERDICT_FOLDER) ?? [], local: session.replacedLocal.get(VERDICT_FOLDER) ?? [] };
}

for (const [how, prelude] of [['followed', ''], ['unfollowed', UNFOLLOWABLE]] as const) {
  test(`a ${how} check is reused while nothing moved and runs again after any change of what it declares or was seen to read`, async (t) => {
    const tree = treeOfCheck(`${prelude}${JUDGING}`);
    const first = await inRepositoryOf(t, tree);
    assert.deepEqual([first.calls, first.red, first.records.length], [1, false, 1]);
    assert.equal((await inRepositoryOf(t, tree, first)).calls, 0, 'nothing moved');
    const { 'data/two': _two, ...deleted } = tree;
    const moves: readonly (readonly [string, Record<string, string>, Record<string, string>?])[] = [
      ['a changed file', { ...tree, 'data/one': 'z' }],
      ['a new file git does not track', tree, { 'data/new.sql': 'select 1;' }],
      ['a new tracked file', { ...tree, 'data/three': 'z' }],
      ['a deleted file', deleted],
      ['a file new in a folder it lists', tree, { 'notes/other.md': 'b' }],
      ['changed check code', { ...tree, 'ext/checks/shape.mts': `${prelude}${JUDGING}// changed\n` }],
      ['a changed helper', { ...tree, 'ext/checks/word.mts': "export const word = 'WORSE';\n" }],
      ['a changed file read outside reads', { ...tree, 'notes/extra.md': 'b' }],
    ];
    for (const [what, changed, added] of moves) assert.equal((await inRepositoryOf(t, changed, first, added)).calls, 1, what);
  });

  test(`a ${how} check keeps a new untracked file in its key, on this machine alone`, async (t) => {
    const tree = treeOfCheck(`${prelude}${JUDGING}`);
    const added = { 'data/new.sql': 'select 1;' };
    const first = await inRepositoryOf(t, tree, undefined, added);
    assert.deepEqual([first.records.length, first.local.length], [0, 1]);
    assert.equal((await inRepositoryOf(t, tree, first, added)).calls, 0, 'nothing moved');
    const edited = await inRepositoryOf(t, tree, first, { 'data/new.sql': 'BAD' });
    assert.deepEqual([edited.calls, edited.red], [1, true], 'its content is in the key');
  });

  test(`a ${how} check never answers a mended tree with its old red, nor a red one with a green`, async (t) => {
    const tree = treeOfCheck(`${prelude}${JUDGING}`);
    const broken = { ...tree, 'data/one': 'BAD' };
    const green = await inRepositoryOf(t, tree);
    const red = await inRepositoryOf(t, broken, green);
    assert.deepEqual([red.calls, red.red], [1, true]);
    const again = await inRepositoryOf(t, broken, red);
    assert.deepEqual([again.calls, again.red], [how === 'followed' ? 0 : 1, true], 'an unfollowed red is never kept');
    const mended = await inRepositoryOf(t, tree, red);
    assert.deepEqual([mended.calls, mended.red], [1, false]);
  });
}

test('a new file that a run writes under what it declares keeps its verdict out of the records', async (t) => {
  const tree = treeOfCheck("import fs from 'node:fs';\nfs.writeFileSync('data/out.txt', 'made');\n");
  const first = await inRepositoryOf(t, tree);
  assert.deepEqual([first.records, first.local], [[], []]);
  assert.match(first.lines.at(-1) ?? '', /judged on every run: 1, .*a file git does not track appeared, left or changed during the run/u);
});

test('a check that opens a connection is never kept and its line says so', async (t) => {
  const tree = treeOfCheck("import net from 'node:net';\nconst socket = net.connect(9, '127.0.0.1');\nsocket.on('error', () => {});\nsocket.on('connect', () => socket.destroy());\n");
  const first = await inRepositoryOf(t, tree);
  assert.deepEqual([first.records, first.local], [[], []]);
  assert.match(first.lines.at(-1) ?? '', /judged on every run: 1, .*it opened a connection/u);
  assert.equal((await inRepositoryOf(t, tree, first)).calls, 1);
});

test('a file that appears during the run in a folder the check lists outside its reads keeps the verdict out of the records', async (t) => {
  const tree = treeOfCheck("import fs from 'node:fs';\nfs.writeFileSync('notes/made.md', 'made');\nfs.readdirSync('notes');\n");
  const first = await inRepositoryOf(t, tree);
  assert.deepEqual([first.records, first.local], [[], []]);
  assert.match(first.lines.at(-1) ?? '', /judged on every run: 1, .*a file git does not track appeared, left or changed during the run/u);
  const settled = await inRepositoryOf(t, tree, first, { 'notes/made.md': 'made' });
  assert.equal(settled.records.length, 1, 'a file that was there before the run moves nothing');
  assert.equal((await inRepositoryOf(t, tree, settled, { 'notes/made.md': 'made' })).calls, 0);
});

test('a check whose run wrote no recording is never kept', async (t) => {
  const tree = treeOfCheck('export {};\n');
  const repoRoot = appWith(t, tree);
  const session = createFakeSession({ root: repoRoot, files: tree });
  const { lines } = await runProjectChecks({ repoRoot, session, env: process.env, run: async () => ({ status: 0, stdout: '', stderr: '' }) });
  assert.deepEqual(session.replaced.get(VERDICT_FOLDER), []);
  assert.match(lines.at(-1) ?? '', /judged on every run: 1, .*no child wrote its reads/u);
});
