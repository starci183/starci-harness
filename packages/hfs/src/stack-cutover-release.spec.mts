// A release tag run and a unit pending its cutover (contexts/project/cutover/cutover-release.yaml, `cutover-expired`): the plan job of ci.yml asks `starci app stack cutover` at run time, the unit is
// not contacted, the images still build and the verdict accepts that one skipped preflight and no other. The run is played here as GitHub plays it: the verb
// over a declaration, the `if` of each job over the plan's outputs, the verdict script under bash with the results of the jobs.
// proves: HFS_CUTOVER_EXPIRED HFS_CUTOVER_DECLARATION_INVALID CI_STANDARD
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ciStandardFindings } from '../runtime/scripts/hfs/rules/ci-standard.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { stackMain } from '../stack/cli.mjs';
import { renderTargets } from '../managed/index.mjs';
import type { DeclaredStack, DeployEnvironment } from '../managed/stack-images.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

// reason: a workflow document is parsed-YAML-shaped data the cases read freely.
type Doc = any;
// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const DAY = 86_400_000;
const day = (offset: number): string => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const REASON = 'Waits for the VM: 100% of the "access" & a restore.';
const pending = (until: string, reason = `reason: '${REASON}'`): string => `    cutover:\n      state: pending\n      ${reason}\n      until: "${until}"\n`;
const declaration = (staging: string, prod: string): string => `schema: starci/application-stacks
stacks:
  app: {summary: the app}
environments:
  staging/app:
    status: supported
    runtime: k3s
${staging}  prod/app:
    status: supported
    runtime: k3s
${prod}`;

const k3s = (name: string, auto: boolean): DeployEnvironment => ({ name, kind: 'k3s', auto, approval: 'none', platforms: ['linux/amd64'], ...(auto ? {} : { actors: ['release-bot'] }) } as DeployEnvironment);

/** The managed ci.yml of an app with the k3s units staging/app and prod/app. */
function ciOf(auto = false): Doc {
  const stack: DeclaredStack = {
    images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }], passEnv: [], imageEnvironments: { 'staging/app': ['core'], 'prod/app': ['core'] },
    environments: [k3s('staging/app', auto), k3s('prod/app', auto)], imageCache: 'gha', k3sCi: true,
  };
  const source = { files: [], read: () => '', stack, hasImage: () => true } as unknown as AppSource;
  const target = renderTargets({ ...structuredClone(APP) }, PRESETS, { source }).find((entry) => entry.path === '.github/workflows/ci.yml');
  return parseWorkflow(target!.content);
}

/** `starci app stack cutover` in the plan job over `text`: the exit code, what it said, the step output and the summary. */
async function plan(t: TestContext, text: string) {
  const cwd = mkdtemp(t, 'hfs-cutover-release-');
  fs.mkdirSync(path.join(cwd, '.starcistacks'));
  fs.writeFileSync(path.join(cwd, '.starcistacks', 'application-stacks.yaml'), text);
  const file = (name: string): string => { fs.writeFileSync(path.join(cwd, name), ''); return path.join(cwd, name); };
  const env = { GITHUB_ACTIONS: 'true', GITHUB_OUTPUT: file('output'), GITHUB_STEP_SUMMARY: file('summary') };
  let out = '', err = '';
  const code = await stackMain(['cutover'], { cwd, env, stdout: (line) => { out += line; }, stderr: (line) => { err += line; }, importer: async () => { throw new Error('no action module may load'); } });
  const output = /^cutover=(.*)$/mu.exec(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'))?.[1];
  return { code, out, err, output, summary: fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') };
}

// The verdict is bash over jq, as on the GitHub runner.
const tools = ['bash --version', 'jq --version'].every((command) => spawnSync('bash', ['-c', command], { windowsHide: true }).status === 0);
const played = { skip: !tools && 'bash or jq is not installed here' };

type Results = Record<string, string>;
/** Whether GitHub runs `job`: its `if` over the plan's outputs and the results of its needs. */
function runs(job: Doc, cutover: string, results: Results): boolean {
  const needs = Object.fromEntries(Object.entries(results).map(([id, result]) => [id, { result, outputs: id === 'plan' ? { release: 'true', images: 'true', cutover } : {} }]));
  const expression = String(job.if).replace(/^\$\{\{|\}\}$/gu, '').replace(/needs\.([a-z-]+)\./gu, "needs['$1'].");
  // A condition with no status function of its own holds only while every need succeeded.
  if (!/cancelled\(\)|always\(\)/u.test(expression) && [job.needs].flat().some((id: string) => results[id] !== 'success')) return false;
  return Boolean(new Function('needs', 'contains', 'cancelled', `return (${expression});`)(needs, (text: string, part: string) => text.includes(part), () => false));
}

/** The release run after the plan: each preflight runs (with the result given) or is skipped, then the images, the verdict and the deploys. */
function release(t: TestContext, ci: Doc, cutover: string, preflight: Results = {}, given: Results = {}) {
  const results: Results = { plan: 'success', fast: 'success', lint: 'success', test: 'success', coverage: 'success', build: 'success', ...(ci.jobs.sonar ? { sonar: 'success' } : {}) };
  for (const id of ['preflight-staging-app', 'preflight-prod-app']) results[id] = runs(ci.jobs[id], cutover, results) ? preflight[id] ?? 'success' : 'skipped';
  results['images'] = runs(ci.jobs.images, cutover, results) ? 'success' : 'skipped';
  Object.assign(results, given);
  const cwd = mkdtemp(t, 'hfs-cutover-verdict-');
  fs.writeFileSync(path.join(cwd, 'verdict.sh'), ci.jobs.verdict.steps[0].run);
  const summary = path.join(cwd, 'summary');
  fs.writeFileSync(summary, '');
  const ran = spawnSync('bash', ['verdict.sh'], { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: 'summary', CUTOVER: cutover, CHECKS: 'true', IMAGES: 'true', FULL: 'true', SONAR: 'blocking', RELEASE: 'true',
    NEEDS: JSON.stringify(Object.fromEntries(ci.jobs.verdict.needs.map((id: string) => [id, { result: results[id] }]))) } });
  results['verdict'] = ran.status === 0 ? 'success' : 'failure';
  for (const id of ['deploy-staging-app', 'deploy-prod-app']) if (ci.jobs[id]) results[id] = runs(ci.jobs[id], cutover, results) ? 'success' : 'skipped';
  return { results, said: `${ran.stdout}${ran.stderr}`, summary: fs.readFileSync(summary, 'utf8') };
}

test('both units pending: neither is contacted, the run names each with its reason and until, the images build and the verdict is green', played, async (t) => {
  const asked = await plan(t, declaration(pending(day(0)), pending(day(30))));
  assert.equal(asked.code, 0, asked.err);
  assert.deepEqual(JSON.parse(asked.output!), { 'staging/app': { reason: REASON, until: day(0) }, 'prod/app': { reason: REASON, until: day(30) } }, 'a declaration holds through its until day');
  for (const [unit, until] of [['staging/app', day(0)], ['prod/app', day(30)]]) {
    assert.ok(asked.out.includes(`::notice title=cutover pending::${unit} waits for its cutover until ${until}: ${REASON.replace('%', '%25')}\n`), asked.out);
    assert.ok(asked.summary.includes(`cutover pending: ${unit} waits for its cutover until ${until}: ${REASON}`), asked.summary);
  }
  const run = release(t, ciOf(), asked.output!);
  assert.deepEqual([run.results['preflight-staging-app'], run.results['preflight-prod-app'], run.results['images'], run.results['verdict']], ['skipped', 'skipped', 'success', 'success'], run.said);
});

test('one pending unit beside a live one: only the pending one is left out, and a red preflight of the live one is red and builds nothing', played, async (t) => {
  // A reason that names the other unit leaves that unit out of nothing.
  const { output } = await plan(t, declaration(pending(day(30), `reason: 'prod/app and "prod/app": later'`), ''));
  const green = release(t, ciOf(), output!);
  assert.deepEqual([green.results['preflight-staging-app'], green.results['preflight-prod-app'], green.results['images'], green.results['verdict']], ['skipped', 'success', 'success', 'success'], green.said);
  const red = release(t, ciOf(), output!, { 'preflight-prod-app': 'failure' });
  assert.deepEqual([red.results['images'], red.results['verdict']], ['skipped', 'failure']);
  assert.match(red.said, /job preflight-prod-app is failure, expected success/u);
  assert.doesNotMatch(red.said, /preflight-staging-app/u);
  const skipped = release(t, ciOf(), output!, {}, { 'preflight-prod-app': 'skipped' });
  assert.equal(skipped.results['verdict'], 'failure', 'a skipped preflight is accepted for the pending unit alone');
  const contacted = release(t, ciOf(), output!, {}, { 'preflight-staging-app': 'failure' });
  assert.equal(contacted.results['verdict'], 'failure', 'a pending unit that was contacted after all is no accepted skip');
});

test('an expired, an unsound and an unreadable declaration fail the plan with their code and hand on nothing, even beside a sound one', async (t) => {
  const cases: [string, RegExp][] = [
    [declaration(pending(day(30)), pending(day(-1))), /^::error::HFS_CUTOVER_EXPIRED: .*environments\.prod\/app\.cutover is pending until/u],
    [declaration(pending(day(30)), pending('soon')), /^::error::HFS_CUTOVER_DECLARATION_INVALID: .*environments\.prod\/app\.cutover\.until/u],
    [declaration(pending(day(30), 'note: no reason'), ''), /^::error::HFS_CUTOVER_DECLARATION_INVALID: /u],
    ['environments: [', /^::error::HFS_CUTOVER_DECLARATION_INVALID: .*cannot be read/u],
  ];
  for (const [text, code] of cases) {
    const asked = await plan(t, text);
    assert.equal(asked.code, 1);
    assert.match(asked.err, code);
    assert.deepEqual([asked.output, asked.summary, asked.out], [undefined, '', '']);
  }
  // The failed step fails the plan job, and no job that reaches a unit or builds an image runs after a failed plan.
  const ci = ciOf(true);
  const failed: Results = { plan: 'failure', verdict: 'failure', 'preflight-staging-app': 'skipped', 'preflight-prod-app': 'skipped', 'deploy-staging-app': 'skipped', images: 'skipped' };
  for (const id of ['preflight-staging-app', 'preflight-prod-app', 'images', 'deploy-staging-app', 'deploy-prod-app']) assert.equal(runs(ci.jobs[id], '{}', failed), false, id);
});

test('a re-run that keeps the answer of an older plan is red once the declaration expired', played, (t) => {
  const run = release(t, ciOf(), JSON.stringify({ 'staging/app': { reason: 'r', until: day(-1) } }));
  assert.equal(run.results['verdict'], 'failure');
  assert.match(run.said, /::error::HFS_CUTOVER_EXPIRED: staging\/app was pending its cutover until/u);
});

test('without a cutover every preflight runs and must be green, as before', played, async (t) => {
  const asked = await plan(t, declaration('', ''));
  assert.deepEqual([asked.code, asked.output, asked.summary], [0, '{}', '']);
  assert.equal(release(t, ciOf(), '{}').results['verdict'], 'success');
  const red = release(t, ciOf(), '{}', { 'preflight-staging-app': 'failure' });
  assert.deepEqual([red.results['images'], red.results['verdict']], ['skipped', 'failure']);
});

test('deploy.auto: a pending unit is not deployed, nor is one declared after it, and the summary says so', played, async (t) => {
  const first = release(t, ciOf(true), (await plan(t, declaration(pending(day(30)), ''))).output!);
  assert.deepEqual([first.results['verdict'], first.results['deploy-staging-app'], first.results['deploy-prod-app']], ['success', 'skipped', 'skipped'], first.said);
  assert.match(first.summary, /deploy: staging\/app is not deployed, because staging\/app waits for its cutover\n.*prod\/app is not deployed, because staging\/app waits/u);
  assert.doesNotMatch(first.summary, /deploy: runs/u);
  const last = release(t, ciOf(true), (await plan(t, declaration('', pending(day(30))))).output!);
  assert.deepEqual([last.results['verdict'], last.results['deploy-staging-app'], last.results['deploy-prod-app']], ['success', 'success', 'skipped'], last.said);
  assert.match(last.summary, /prod\/app is not deployed.*\n.*deploy: runs \(release tag run, verdict green\): staging\/app\n/u);
  assert.equal(release(t, ciOf(true), '{}').results['deploy-prod-app'], 'success');
});

test('CI_STANDARD holds the shape: a preflight is left out for its own pending unit only, and the plan asks at run time', () => {
  const shape = (change: (ci: Doc) => void): string => {
    const doc = ciOf(true);
    change(doc);
    return ciStandardFindings({ doc, file: '.github/workflows/ci.yml', scope: 'app-ci' }).filter((finding: { item?: string }) => finding.item === 'job-shape').map((finding: { message: string }) => finding.message).join('\n');
  };
  assert.equal(shape(() => {}), '');
  assert.match(shape((ci) => { ci.jobs['preflight-prod-app'].if = ci.jobs['preflight-staging-app'].if; }), /preflight-prod-app may be left out only while its own unit is pending/u);
  assert.match(shape((ci) => { ci.jobs['preflight-prod-app'].if = '${{ false }}'; }), /job preflight-prod-app runs on every release tag unless/u);
  assert.match(shape((ci) => { ci.jobs.lint.if = `\${{ !contains(needs.plan.outputs.cutover, '"prod/app":') }}`; }), /job lint may be left out only/u);
  assert.match(shape((ci) => { ci.jobs.plan.steps.find((step: Doc) => step.id === 'cutover').run = 'echo "cutover={}" >> "$GITHUB_OUTPUT"'; }), /the plan job asks starci app stack cutover/u);
});

test('stack cutover reads the whole declaration and takes no unit', async (t) => {
  const cwd = mkdtemp(t, 'hfs-cutover-verb-');
  let err = '';
  assert.equal(await stackMain(['cutover', '--env', 'prod/app'], { cwd, env: {}, stdout: () => {}, stderr: (line) => { err += line; } }), 2);
  assert.match(err, /STACK_USAGE: stack cutover takes no --env/u);
});
