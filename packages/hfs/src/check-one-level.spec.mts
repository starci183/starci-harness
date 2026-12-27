// The one level of `starci app check` (contexts/lane/check/levels.yaml): a lane's gate, a push of dev or main, the release and CI run the same whole check.
// `--level` is refused; the two gates that ask an outside service (`audit`, the Sonar server) run on a person's computer only when `--gate` names them and
// in CI on every push of dev and main; `git commit` keeps its staged guard, which is no level of the check.
import { nativeOrchestrate } from './fixtures/orchestrate.mts';
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './main.mjs';
import { asksOutside, OUTSIDE_GATES } from '../cache/outside-gates.mjs';
import type { FamilyId } from '../cache/types.mjs';
import { renderTargets } from '../managed/index.mjs';
import { perFileRules } from '../runtime/scripts/hfs/check.mjs';
import { qualityServices } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { STAGED_FILE_RULES } from '../managed/hygiene.mjs';
import { APP_CHECK_COMMAND, coveredBy, type Gate } from '../release/gate.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';
import { push, ref, repository, ZERO } from './helpers/pre-push-fixture.mjs';

const PROBE = 'the run reached the HFS boundary';

async function probe(t: TestContext, argv: string[], env: NodeJS.ProcessEnv = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-one-level-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls: FamilyId[][] = [];
  let err = '';
  const code = await main(['check', ...argv], {
    orchestrate: nativeOrchestrate, cwd: root, env: { ...env, STARCI_CACHE_HOME: path.join(root, 'tool-cache') }, stdout: () => {}, stderr: (text) => { err += text; },
    checkApp: ({ selected }: { selected: Set<FamilyId> }) => { calls.push([...selected].sort()); throw new Error(PROBE); },
  });
  return { code, err, calls };
}

test('--level is refused in every spelling, with a line that says what to run', async (t) => {
  for (const argv of [['--level', 'dev'], ['--level', 'full'], ['--level=dev'], ['--level'], ['--staged', '--level', 'dev']]) {
    const refused = await probe(t, argv);
    assert.equal(refused.code, 2, argv.join(' '));
    assert.match(refused.err, /--level is gone: app check has one level\. Run `starci app check`.*--gate <gate>/u, argv.join(' '));
    assert.deepEqual(refused.calls, []);
  }
});

const EVERY_GATE: readonly FamilyId[] = ['db', 'format', 'hfs', 'lint', 'secrets', 'sonar', 'test', 'types', 'uiaudit'];

test('a plain run judges every gate; the audit asks an outside service, so only CI and --gate run it', async (t) => {
  assert.deepEqual([...OUTSIDE_GATES], ['audit', 'sonar']);
  assert.deepEqual((await probe(t, ['--env', 'prod'])).calls, [[...EVERY_GATE]]);
  assert.deepEqual((await probe(t, ['--env', 'prod'], { CI: 'true' })).calls, [['audit', ...EVERY_GATE].sort()]);
  assert.deepEqual((await probe(t, ['--gate', 'audit'])).calls, [['audit']]);
});

test('--gate sonar asks the server, so it runs what the scan uploads: the unit run and the lint; --gate codecov stays a local prediction', async (t) => {
  assert.deepEqual((await probe(t, ['--gate', 'sonar'])).calls, [['lint', 'sonar', 'test']]);
  assert.deepEqual((await probe(t, ['--gate', 'codecov'])).calls, [['sonar']]);
  assert.equal(asksOutside('sonar', {}, []), false, 'a person who named nothing asks no server');
  assert.equal(asksOutside('sonar', {}, ['sonar']), true);
  assert.equal(asksOutside('sonar', {}, ['codecov']), false);
  assert.equal(asksOutside('sonar', { CI: 'true' }, []), true);
  assert.equal(asksOutside('audit', { CI: 'false' }, []), false);
});

test('the pre-push hook hands every push to the one check with the same argv; only a push of main or a release tag makes an unwarmed cache an error', (t) => {
  const hook = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
  const repo = repository(t, hook);
  for (const name of ['refs/heads/dev', 'refs/heads/lane/x', 'refs/heads/feature/y']) {
    const run = push(repo, [ref(name, repo.head, ZERO)]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, new RegExp(`judged branch: \\(the checkout\\), push gate: \\(not set\\), refs: .*${name}`, 'u'));
  }
  const released = push(repo, [ref('refs/heads/main', repo.head, repo.older)]);
  assert.match(released.stdout, /judged branch: main, push gate: 1/u);
  assert.doesNotMatch(hook, /--level|fast level|full level/iu);
});

test('the pre-push hook runs no check and exits 0 when git hands it no refs', (t) => {
  const hook = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
  const repo = repository(t, hook);
  for (const input of ['', '\n', ' \n\n']) {
    const run = spawnSync('sh', [repo.hook], { cwd: repo.root, input, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout, /app check/u, JSON.stringify(input));
  }
});

const gate = (name: string, command: string[]): Gate => ({ name, command, summary: null, env: {} });

test('the release runs the same whole check, and its audit row runs for real since that check asks no registry here', () => {
  assert.deepEqual(APP_CHECK_COMMAND, ['npx', 'starci', 'app', 'check', '--env', 'prod']);
  assert.equal(coveredBy(gate('audit', ['npx', '--no-install', 'starci', 'app', 'audit', '--omit-dev', '--level=high'])), null);
  assert.notEqual(coveredBy(gate('lint', ['npm', 'run', 'lint'])), null);
});

test('git commit keeps the staged guard, which runs every rule a file alone decides', () => {
  const repo = { kind: 'app', profile: 'app' } as never;
  const ids = perFileRules({ repoRoot: os.tmpdir(), repo, resolver: {} as never, inScope: () => true }).map((rule) => rule.id);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.ok(Object.hasOwn(STAGED_FILE_RULES, id), `the per-file rule ${id} has its staged judgement in managed/hygiene.mts STAGED_FILE_RULES`);
});

test('pre-commit enforces --max-warnings=0 on every side and codegen-graphql drops the blanket eslint-disable header', () => {
  const preCommit = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-commit', import.meta.url), 'utf8');
  const eslintLines = preCommit.split(/\r?\n/).filter((line) => line.includes('starci npm exec -- eslint '));
  assert.equal(eslintLines.length, 3, 'be, fe, and packages eslint lines');
  for (const line of eslintLines) assert.match(line, /--max-warnings=0/, line);
  assert.match(fs.readFileSync(new URL('../templates/app/codegen-graphql.mts.partial', import.meta.url), 'utf8'), /disableHeader/);
});

test('the managed CI runs on every push of dev and main, and asks the audit and the Sonar server there', () => {
  const source = { files: [], read: () => { throw Object.assign(new Error('absent'), { code: 'ENOENT' }); }, quality: { ...qualityServices({}), sonar: { token: 'SONAR_TOKEN', hostVar: 'SONAR_HOST_URL' } }, stack: { images: [], passEnv: [], imageEnvironments: {}, environments: [], imageCache: 'gha' }, hasImage: () => true } as unknown as NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;
  const text = renderTargets({ ...structuredClone(APP) }, PRESETS, { source }).find((target) => target.path === '.github/workflows/ci.yml')?.content ?? '';
  // reason: a rendered workflow is parsed data the case reads freely.
  const ci = parseWorkflow(text) as any;
  assert.deepEqual(ci.on.push.branches, ['main', 'release/candidate-*', 'dev']);
  const plan = ci.jobs.plan.steps.find((step: { id?: string }) => step.id === 'plan').run as string;
  assert.match(plan, /"\$GITHUB_REF_NAME" == main \|\| "\$GITHUB_REF_NAME" == dev.*outside=true/u);
  // 210-1: a profile that turns sonar off on dev is not overruled: the plan takes the push back out after the profile has spoken.
  assert.ok(plan.indexOf('if [[ "$sonar" == off ]]; then outside=false; fi') > plan.indexOf('outside=true'), plan);
  assert.equal(ci.jobs.plan.outputs.outside, '${{ steps.plan.outputs.outside }}');
  assert.match(ci.jobs.sonar.if, /needs\.plan\.outputs\.outside == 'true'/u);
  const judged = ci.jobs.sonar.steps.at(-1).if as string;
  assert.match(judged, /outputs\.full == 'true' \|\| \(needs\.plan\.outputs\.outside == 'true' && needs\.plan\.outputs\.sonar != 'report'\)/u);
  assert.match(text, /OUTSIDE: \$\{\{ needs\.plan\.outputs\.outside \}\}/u);
  assert.match(text, /"\$OUTSIDE" == true/u);
  assert.ok(ci.jobs.fast.steps.some((step: { name?: string }) => step.name === 'production dependency audit'));
});

// Each worktree must validate its own installation before reusing results.
test('@starci/hfs/install-record says whose install a run read: a node_modules that is a link to another tree is named, the tree own install is not', async (t) => {
  const { installDifference, installElsewhere } = await import('@starci/hfs/install-record');
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-one-level-install-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  for (const dir of ['own/node_modules', 'linked', 'other/node_modules']) fs.mkdirSync(path.join(base, dir), { recursive: true });
  fs.symlinkSync(path.join(base, 'other', 'node_modules'), path.join(base, 'linked', 'node_modules'), 'junction');
  assert.equal(installElsewhere(path.join(base, 'own')), null);
  assert.match(installElsewhere(path.join(base, 'linked')) ?? '', /node_modules is a link to/u);
  fs.writeFileSync(path.join(base, 'own', 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/demo': { version: '1.0.1' } } }));
  fs.writeFileSync(path.join(base, 'own', 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/demo': { version: '1.0.0' } } }));
  assert.match(installDifference(path.join(base, 'own')) ?? '', /installed at 1\.0\.0, the lock file names 1\.0\.1/u);
});
