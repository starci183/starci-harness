// ci-standard.mts - R301 CI_STANDARD: the one StarCi CI standard (knowledge/hfs/ci-standard.yaml: .claude defines ONE standard CI
// ruleset, its own CI and the examples follow it, and apps inherit it). This file checks the items the standard marks `check: ci-standard`:
//   job-shape              the managed ci.yml holds exactly the standard's jobs; the unit run is in `test`, the proof and the Codecov upload in `coverage` (the one OIDC job)
//   full-history-base-ref  every actions/checkout fetches the full history; a job that lints writes STARCI_BASE_REF before it lints
//   heap-per-step          every heavy step (heap.steps) declares NODE_OPTIONS --max-old-space-size >= heap.minMiB on the step
//   sonar-lint-per-side    a lint with --out names --side
//   required-providers      no continue-on-error; Codecov fail_ci_if_error true; no availability probe, no secret-gated Codecov or Sonar step
//   test-sharding          the test job is a shard matrix; each shard runs --shard=i/N with STARCI_COVERAGE_SHARD and no threshold or pass-empty flag; the coverage job merges, then proves
//   lint-parallel          the lint job is a matrix over the app sides the project declares (be, fe; contexts/project/shape/project.yaml), plus packages in an app with root packages
//   cache-saved-always     no cache keyed by the commit sha; actions/cache/save runs under if: always()
//   no-world-layers        no run step runs an integration, e2e or contract suite (they run on request only, never in CI: R12)
//   timeouts               every job declares timeout-minutes
//   sha-pinned-actions     every remote `uses:` names a 40-hex commit sha (docker:// a sha256 digest; ./ local actions allowed)
// An item never requires the step of a gate the app's stack declaration switches off (contexts/lane/lint/gate-off.yaml: coverage, test, wiring), since the managed templates render none.
// `ciStandardFindings({doc, file, scope})` is the pure core: scope `app-ci` (an app's managed .github/workflows/ci.yml: the example apps and every app through the
// app check) or `runtime` (the runtime repository's own workflows, scripts/hfs/runtime-rules/runtime-ci-standard.mjs), each checking the items whose `covers` names it.
import fs from 'node:fs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { runsManualSuite } from '../architecture/automatic-gates.mjs';
import { parseWorkflow } from '../runtime-rules/workflow-source.mjs';
import { found } from './read.mjs';
import { appWorkflowFindings } from './app-workflow-findings.mjs';
import { isPlainObject as record } from '../../../engine/plain-object.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import type { Parsed } from './rule-types.mjs';
import { sideDeclared } from '../project-sides.mjs';
import { declaredGatesOff, type ProfileGate } from '../../lib/stack-declaration.mjs';

/** The gates the app's stack declaration switches off (contexts/lane/lint/gate-off.yaml): the render leaves their steps out, so an item never requires the step of an off gate. */
type GatesOff = Partial<Record<ProfileGate, string>>;

export const CI_STANDARD = 'CI_STANDARD';
const STANDARD_FILE = new URL('../../../knowledge/hfs/ci-standard.yaml', import.meta.url);
const APP_CI = '.github/workflows/ci.yml';
const SHA_PIN = /@[0-9a-f]{40}$/;
const DIGEST_PIN = /@sha256:[0-9a-f]{64}$/;

let cached: Parsed = null;
/** The standard (knowledge/hfs/ci-standard.yaml), read once. */
/** The coverage proof step: the coverage judgement over the merged lcov (`starci app coverage verify`), never the whole app check. */
const COVERAGE_PROOF = /app coverage verify\b/;

function ciStandard() {
  if (!cached) {
    const doc = parseYaml(fs.readFileSync(STANDARD_FILE, 'utf8'));
    if (doc?.schema !== 'starci/ci-standard' || !Array.isArray(doc.items)) throw new Error('knowledge/hfs/ci-standard.yaml is not a starci/ci-standard standard');
    cached = doc;
  }
  return cached;
}

const jobsOf = (doc: Parsed) => (record(doc?.jobs) ? Object.entries<Parsed>(doc.jobs).filter(([, job]) => record(job)) : []);
const stepsOf = (job: Parsed) => (Array.isArray(job.steps) ? job.steps.filter(record) : []);
const usesOf = (step: Parsed) => String(step.uses ?? '').trim();
const runOf = (step: Parsed) => (typeof step.run === 'string' ? step.run : '');

/** The items of the standard this file checks for `scope`: their ids. */
const checkedItems = (standard: Parsed, scope: Parsed) => new Set(standard.items.filter((item: Parsed) => item.check === 'ci-standard' && item.covers.includes(scope)).map((item: Parsed) => item.id));

function jobShape(doc: Parsed, standard: Parsed, say: Parsed, off: GatesOff) {
  const shape = standard.jobs;
  const ids = jobsOf(doc).map(([id]) => id);
  const out = [];
  const prefix = String(standard.deployJobPrefix ?? 'deploy-');
  const deployIds = ids.filter((id) => id.startsWith(prefix));
  const preflightIds = ids.filter((id) => id.startsWith(String(standard.preflightJobPrefix ?? 'preflight-')));
  const must: string[] = [...shape.required, ...(shape.pipeline ?? [])];
  const missing = must.filter((id: string) => !ids.includes(id));
  const extra = ids.filter((id) => !must.includes(id) && !shape.optional.includes(id) && !deployIds.includes(id) && !preflightIds.includes(id));
  const gaps = [missing.length ? 'missing ' + missing.join(', ') : '', extra.length ? 'not in the standard ' + extra.join(', ') : ''].filter(Boolean).join('; ');
  if (gaps) out.push(say('job-shape', `the jobs must be ${must.join(', ')} (optional ${shape.optional.join(', ')}); ${gaps}`));
  const withStep = (match: Parsed) => jobsOf(doc).filter(([, job]) => stepsOf(job).some((step: Parsed) => match(step))).map(([id]) => id);
  const unit = withStep((step: Parsed) => step.name === 'unit');
  const upload = withStep((step: Parsed) => usesOf(step).startsWith('codecov/codecov-action@'));
  const proof = withStep((step: Parsed) => COVERAGE_PROOF.test(runOf(step)));
  if (unit.join() !== 'test') out.push(say('job-shape', `the unit run must be a step of the test job alone, not of ${unit.join(', ') || 'no job'}`));
  // With coverage off the render keeps no proof step; a proof that is there still belongs to the coverage job.
  if (proof.length > 0 ? proof.join() !== 'coverage' : off.coverage === undefined) out.push(say('job-shape', `the coverage proof must be a step of the coverage job alone, not of ${proof.join(', ') || 'no job'}`));
  if (upload.length && upload.join() !== 'coverage') out.push(say('job-shape', `the Codecov upload must be a step of the coverage job alone, not of ${upload.join(', ')}`));
  const oidc = jobsOf(doc).filter(([, job]) => job.permissions?.['id-token'] === 'write').map(([id]) => id);
  if (upload.length && oidc.join() !== 'coverage') out.push(say('job-shape', `only the coverage job holds the OIDC id-token (id-token: write), not ${oidc.join(', ') || 'no job'}`));
  out.push(...pipelineShape(doc, ids, deployIds, say), ...preflightShape(doc, preflightIds, say), ...cutoverShape(doc, [...preflightIds, ...deployIds], say));
  return out;
}

const needsOf = (job: Parsed) => (Array.isArray(job?.needs) ? job.needs.map(String) : typeof job?.needs === 'string' ? [job.needs] : []);

/** The reusable workflows a deploy job of ci.yml calls: stack-deploy.yml for a Swarm environment, k3s-deploy.yml for a k3s one. */
const DEPLOY_WORKFLOWS: ReadonlySet<string> = new Set(['./.github/workflows/stack-deploy.yml', './.github/workflows/k3s-deploy.yml']);

/** The plan, images, verdict and deploy jobs: the verdict judges every other job and always runs, the images are the reusable images.yml, a deploy job calls stack-deploy.yml or k3s-deploy.yml after the verdict. */
function pipelineShape(doc: Parsed, ids: readonly string[], deployIds: readonly string[], say: Parsed) {
  const out = [];
  const others = ids.filter((id) => id !== 'verdict' && !deployIds.includes(id));
  const verdict = doc.jobs?.verdict;
  if (record(verdict)) {
    const judged = needsOf(verdict);
    const unjudged = others.filter((id) => !judged.includes(id));
    if (unjudged.length) out.push(say('job-shape', `the verdict job must need every other job; it does not need ${unjudged.join(', ')}`));
    if (!/^(?:\$\{\{\s*)?always\(\)/.test(String(verdict.if ?? '').trim())) out.push(say('job-shape', 'the verdict job runs under if: always(), so a skipped or red job reaches it'));
  }
  if (record(doc.jobs?.images) && doc.jobs.images.uses !== './.github/workflows/images.yml') out.push(say('job-shape', 'the images job calls the reusable ./.github/workflows/images.yml'));
  for (const id of deployIds) {
    const job = doc.jobs[id];
    if (!needsOf(job).includes('verdict')) out.push(say('job-shape', `job ${id} deploys, so it must need the verdict job`));
    if (!DEPLOY_WORKFLOWS.has(String(job.uses))) out.push(say('job-shape', `job ${id} deploys through the reusable ./.github/workflows/stack-deploy.yml (Swarm) or ./.github/workflows/k3s-deploy.yml (k3s), never with steps of its own`));
  }
  return out;
}

/** The preflight jobs of a release (preflightJobPrefix): each needs the plan and calls k3s-deploy.yml with operation preflight, and the images job waits for every one. */
function preflightShape(doc: Parsed, preflightIds: readonly string[], say: Parsed) {
  const out = [];
  const images = needsOf(doc.jobs?.images);
  for (const id of preflightIds) {
    const job = doc.jobs[id];
    if (!needsOf(job).includes('plan')) out.push(say('job-shape', `job ${id} preflights a release, so it must need the plan job`));
    if (String(job.uses) !== './.github/workflows/k3s-deploy.yml' || job.with?.operation !== 'preflight') out.push(say('job-shape', `job ${id} preflights through the reusable ./.github/workflows/k3s-deploy.yml with operation: preflight, never with steps of its own`));
    if (record(doc.jobs?.images) && !images.includes(id)) out.push(say('job-shape', `the images job must need ${id}: nothing is built before the cluster is proved able to take the release`));
    const condition = `\${{ needs.plan.outputs.release == 'true' && ${notPending(job)} }}`;
    if (String(job.if ?? '').trim() !== condition) out.push(say('job-shape', `job ${id} runs on every release tag unless the plan found its own unit pending its cutover (contexts/project/cutover/cutover-release.yaml): its condition is ${condition}`));
  }
  return out;
}

/** The unit `<env>/<stack>` a preflight or deploy job calls its reusable workflow for. */
const unitOf = (job: Parsed) => `${String(job.with?.environment)}/${String(job.with?.stack)}`;
/** The condition that leaves such a job out: its unit is a key of the plan's JSON map of pending units (managed/stack-images.mts cutoverVariables). */
const notPending = (job: Parsed) => `!contains(needs.plan.outputs.cutover, '"${unitOf(job)}":')`;
const READS_CUTOVER = /needs\.plan\.outputs\.cutover\b/u;
const CUTOVER_VERB = /^npx --no-install starci app stack cutover$/u;

/** The cutovers of a release (contexts/project/cutover/cutover-release.yaml): a job is left out only for its own unit, and the plan job alone answers, at run time and on every release. */
function cutoverShape(doc: Parsed, unitJobs: readonly string[], say: Parsed) {
  const out = [];
  const readers = jobsOf(doc).filter(([, job]) => READS_CUTOVER.test(String(job.if ?? '')));
  for (const [id, job] of readers) {
    const own = unitJobs.includes(id) && String(job.if).split('needs.plan.outputs.cutover').length === 2 && String(job.if).includes(notPending(job));
    if (!own) out.push(say('job-shape', `job ${id} may be left out only while its own unit is pending its cutover, never for another one`));
  }
  const plan = record(doc.jobs?.plan) ? doc.jobs.plan : {};
  const asks = stepsOf(plan).some((step: Parsed) => step.id === 'cutover' && CUTOVER_VERB.test(runOf(step).trim()) && String(step.if ?? '').trim() === "${{ steps.plan.outputs.release == 'true' }}");
  if (readers.length && (!asks || plan.outputs?.cutover !== "${{ steps.cutover.outputs.cutover || '{}' }}")) out.push(say('job-shape', 'the plan job asks starci app stack cutover on every release (step id cutover) and hands on its output: a pending cutover is judged at run time, since it expires'));
  return out;
}

function testSharding(doc: Parsed, say: Parsed, off: GatesOff) {
  const test = record(doc.jobs?.test) ? doc.jobs.test : null;
  if (!test) return [];
  const out = [];
  const shards = test.strategy?.matrix?.shard;
  if (!Array.isArray(shards) || !shards.length) out.push(say('test-sharding', 'the test job must be a matrix over shard (ci.jobs.test.shards)'));
  // With test off the unit step is the render's off notice: it runs no shard.
  const unit = off.test === undefined ? stepsOf(test).find((step: Parsed) => step.name === 'unit') : undefined;
  const total = /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/(\d+)/.exec(unit ? runOf(unit) : '');
  if (unit && !total) out.push(say('test-sharding', 'the unit run must pass --shard=${{ matrix.shard }}/<N>'));
  if (total && Array.isArray(shards) && Number(total[1]) !== shards.length) out.push(say('test-sharding', `the unit run's shard total ${total[1]} must equal the ${shards.length} matrix shards`));
  if (unit && String(unit.env?.STARCI_COVERAGE_SHARD ?? '') !== '1') out.push(say('test-sharding', 'a shard runs the unit step with STARCI_COVERAGE_SHARD: "1": it measures only the files it loads and writes the istanbul JSON the coverage job merges'));
  if (unit && /--passWithNoTests|--coverageThreshold/.test(runOf(unit))) out.push(say('test-sharding', 'a shard passes neither --passWithNoTests nor --coverageThreshold: the preset owns shard mode (no per-file threshold; the coverage job proves it on the merged report) and the shard count never exceeds what the unit specs fill'));
  const coverage = record(doc.jobs?.coverage) ? stepsOf(doc.jobs.coverage) : [];
  const merge = coverage.findIndex((step: Parsed) => /app coverage merge\b/.test(runOf(step)));
  const proof = coverage.findIndex((step: Parsed) => COVERAGE_PROOF.test(runOf(step)));
  if (merge < 0 || (proof >= 0 && merge > proof)) out.push(say('test-sharding', 'the coverage job must merge the shard reports (starci app coverage merge) before the coverage proof'));
  return out;
}

function lintParallel(doc: Parsed, say: Parsed, appSides: readonly string[]) {
  const sides = record(doc.jobs?.lint) ? doc.jobs.lint.strategy?.matrix?.side : null;
  const joined = Array.isArray(sides) ? sides.map(String).sort(byCodeUnit).join() : '';
  const expected = [...appSides].sort(byCodeUnit).join();
  return joined === expected || joined === `${expected},packages` || joined === 'packages' && expected === '' ? [] : [say('lint-parallel', `the lint job must be a matrix over side [${appSides.join(', ')}] (the app sides hfs.json declares), with packages when the app has root packages`)];
}

function cacheSavedAlways(doc: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const step of stepsOf(job)) {
      const uses = usesOf(step);
      if (/^actions\/cache(?:\/restore)?@/.test(uses) && String(step.with?.key ?? '').includes('github.sha')) out.push(say('cache-saved-always', `job ${id}: a cache keyed by the commit sha never warms; key it by the lockfile hash (and the run) with restore-keys`));
      if (uses.startsWith('actions/cache/save@') && !/^(?:\$\{\{\s*)?always\(\)/.test(String(step.if ?? '').trim())) out.push(say('cache-saved-always', `job ${id}: actions/cache/save runs under if: always(), so a red run still warms the cache`));
    }
  }
  return out;
}

/** A command that runs a world layer: a jest project of the layer, a spec file of it, or an npm/pnpm/yarn script named for it (`test:e2e`, `e2e`, `test:integration:ci`). */
const WORLD_RUN = /--selectProjects[ =]+(?:e2e|integration|contract)\b|\.(?:e2e|integration|contract)-spec\b|\b(?:npm|pnpm|yarn)\s+(?:run(?:-script)?\s+)?(?:[\w-]+:)*(?:e2e|integration|contract)(?::[\w-]+)*(?=\s|$|[;&|])/;

function noWorldLayers(doc: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const step of stepsOf(job)) {
      const command = runOf(step).split('\n').filter((line: string) => !/^\s*#/.test(line)).join('\n');
      if (WORLD_RUN.test(command) || runsManualSuite(command)) out.push(say('no-world-layers', `job ${id}, step ${step.name ?? command.split('\n')[0].slice(0, 60)}: it runs an integration, e2e or contract suite; those run only on request on a local machine (npm run test:e2e), never in a workflow (R12)`));
    }
  }
  return out;
}

const BOOT_PROOF = /\bapp check\b[^\n]*--gate[ =]wiring\b/;

function bootProof(doc: Parsed, say: Parsed, off: GatesOff) {
  if (off.wiring !== undefined) return [];
  const steps = record(doc.jobs?.fast) ? stepsOf(doc.jobs.fast) : [];
  const proof = steps.findIndex((step: Parsed) => BOOT_PROOF.test(runOf(step)));
  const typecheck = steps.findIndex((step: Parsed) => /\bnpm run typecheck\b/.test(runOf(step)));
  return proof < 0 || (typecheck >= 0 && proof > typecheck)
    ? [say('boot-proof', 'the fast job runs the boot proof (starci app check --gate wiring) before its typecheck')]
    : [];
}

function fullHistory(doc: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const step of stepsOf(job)) {
      if (usesOf(step).startsWith('actions/checkout@') && String(step.with?.['fetch-depth']) !== '0') out.push(say('full-history-base-ref', `job ${id}: actions/checkout must fetch the full history (fetch-depth: 0)`));
    }
  }
  for (const [id, job] of jobsOf(doc)) {
    const steps = stepsOf(job);
    const base = steps.findIndex((step: Parsed) => /STARCI_BASE_REF=.*>>\s*"?\$GITHUB_ENV"?/.test(runOf(step)));
    const lint = steps.findIndex((step: Parsed) => /\bnpm run lint\b|\bapp check\b[^\n]*--gate[ =]lint\b/.test(runOf(step)));
    if (lint >= 0 && (base < 0 || base > lint)) out.push(say('full-history-base-ref', `job ${id} must write STARCI_BASE_REF to GITHUB_ENV before its first lint step`));
  }
  return out;
}

function heapPerStep(doc: Parsed, standard: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const step of stepsOf(job)) {
      const run = runOf(step);
      if (!standard.heap.steps.some((needle: string) => run.includes(needle))) continue;
      const heap = /--max-old-space-size=(\d+)/.exec(String(step.env?.NODE_OPTIONS ?? ''));
      if (!heap || Number(heap[1]) < standard.heap.minMiB) out.push(say('heap-per-step', `job ${id}, step ${step.name ?? run.split('\n')[0].slice(0, 60)}: a heavy step declares NODE_OPTIONS --max-old-space-size=${standard.heap.minMiB} (or more) on the step`));
    }
  }
  return out;
}

function sonarLintPerSide(doc: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const step of stepsOf(job)) {
      const run = runOf(step);
      if (/\b(?:npm run lint|app check)\b/.test(run) && /\s--out\b/.test(run) && !/\s--side\s+(?:be\b|fe\b|packages\b|\$\{\{\s*matrix\.side\s*\}\})/.test(run)) {
        out.push(say('sonar-lint-per-side', `job ${id}, step ${step.name ?? 'lint'}: a lint with a Sonar import must name its side (--side be|fe|packages) and the reports are merged afterwards; a combined lint with Sonar breaks the standard`));
      }
    }
  }
  return out;
}

const PROVIDER_STEP = /^(?:codecov\/codecov-action|SonarSource\/)/;
const PROVIDER_SECRET_GATE = /\bsecrets\.|\bCODECOV_TOKEN\b|\bSONAR_TOKEN\b/;
const PROBE_IDS =new Set(['codecov-availability', 'sonar-availability']);
const truthy = (value: Parsed) => value === true || String(value).toLowerCase() === 'true';

/** The findings of one step: it continues on error, it is a probe, or it is a Codecov or Sonar step that a secret gates or that tolerates a failed upload. */
function providerStepFindings(id: string, step: Parsed, say: Parsed) {
  const name = step.name ?? usesOf(step) ?? step.id;
  const out = [];
  if (truthy(step['continue-on-error'])) out.push(say('required-providers', `job ${id}, step ${name}: continue-on-error lets a red step pass`));
  if (PROBE_IDS.has(step.id)) out.push(say('required-providers', `job ${id}: ${step.id} probes a required provider to skip it; an unreachable provider is red`));
  if (!PROVIDER_STEP.test(usesOf(step))) return out;
  if (PROVIDER_SECRET_GATE.test(String(step.if ?? ''))) out.push(say('required-providers', `job ${id}, step ${name}: gated on a secret, so a missing token skips it instead of failing the job`));
  if (usesOf(step).startsWith('codecov/codecov-action@') && !truthy(step.with?.fail_ci_if_error)) out.push(say('required-providers', `job ${id}, step ${name}: the upload must set fail_ci_if_error: true`));
  return out;
}

function requiredProviders(doc: Parsed, say: Parsed) {
  return jobsOf(doc).flatMap(([id, job]) => [
    ...(truthy(job['continue-on-error']) ? [say('required-providers', `job ${id}: continue-on-error lets a red job pass`)] : []),
    ...stepsOf(job).flatMap((step: Parsed) => providerStepFindings(id, step, say)),
  ]);
}

function timeouts(doc: Parsed, say: Parsed) {
  return jobsOf(doc).filter(([, job]) => !Number.isFinite(Number(job['timeout-minutes'])) || job['timeout-minutes'] === null || job['timeout-minutes'] === '')
    .filter(([, job]) => job.uses === undefined).map(([id]) => say('timeouts', `job ${id} must declare timeout-minutes`));
}

function shaPinned(doc: Parsed, say: Parsed) {
  const out = [];
  for (const [id, job] of jobsOf(doc)) {
    for (const uses of [job.uses, ...stepsOf(job).map((step: Parsed) => step.uses)].filter((value) => typeof value === 'string')) {
      const ref = uses.trim();
      if (ref.startsWith('./')) continue;
      const pinned = ref.startsWith('docker://') ? DIGEST_PIN.test(ref) : SHA_PIN.test(ref);
      if (!pinned) out.push(say('sha-pinned-actions', `job ${id}: ${ref} must be pinned to a commit sha (a docker:// action to a sha256 digest)`));
    }
  }
  return out;
}

/** The R301 findings of one workflow document: scope `app-ci` or `runtime`. Pure over the document and the standard. */
export function ciStandardFindings({ doc, file, scope, standard = ciStandard(), appSides = ['be', 'fe'], off = {} }: { doc: Parsed; file: string; scope: Parsed; standard?: Parsed; appSides?: readonly string[]; off?: GatesOff }) {
  if (!record(doc)) return [];
  const items = checkedItems(standard, scope);
  const say = (item: Parsed, why: string) => found(CI_STANDARD, file, `${CI_STANDARD} ${file}: [${item}] ${why} (knowledge/hfs/ci-standard.yaml)`, { item });
  const checks = {
    'job-shape': () => jobShape(doc, standard, say, off),
    'boot-proof': () => bootProof(doc, say, off),
    'full-history-base-ref': () => fullHistory(doc, say),
    'heap-per-step': () => heapPerStep(doc, standard, say),
    'sonar-lint-per-side': () => sonarLintPerSide(doc, say),
    'required-providers': () => requiredProviders(doc, say),
    'test-sharding': () => testSharding(doc, say, off),
    'lint-parallel': () => lintParallel(doc, say, appSides),
    'cache-saved-always': () => cacheSavedAlways(doc, say),
    'no-world-layers': () => noWorldLayers(doc, say),
    timeouts: () => timeouts(doc, say),
    'sha-pinned-actions': () => shaPinned(doc, say),
  };
  return Object.entries(checks).filter(([id]) => items.has(id)).flatMap(([, check]) => check());
}

/** R301 over an app: its managed .github/workflows/ci.yml (the app check, and the runtime check over every example app). */
export function ciStandardAppFindings(ctx: Parsed) {
  const off = declaredGatesOff(ctx.repoRoot);
  return appWorkflowFindings({ ...ctx, inScope: (file: string) => file === APP_CI && (ctx.inScope ?? (() => true))(file) },
    ({ path: file, text }: { path: string; text: string }) => ciStandardFindings({ doc: parseWorkflow(text), file, scope: 'app-ci', appSides: (['be', 'fe'] as const).filter((side) => sideDeclared(ctx.repo, side)), off }), { dedupe: true });
}
