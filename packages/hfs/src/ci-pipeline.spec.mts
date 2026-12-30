// proves: CI_STANDARD
// proves: CI_STANDARD
// proves: HFS_DEPLOY_WORKFLOW
// proves: HFS_DEPLOY_WORKFLOW
// proves: HFS_APP_WORKFLOW_TRIGGER
// proves: HFS_APP_WORKFLOW_TRIGGER
// proves: HFS_RELEASE_TAG_MISMATCH
// proves: HFS_RELEASE_TAG_MISMATCH
// proves: HFS_SBOM_MISSING
// proves: HFS_SBOM_MISSING
// proves: HFS_WORKFLOW_CONTEXT
// proves: HFS_WORKFLOW_CONTEXT
// The delivery pipeline the managed templates hold (contexts/release/ci/events.yaml): ci.yml plans, checks, builds the images once, judges the
// verdict and calls the reusable stack-deploy.yml for every environment with deploy.auto; images.yml and stack-deploy.yml are reusable workflows. Every rendered file
// is judged by the same rules an app is, is prettier-stable and (when the machine has it) accepted by actionlint.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { qualityServices } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { ciStandardFindings } from '../runtime/scripts/hfs/rules/ci-standard.mjs';
import { deployWorkflowFindings } from '../runtime/scripts/hfs/rules/deploy-workflow.mjs';
import { releaseProvenanceFindings } from '../runtime/scripts/hfs/rules/release-provenance.mjs';
import { supplyChainFindings } from '../runtime/scripts/hfs/rules/supply-chain.mjs';
import { workflowContextsFindings } from '../runtime/scripts/hfs/rules/workflow-contexts.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { renderTargets } from '../managed/index.mjs';
import { AGE_SHA256, AGE_VERSION } from '../managed/stack-images.mjs';
import type { DeclaredStack } from '../managed/stack-images.mjs';
import { declaredStack } from '../managed/stack-images.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';

// reason: a workflow document is parsed-YAML-shaped data the cases read freely.
type Doc = any;
// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const WORKFLOWS = ['ci', 'images', 'stack-deploy'];
const environment = (name: string, auto = true) => ({ name, auto, approval: 'none' as const, platforms: ['linux/amd64'] });
const TWO: DeclaredStack = {
  images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }, { service: 'web', app: 'web', buildArgs: true, sealed: true }],
  passEnv: ['PUBLIC_HOST'],
  imageEnvironments: { 'prod/app': ['core', 'web'], 'staging/app': ['core'] },
  environments: [environment('staging/app'), environment('prod/app')],
  imageCache: 'gha',
};

/** The quality declaration of an app that declares a Sonar service. */
const SONAR_QUALITY = { ...qualityServices({}), sonar: { token: 'SONAR_TOKEN', hostVar: 'SONAR_HOST_URL' } };

/** The managed workflows of the sample app, by file name without the extension. */
function rendered(stack: DeclaredStack, quality?: Record<string, unknown>): Record<string, string> {
  const source = { files: [], read: () => '', stack, hasImage: () => true, quality: quality ?? SONAR_QUALITY } as unknown as AppSource;
  const targets = renderTargets({ ...structuredClone(APP) }, PRESETS, { source });
  return Object.fromEntries(targets.filter((target) => target.path.startsWith('.github/workflows/')).map((target) => [path.basename(target.path, '.yml'), target.content]));
}

const files = (workflows: Record<string, string>) => Object.keys(workflows).map((name) => `.github/workflows/${name}.yml`);
const reader = (workflows: Record<string, string>) => (file: string) => workflows[path.basename(file, '.yml')] ?? null;
const tree = (t: TestContext, workflows: Record<string, string>, version = '1.2.3') => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-ci-pipeline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version }));
  for (const [name, text] of Object.entries(workflows)) fs.writeFileSync(path.join(root, '.github', 'workflows', `${name}.yml`), text);
  return root;
};

test(`the pipeline renders plan, checks, images, verdict and a deploy call per auto environment, in declared order`, () => {
  const workflows = rendered(TWO);
  const ci: Doc = parseWorkflow(workflows['ci']!);
  assert.deepEqual(Object.keys(ci.jobs).filter((id) => !['fast', 'lint', 'test', 'coverage', 'build', 'sonar'].includes(id)), ['plan', 'images', 'verdict', 'deploy-staging-app', 'deploy-prod-app']);
  assert.deepEqual(ci.on.pull_request, { branches: ['main'] });
  assert.deepEqual(Object.keys(ci.on).sort(), ['pull_request', 'push', 'workflow_dispatch']);
  // A newer commit cancels the superseded run on every ref but a release tag, whose run deploys (a whole run is cancelled, never one job).
  assert.equal(ci.concurrency.group, 'ci-${{ github.ref }}');
  assert.equal(ci.concurrency['cancel-in-progress'], "${{ !startsWith(github.ref, 'refs/tags/') }}");
  assert.equal(ci.jobs.images.uses, './.github/workflows/images.yml');
  assert.deepEqual(ci.jobs.verdict.needs, ['plan', 'fast', 'lint', 'test', 'coverage', 'build', 'images', 'sonar']);
  assert.equal(ci.jobs.verdict.if, '${{ always() }}');
  assert.deepEqual(ci.jobs['deploy-staging-app'].needs, ['plan', 'verdict', 'images']);
  assert.deepEqual(ci.jobs['deploy-prod-app'].needs, ['plan', 'verdict', 'images', 'deploy-staging-app']);
  for (const name of ['deploy-staging-app', 'deploy-prod-app']) {
    const call: Doc = ci.jobs[name];
    assert.equal(call.uses, './.github/workflows/stack-deploy.yml');
    assert.equal(call.environment, undefined, 'a call of a reusable workflow binds no environment itself');
    assert.equal(call.with.environment, name.slice('deploy-'.length, -'-app'.length), 'the environment of the unit');
    assert.equal(call.with.stack, 'app', 'the stack of the unit');
    assert.equal(call.with.auto, true);
    assert.equal(call.with.images, '${{ needs.images.outputs.refs }}');
    assert.equal(call.with.ci_run, '${{ needs.plan.outputs.ci_run }}');
    assert.equal(call.concurrency['cancel-in-progress'], false);
    // A switched-off gate is skipped, and a skipped need would skip the deploy: the deploy checks the results it needs itself.
    const before = name === 'deploy-prod-app' ? " && needs.deploy-staging-app.result == 'success'" : '';
    assert.equal(call.if, `\${{ !cancelled() && needs.plan.outputs.release == 'true' && !contains(needs.plan.outputs.cutover, '"${name.slice('deploy-'.length, -'-app'.length)}/app":') && needs.verdict.result == 'success' && needs.images.result == 'success'${before} }}`);
  }
  // The checks never run on a plan that left them out; sonar and the Codecov upload run on every full run and on a push the plan reports them for,
  // and only a full run judges the Sonar quality gate.
  for (const id of ['fast', 'lint', 'test', 'build']) assert.equal(ci.jobs[id].if, "${{ needs.plan.outputs.checks == 'true' }}", id);
  assert.equal(ci.jobs.sonar.if, "${{ needs.plan.outputs.full == 'true' || needs.plan.outputs.sonar == 'report' || needs.plan.outputs.outside == 'true' }}");
  const upload = ci.jobs.coverage.steps.find((step: Doc) => step.name === 'coverage upload');
  assert.equal(upload.if, "${{ !cancelled() && (needs.plan.outputs.full == 'true' || needs.plan.outputs.codecov == 'report') }}");
  assert.equal(upload.with.fail_ci_if_error, true, 'an upload that runs is required, report or not');
  const gate = ci.jobs.sonar.steps.find((step: Doc) => String(step.uses).startsWith('SonarSource/sonarqube-quality-gate-action@'));
  assert.equal(gate.if, "${{ !cancelled() && (needs.plan.outputs.full == 'true' || (needs.plan.outputs.outside == 'true' && needs.plan.outputs.sonar != 'report')) }}");
  assert.deepEqual(ci.on.push.branches, ['main', 'release/candidate-*', 'dev'], 'no branch profile: main, the candidates and dev');
  assert.equal(ci.jobs.fast.steps.find((step: Doc) => step.name === 'format').run, 'npx --no-install starci app check --gate format --env prod');
});

test(`the plan job decides full, defer and reuse from the event, the ref and the green candidate run`, () => {
  const ci: Doc = parseWorkflow(rendered(TWO)['ci']!);
  const plan: Doc = ci.jobs.plan.steps.find((step: Doc) => step.id === 'plan');
  assert.equal(ci.jobs.plan.permissions.actions, 'read');
  assert.match(plan.run, /actions\/workflows\/ci\.yml\/runs\?head_sha=\$\{GITHUB_SHA\}&event=push&status=success/u, 'the candidate run of the same commit is reused');
  assert.match(plan.run, /startswith\("release\/candidate-"\)/u);
  assert.match(plan.run, /git tag --points-at "\$GITHUB_SHA" --list 'v\*'/u, 'a main push of a tagged commit defers to the tag run');
  assert.match(plan.run, /does not match the package version/u);
  for (const output of ['checks', 'images', 'push', 'full', 'release', 'ci_run', 'sonar', 'codecov']) assert.ok(ci.jobs.plan.outputs[output], output);
  assert.match(plan.run, /sonar=blocking codecov=blocking/u, 'every run judges sonar and codecov as main does unless a branch profile reports them');
  assert.doesNotMatch(plan.run, /case "\$GITHUB_REF_NAME"/u, 'no branch profile, no profile case');
  assert.equal(ci.jobs.plan.steps[0].with['fetch-depth'], 0);
});

test(`images.yml is a reusable workflow: sha tags, SBOM and provenance, the sealed job on a release only, the digests collected`, () => {
  const images: Doc = parseWorkflow(rendered(TWO)['images']!);
  assert.deepEqual(Object.keys(images.on), ['workflow_call']);
  assert.deepEqual(Object.keys(images.on.workflow_call.inputs), ['push', 'release', 'force_rebuild']);
  assert.equal(images.on.workflow_call.inputs.force_rebuild.default, false, 'a reuse is the default; force_rebuild is asked for');
  assert.equal(images.on.workflow_call.outputs.refs.value, '${{ jobs.collect.outputs.refs }}');
  assert.deepEqual(Object.keys(images.jobs), ['image', 'image-sealed', 'collect']);
  assert.equal(images.jobs.image.environment, undefined, 'an image with no sealed build value builds with no environment and no secret');
  assert.equal(images.jobs['image-sealed'].environment, 'prod-app', 'the GitHub Environment <env>-<stack> of the release unit');
  assert.equal(images.jobs['image-sealed'].if, '${{ inputs.release }}');
  assert.deepEqual(images.jobs['image-sealed'].strategy.matrix.include.map((entry: Doc) => entry.name), ['web']);
  for (const id of ['image', 'image-sealed']) {
    // The build is bash (docker buildx build) so a transient failure can be retried; every input of docker/build-push-action is a flag of it.
    const build = images.jobs[id].steps.find((step: Doc) => step.name === 'build and push the image');
    assert.equal(images.jobs[id].steps.some((step: Doc) => String(step.uses).startsWith('docker/build-push-action@')), false, 'a uses: step cannot be looped and its output cannot be read');
    assert.equal(build.env.IN_TAG, '${{ steps.key.outputs.in_tag }}');
    assert.match(build.run, /tags=\(--tag "\$REPO:sha-\$GITHUB_SHA"\)\n\s*if \[\[ -n "\$IN_TAG" \]\]; then tags\+=\(--tag "\$IN_TAG"\); fi/u, 'the build pushes the immutable commit tag and the source tag, never the release name');
    assert.doesNotMatch(build.run, /GITHUB_REF_NAME/u);
    assert.equal(build.env.LABEL, '${{ steps.key.outputs.label }}', 'the image says what source it was built from');
    assert.match(build.run, /--label "\$LABEL"/u);
    assert.equal(build.if, "${{ steps.reuse.outputs.hit != 'true' }}", 'a build is skipped only by a verified hit');
    assert.match(build.run, /docker buildx build --file "\$DOCKERFILE" --platform linux\/amd64 --sbom=true --provenance=mode=max "\$\{tags\[@\]\}" "\$\{flags\[@\]\}" \. 2>&1 \| tee "\$ATTEMPT_LOG"/u);
    assert.equal(build.env.PUSH, '${{ inputs.push && matrix.deployed }}');
    assert.match(build.run, /flags\+=\(--build-arg "\$line"\)/u);
    assert.equal(build.env.CACHE_FROM, 'type=gha,scope=${{ matrix.name }}');
    assert.equal(images.jobs[id].steps.some((step: Doc) => String(step.uses).startsWith('crazy-max/ghaction-github-runtime@')), true, 'the gha cache needs the job runtime a run step does not have');
    const retag = images.jobs[id].steps.find((step: Doc) => step.name === 'tag the release');
    assert.match(retag.run, /imagetools create --tag "\$REPO:\$GITHUB_REF_NAME" "\$REPO:sha-\$GITHUB_SHA"/u, 'the release name is a retag of the digest, not a rebuild');
    assert.match(retag.if, /^\$\{\{ inputs\.release && inputs\.push/u);
  }
  assert.equal(images.jobs['image-sealed'].steps.some((step: Doc) => step.env?.SOPS_AGE_KEY), true);
  assert.equal(images.jobs.image.steps.some((step: Doc) => step.env?.SOPS_AGE_KEY), false, 'the public job reads no secret');
  const collect = images.jobs.collect.steps.find((step: Doc) => step.id === 'refs');
  assert.match(collect.run, /api core false\nweb web true\nLIST/u);
  assert.match(collect.run, /\^sha256:\[0-9a-f\]\{64\}\$/u, 'only a digest is accepted');
});

test(`images.yml keys every image by its source: look up in-<key>, retag on a hit, build and push in-<key> on a miss, never on a pull request`, () => {
  const images: Doc = parseWorkflow(rendered(TWO)['images']!);
  for (const id of ['image', 'image-sealed']) {
    const steps: Doc[] = images.jobs[id].steps;
    const names = steps.map((step: Doc) => step.name ?? step.uses ?? step.run);
    const at = (name: string) => names.findIndex((entry: string) => String(entry).startsWith(name));
    // The key needs the installed app (its CLI), the build values (they are a part of the key) and the registry login (the lookup), in that order, before the build.
    assert.ok(at('actions/setup-node') < at('source key') && at('public build values') < at('source key') && at('source key') < at('reuse the build of this source') && at('reuse the build of this source') < at('build and push the image'), id);
    assert.ok(steps.some((step: Doc) => step.name === 'install the app' && /^ {2}npm ci --ignore-scripts 2>&1 \| tee "\$ATTEMPT_LOG"$/mu.test(step.run) && step.if === undefined), 'every image installs the app, not only the ones with build values');
    const key = steps.find((step: Doc) => step.id === 'key');
    assert.match(key.run, /npx --no-install starci app artifact key --kind image --name "\$IMAGE_NAME" --file "\$DOCKERFILE" --build-args-file "\$RUNNER_TEMP\/build-args" --part platforms=linux\/amd64 --part builder=runner/u);
    assert.match(key.run, /if with_retry "source key of \$IMAGE_NAME" quiet; then/u, 'a key that cannot be derived is a notice and a build, never a failed job');
    assert.match(key.run, /echo "label=org\.starci\.source-key=\$key"/u);
    assert.doesNotMatch(key.run, /set \+e/u);
    const reuse = steps.find((step: Doc) => step.id === 'reuse');
    assert.equal(reuse.if, "${{ inputs.push && matrix.deployed && steps.key.outputs.key != '' && !inputs.force_rebuild }}", 'only a push run with a key and without force_rebuild looks up');
    assert.match(reuse.run, /docker buildx imagetools inspect "\$LOOKUP_REF" --format '\{\{json \.Manifest\}\}'/u);
    assert.match(reuse.run, /lookup_digest "\$REPO:in-\$KEY"/u, 'the lookup is the in-<key> tag of the image repository');
    assert.match(reuse.run, /imagetools create --tag "\$REPO:sha-\$GITHUB_SHA" "\$REPO@\$own_digest"/u, 'a hit tags the commit onto the digest that is already built');
    assert.match(reuse.run, /echo "hit=true"/u);
    assert.equal(steps.some((step: Doc) => step.name === 'the other names of this build'), false, 'one name builds as one');
  }
  // The collect job reads sha-<sha> as it did: a reused digest answers it too.
  const collect = images.jobs.collect.steps.find((step: Doc) => step.id === 'refs');
  assert.match(collect.run, /lookup_digest "\$repo:sha-\$GITHUB_SHA"/u);
});

test(`ci.yml passes force_rebuild to the images and a dispatch on a release candidate pushes the images again, no check, no deploy`, () => {
  const ci: Doc = parseWorkflow(rendered(TWO)['ci']!);
  assert.equal(ci.on.workflow_dispatch.inputs.force_rebuild.type, 'boolean');
  assert.equal(ci.jobs.images.with.force_rebuild, '${{ inputs.force_rebuild == true }}');
  const plan: Doc = ci.jobs.plan.steps.find((step: Doc) => step.id === 'plan');
  assert.equal(plan.env.FORCE_REBUILD, '${{ inputs.force_rebuild }}');
  assert.match(plan.run, /"\$EVENT" == workflow_dispatch && "\$FORCE_REBUILD" == true && "\$GITHUB_REF" == refs\/heads\/release\/candidate-\*[^\n]*\n\s+checks=false push=true/u, 'only a candidate ref pushes from a dispatch, and runs no check');
});

test(`stack-deploy.yml is reusable and dispatchable, brakes on STARCI_DEPLOY_PAUSED and opens only the age key of its environment`, () => {
  const text = rendered(TWO)['stack-deploy']!;
  const deploy: Doc = parseWorkflow(text);
  assert.deepEqual(Object.keys(deploy.on).sort(), ['workflow_call', 'workflow_dispatch']);
  assert.deepEqual(deploy.on.workflow_dispatch.inputs.operation.options, ['deploy', 'redeploy', 'rollback']);
  assert.deepEqual(Object.keys(deploy.jobs), ['deploy', 'rollback']);
  for (const id of ['deploy', 'rollback']) {
    assert.equal(deploy.jobs[id].environment, "${{ format('{0}-{1}', inputs.environment, inputs.stack) }}", 'the GitHub Environment <env>-<stack> of the unit');
    assert.equal(deploy.jobs[id].concurrency.group, 'stack-${{ inputs.environment }}-${{ inputs.stack }}');
    assert.equal(deploy.jobs[id].concurrency['cancel-in-progress'], false);
  }
  const brake = deploy.jobs.deploy.steps.find((step: Doc) => step.id === 'pause');
  assert.equal(brake.env.PAUSED, '${{ vars.STARCI_DEPLOY_PAUSED }}');
  assert.equal(brake.env.AUTO, '${{ inputs.auto }}', 'only an automatic deploy is braked: the dispatch still works');
  const paused = deploy.jobs.deploy.steps.slice(deploy.jobs.deploy.steps.indexOf(brake) + 1);
  assert.ok(paused.length > 5 && paused.every((step: Doc) => String(step.if).includes("steps.pause.outputs.paused != 'true'")), 'every step after the brake waits for it');
  const run = deploy.jobs.deploy.steps.find((step: Doc) => step.name === 'deploy the release');
  assert.match(run.run, /starci app stack deploy --env "\$STACK_UNIT" \\\n\s+--image "api=\$IMAGE_API" \\\n\s+--image "web=\$IMAGE_WEB" \\\n\s+--sha "\$GITHUB_SHA" --ci-run "\$CI_RUN"/u);
  assert.equal(run.env.IMAGE_API, '${{ steps.images.outputs.api }}');
  assert.equal(run.env.PUBLIC_HOST, '${{ vars.PUBLIC_HOST }}');
  // Nothing but the server identity is a secret of a deploy: the transport is the sealed member vps-ci, and the log names no host.
  const secrets = [...text.matchAll(/secrets\.([A-Z_]+)/gu)].map((match) => match[1]);
  // The age key, and the read-only seed token the deploy step clones a private data-set repository with.
  assert.deepEqual([...new Set(secrets)], ['SOPS_AGE_KEY', 'SEED_STANDARD_TOKEN']);
  assert.doesNotMatch(text, /VPS_SSH_KEY|VPS_KNOWN_HOSTS|VPS_HOST|VPS_USER/u);
  assert.match(text, /vps-ci/u);
  // The images are read from the registry by the workflow token, never pushed by a deploy.
  assert.equal(deploy.jobs.deploy.permissions.packages, 'read');
  assert.match(String(deploy.jobs.deploy.steps.find((step: Doc) => step.name === 'CI run of the commit').run), /no green CI run of this commit/u);
});

test(`every job that opens a sealed member installs a pinned, checksum-verified age right after SOPS (connect, deploy, rollback, sealed build values)`, (t) => {
  for (const custody of [undefined, 'ci-key'] as const) {
    const stack: DeclaredStack = { ...TWO, environments: [environment('staging/app'), { ...environment('prod/app'), ...(custody ? { custody } : {}) }] };
    const workflows = rendered(stack);
    const jobs: [string, Doc][] = [
      ...['deploy', 'rollback'].map((id): [string, Doc] => [`stack-deploy ${id}`, parseWorkflow(workflows['stack-deploy']!).jobs[id]]),
      ['images image-sealed', parseWorkflow(workflows['images']!).jobs['image-sealed']],
    ];
    for (const [label, job] of jobs) {
      const steps: Doc[] = job.steps;
      const sops = steps.findIndex((step) => step.name === 'install SOPS' || String(step.uses ?? '').startsWith('mdgreenwald/mozilla-sops-action@'));
      const age = steps.findIndex((step) => step.name === 'install age');
      const opens = steps.findIndex((step) => JSON.stringify(step).includes('secrets.SOPS_AGE_KEY'));
      assert.ok(sops >= 0 && age === sops + 1, `${label}: install age comes right after install SOPS`);
      assert.ok(opens > age, `${label}: age is installed before the key is read`);
      const step = steps[age];
      assert.equal(step.env.AGE_VERSION, AGE_VERSION);
      assert.match(AGE_VERSION, /^v\d+\.\d+\.\d+$/u, 'a fixed release');
      assert.equal(step.env.AGE_SHA256, AGE_SHA256);
      assert.match(AGE_SHA256, /^[0-9a-f]{64}$/u, 'a full sha256');
      const script = String(step.run);
      assert.ok(script.indexOf('sha256sum -c -') > script.indexOf('curl ') && script.indexOf('sha256sum -c -') < script.indexOf('tar -xzf'), `${label}: the digest is checked before extraction`);
      assert.match(script, /age\/age age\/age-keygen/u, 'both binaries are extracted');
      assert.match(script, /GITHUB_PATH/u);
      // A GITHUB_PATH entry applies only to later steps: this step runs both binaries by their absolute path, never by bare name.
      assert.match(script, /"\$RUNNER_TEMP\/age-bin\/age" --version/u, `${label}: age is proved by its absolute path`);
      assert.match(script, /"\$RUNNER_TEMP\/age-bin\/age-keygen" --version/u, `${label}: age-keygen is proved by its absolute path`);
      assert.doesNotMatch(script, /^\s*age(-keygen)?\s/mu, `${label}: no bare age call in the step that extends GITHUB_PATH`);
      assert.doesNotMatch(script, /apt(-get)?\s+install|\|\s*(ba)?sh/u, 'no unpinned package install and no streamed installer');
    }
    // The deploy job's age step waits for the pause brake like every step after it.
    const deploySteps: Doc[] = parseWorkflow(workflows['stack-deploy']!).jobs.deploy.steps;
    assert.match(String(deploySteps.find((step) => step.name === 'install age')!.if), /steps\.pause\.outputs\.paused != 'true'/u);
    // `deploy-workflow` and the supply-chain rules accept the rendered workflows.
    const root = tree(t, workflows);
    fs.mkdirSync(path.join(root, '.starcistacks'), { recursive: true });
    const yaml = ['environments:', '  staging/app:', '    deploy: {}', '  prod/app:', '    deploy:', custody ? `      custody: ${custody}` : '      {}'].join('\n');
    fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), `${yaml}\n`);
    const findings = deployWorkflowFindings({ repoRoot: root, files: files(workflows), repo: { kind: 'app' }, isRoot: true, read: reader(workflows) });
    assert.deepEqual(findings.map((finding) => finding.message), [], `custody ${custody ?? 'environment'}`);
  }
});

test(`a ci-key environment dispatches by choice, binds no Environment for its name, reads the repository's CI key and pause, and \`deploy-workflow\` accepts it only so`, (t) => {
  const stack: DeclaredStack = { ...TWO, environments: [environment('staging/app'), { ...environment('prod/app'), custody: 'ci-key' }] };
  const workflows = rendered(stack);
  const text = workflows['stack-deploy']!;
  const deploy: Doc = parseWorkflow(text);
  const input = deploy.on.workflow_dispatch.inputs.environment;
  assert.deepEqual([input.type, input.options], ['choice', ['staging', 'prod']], 'the environments of the swarm units');
  const stackInput = deploy.on.workflow_dispatch.inputs.stack;
  assert.deepEqual([stackInput.type, stackInput.options], ['choice', ['app']], 'the stacks of the swarm units');
  for (const id of ['deploy', 'rollback']) {
    assert.equal(deploy.jobs[id].environment, "${{ (format('{0}-{1}', inputs.environment, inputs.stack) != 'prod-app') && format('{0}-{1}', inputs.environment, inputs.stack) || '' }}", 'staging/app binds its Environment staging-app, prod/app none');
    const guard = deploy.jobs[id].steps.findIndex((step: Doc) => step.run === '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1');
    const key = deploy.jobs[id].steps.findIndex((step: Doc) => JSON.stringify(step).includes('secrets.SOPS_AGE_KEY'));
    assert.ok(guard >= 0 && guard < key, `${id}: the release-tag guard runs before the key is read`);
  }
  const brake = deploy.jobs.deploy.steps.find((step: Doc) => step.id === 'pause');
  assert.equal(brake.env.PAUSED, "${{ (format('{0}-{1}', inputs.environment, inputs.stack) == 'prod-app' && (vars.STARCI_DEPLOY_PAUSED_PROD_APP || 'false')) || vars.STARCI_DEPLOY_PAUSED }}");
  assert.deepEqual([...new Set([...text.matchAll(/secrets\.([A-Z_]+)/gu)].map((match) => match[1]))], ['SOPS_AGE_KEY', 'SEED_STANDARD_TOKEN'], 'the CI key under its one name, and the read-only seed token');
  assert.doesNotMatch(text, /SOPS_AGE_KEY_|secrets\[/u, 'no per-environment key and no dynamic secret');
  assert.notEqual(text, rendered(TWO)['stack-deploy'], 'only a ci-key environment changes the render');

  const declaration = (custody: string) => `environments:\n  staging/app:\n    deploy: {}\n  prod/app:\n    deploy:\n      custody: ${custody}\n`;
  const judge = (texts: Record<string, string>, custody = 'ci-key') => {
    const root = tree(t, texts);
    fs.mkdirSync(path.join(root, '.starcistacks'), { recursive: true });
    fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), declaration(custody));
    return deployWorkflowFindings({ repoRoot: root, files: files(texts), repo: { kind: 'app' }, isRoot: true, read: reader(texts) }).filter((finding) => finding.code === 'HFS_DEPLOY_WORKFLOW').map((finding) => finding.message);
  };
  assert.deepEqual(judge(workflows), []);
  const unguarded = text.replaceAll(`      - name: require release tag\n        shell: bash\n        run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1'\n`, '');
  assert.notEqual(unguarded, text);
  const without = judge({ ...workflows, 'stack-deploy': unguarded });
  assert.equal(without.length, 2, without.join('\n'));
  assert.match(without[0]!, /job deploy leaves prod-app without an environment and so reads the repository's SOPS_AGE_KEY; its first steps must be the release-tag guard/u);
  assert.match(judge(workflows, 'environment').join('\n'), /leaves prod-app without an environment .*prod-app is not declared deploy\.custody ci-key/u);
  // images.yml: the sealed job of the ci-key release environment binds none and reads the CI key, behind its release-only guard.
  const images: Doc = parseWorkflow(workflows['images']!);
  const sealed = images.jobs['image-sealed'];
  assert.equal(sealed.environment, undefined, 'prod/app binds no Environment');
  assert.equal(sealed.if, '${{ inputs.release }}', 'the sealed job still runs on a release only');
  assert.ok(sealed.steps.some((step: Doc) => step.if === '${{ inputs.release }}' && String(step.run).includes('[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1')), 'the release-tag guard is kept');
  assert.match(JSON.stringify(sealed.steps), /secrets\.SOPS_AGE_KEY \}\}/u);
  assert.equal(parseWorkflow(rendered(TWO)['images']!).jobs['image-sealed'].environment, 'prod-app', 'environment custody keeps its binding');
  // ci.yml hands its secrets to every call that opens a sealed member: a called workflow reads only the secrets its caller passes, an
  // Environment secret of a bound job included, so without the inheritance SOPS_AGE_KEY reads empty (`SOPS_AGE_KEY is explicitly empty`).
  const ci: Doc = parseWorkflow(workflows['ci']!);
  assert.deepEqual([ci.jobs.images.secrets, ci.jobs['deploy-prod-app'].secrets, ci.jobs['deploy-staging-app'].secrets], ['inherit', 'inherit', 'inherit']);
  const before: Doc = parseWorkflow(rendered(TWO)['ci']!);
  assert.deepEqual([before.jobs.images.secrets, before.jobs['deploy-prod-app'].secrets, before.jobs['deploy-staging-app'].secrets], ['inherit', 'inherit', 'inherit'], 'environment custody inherits too');
  const unguardedImages = workflows['images']!.replaceAll('          [[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1\n', '');
  assert.notEqual(unguardedImages, workflows['images']);
  assert.match(judge({ ...workflows, images: unguardedImages }).join('\n'), /images\.yml: job image-sealed leaves prod\/app without an environment .*its first steps must be the release-tag guard/u);
  const withoutInherit = workflows['ci']!.replace(/( {2}deploy-staging-app:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/stack-deploy\.yml\n) {4}secrets: inherit\n/u, '$1');
  assert.notEqual(withoutInherit, workflows['ci']);
  assert.match(judge({ ...workflows, ci: withoutInherit }).join('\n'), /ci\.yml: job deploy-staging-app calls stack-deploy\.yml without `secrets: inherit`/u, 'every stack-deploy caller inherits');
  const inheritsElsewhere = workflows['ci']!.replace(/( {2}deploy-staging-app:\n(?: {4}.*\n)*?) {4}uses: \.\/\.github\/workflows\/stack-deploy\.yml\n/u, '$1    uses: ./.github/workflows/other-deploy.yml\n');
  assert.notEqual(inheritsElsewhere, workflows['ci']);
  assert.match(judge({ ...workflows, ci: inheritsElsewhere }).join('\n'), /ci\.yml: inherited secrets are forbidden/u, 'only a stack-deploy.yml call inherits');
  assert.match(judge({ ...workflows, 'api-deploy': text }).join('\n'), /api-deploy\.yml: job deploy leaves prod-app without an environment .*only stack-deploy\.yml may leave a name unbound/u);
});

test(`the rendered pipeline passes the rules that judge an app, and is prettier-stable`, (t) => {
  const workflows = rendered(TWO);
  const root = tree(t, workflows);
  const ctx = { repoRoot: root, files: files(workflows), repo: { kind: 'app' }, isRoot: true, read: reader(workflows) };
  assert.deepEqual(deployWorkflowFindings(ctx), []);
  assert.deepEqual(supplyChainFindings(ctx).filter((finding) => ['HFS_WORKFLOW_PIN', 'HFS_SBOM_MISSING', 'HFS_AUDIT_STEP_MISSING'].includes(finding.code)), []);
  assert.deepEqual(releaseProvenanceFindings({ repoRoot: root, files: ['package.json', ...files(workflows)], repo: { kind: 'app' }, isRoot: true }), []);
  assert.deepEqual(workflowContextsFindings(ctx), []);
  assert.deepEqual(ciStandardFindings({ doc: parseWorkflow(workflows['ci']!), file: '.github/workflows/ci.yml', scope: 'app-ci' }), []);
  for (const name of WORKFLOWS.filter((workflow) => workflows[workflow])) {
    const text = workflows[name]!;
    assert.doesNotMatch(text, /^\s*(?:pull_request_target|workflow_run|schedule)\s*:/mu, name);
    assert.doesNotMatch(text, /self-hosted/u, name);
    assert.doesNotMatch(text, /continue-on-error|\|\| true/u, name);
  }
});

test(`actionlint accepts the rendered pipeline when the machine has it`, (t) => {
  const probe = spawnSync('actionlint', ['-version'], { encoding: 'utf8', windowsHide: true });
  if (probe.error || probe.status !== 0) return t.skip('actionlint is not installed here');
  const workflows = rendered(TWO);
  const root = tree(t, workflows);
  const out = spawnSync('actionlint', ['-shellcheck=', ...files(workflows).map((file) => path.join(root, file))], { encoding: 'utf8', windowsHide: true });
  assert.equal(out.status, 0, `${out.stdout}${out.stderr}`);
});

test(`an app with no auto environment renders no deploy job; one with no image renders no collect job and no images input`, () => {
  const manual: DeclaredStack = { ...TWO, environments: [environment('staging/app', false), environment('prod/app', false)] };
  assert.deepEqual(Object.keys(parseWorkflow(rendered(manual)['ci']!).jobs).filter((id) => id.startsWith('deploy-')), []);
  const bare = rendered({ images: [], passEnv: [], imageEnvironments: {}, environments: [] });
  const images: Doc = parseWorkflow(bare['images']!);
  assert.deepEqual(Object.keys(images.jobs), ['image']);
  assert.equal(images.on.workflow_call.outputs, undefined);
  assert.equal(images.jobs.image.steps[0].if, "${{ github.ref == 'refs/heads/dev' }}");
  assert.doesNotMatch(bare['images']!, /docker\/login-action|declare images\.registry/u);
  const cacheOnly = rendered({ images: [], passEnv: [], imageCache: 'registry' });
  assert.doesNotMatch(cacheOnly.images!, /type=registry,ref=.*mode=max/u);
  const ci: Doc = parseWorkflow(bare['ci']!);
  assert.equal(Object.keys(ci.jobs).some((id) => id.startsWith('deploy-')), false);
});

test(`with Sonar disabled the verdict neither needs nor expects a sonar job`, () => {
  const quality = qualityServices({ services: { sonar: { mode: 'disabled' } } });
  const ci: Doc = parseWorkflow(rendered(TWO, quality)['ci']!);
  assert.equal(ci.jobs.sonar, undefined);
  assert.deepEqual(ci.jobs.verdict.needs, ['plan', 'fast', 'lint', 'test', 'coverage', 'build', 'images']);
  assert.doesNotMatch(String(ci.jobs.verdict.steps[0].run), /expect sonar/u);
  assert.deepEqual(ciStandardFindings({ doc: ci, file: '.github/workflows/ci.yml', scope: 'app-ci' }), []);
});

test(`ci.imageCache registry caches the layers in the registry, deploy.platforms adds QEMU for another architecture`, () => {
  const registry = parseWorkflow(rendered({ ...TWO, imageCache: 'registry' })['images']!);
  const build = registry.jobs.image.steps.find((step: Doc) => step.name === 'build and push the image');
  assert.equal(build.env.CACHE_FROM, 'type=registry,ref=${{ steps.names.outputs.repo }}:buildcache');
  assert.match(build.env.CACHE_TO, /type=registry,ref=\{0\}:buildcache,mode=max/u);
  assert.equal(registry.jobs.image.steps.some((step: Doc) => String(step.uses).startsWith('crazy-max/ghaction-github-runtime@')), false, 'a registry cache needs no job runtime');
  const arm = parseWorkflow(rendered({ ...TWO, environments: [{ ...environment('prod/app'), platforms: ['linux/amd64', 'linux/arm64'] }] })['images']!);
  const armBuild = arm.jobs.image.steps.find((step: Doc) => step.name === 'build and push the image');
  assert.match(armBuild.run, /--platform linux\/amd64,linux\/arm64 /u);
  assert.ok(arm.jobs.image.steps.some((step: Doc) => String(step.uses).startsWith('docker/setup-qemu-action@')));
});

test('no managed workflow renders db-deploy.yml or runs a world layer (`e2e-in-automatic-gate`)', () => {
  const workflows = rendered(TWO);
  assert.equal(workflows['db-deploy'], undefined, 'no db-deploy.yml is rendered');
  assert.equal(workflows['e2e'], undefined, 'no e2e.yml is rendered');
  for (const [name, text] of Object.entries(workflows)) {
    assert.doesNotMatch(text, /test:(?:e2e|integration|contract)|typecheck:tests|--selectProjects\s+(?:e2e|integration|contract)/u, `${name}.yml runs no world layer`);
  }
  assert.equal(Object.keys((parseWorkflow(workflows['ci']!) as Doc).jobs).some((id) => /e2e|integration|contract/u.test(id)), false, 'ci.yml has no world job');
});

test('the declaration projects deploy.auto, approval, platforms, ci.imageCache and the sealed build values into the declared stack', () => {
  const stack = declaredStack({
    ci: { imageCache: 'registry' },
    environments: {
      'staging/app': { deploy: { auto: true, platforms: ['linux/arm64'], images: { api: { app: 'core' } } } },
      'prod/app': { deploy: { approval: 'reviewers', images: { api: { app: 'core', buildArgs: { sealed: { member: 'web', keys: ['NEXT_PUBLIC_A'] } } } } } },
      'dev/app': {},
      production: { deploy: { auto: true } },
    },
  });
  assert.equal(stack.imageCache, 'registry');
  assert.deepEqual(stack.environments, [
    { name: 'staging/app', auto: true, approval: 'none', platforms: ['linux/arm64'] },
    { name: 'prod/app', auto: false, approval: 'reviewers', platforms: ['linux/amd64'] },
  ], 'a unit without deploy and a one-level key (the old layout, refused by HFS_STACKS_SHAPE) render nothing');
  assert.equal(stack.images.find((image) => image.service === 'api')?.sealed, true);
  const ciKey = declaredStack({ environments: { 'prod/app': { deploy: { custody: 'ci-key' } }, 'staging/app': { deploy: { custody: 'environment' } } } });
  assert.deepEqual(ciKey.environments?.map((environment) => environment.custody), ['ci-key', undefined], 'custody is carried only when it is ci-key');
  assert.equal(declaredStack({}).imageCache, 'gha');
});

const productionImages = (registry: Doc, runner: Doc = { use: 'self-hosted', vps: 'box-1', labels: ['build'] }, override?: Doc) => declaredStack({
  ci: { runner, imageBuilder: 'remote' },
  images: { registry },
  environments: { 'prod/app': { deploy: { images: { api: { app: 'core' } }, registry: override } } },
});
const privateRegistry = { host: 'registry.starci.org', namespace: 'demo', visibility: 'private', pushSecret: { username: 'CI_USER', password: 'CI_PASSWORD' } };

test('dev push and dispatch run checks without images, a PR builds without pushing, a forced candidate still pushes', (t) => {
  const cwd = tree(t, {});
  const plan: Doc = (parseWorkflow(rendered(TWO).ci!) as Doc).jobs.plan.steps.find((step: Doc) => step.id === 'plan');
  for (const [event, ref, images, push] of [
    ['push', 'heads/dev', false, false], ['workflow_dispatch', 'heads/dev', false, false],
    ['pull_request', 'pull/7/merge', true, false], ['workflow_dispatch', 'heads/release/candidate-1.2.3', true, true],
  ] as const) {
    const output = 'output-' + event + '-' + ref.replaceAll('/', '-');
    const result = spawnSync('bash', ['-c', 'git() { return 0; }\n' + plan.run], { cwd, encoding: 'utf8', windowsHide: true, env: {
      ...process.env, GITHUB_RUN_ID: '7', EVENT: event, REF_TYPE: 'branch', GITHUB_REF: 'refs/' + ref, GITHUB_REF_NAME: ref.slice(6),
      FORCE_REBUILD: 'true', GITHUB_SHA: 'abcdef', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '/dev/null',
    } });
    assert.equal(result.status, 0, result.stderr);
    const outputs = fs.readFileSync(path.join(cwd, output), 'utf8').trim().split('\n');
    for (const expected of ['images=' + images, 'push=' + push, 'checks=' + !push]) assert.ok(outputs.includes(expected), event + ' ' + ref + ': ' + outputs.join(' '));
  }
});

test('the reusable image workflow verifies a private release before checkout or login, even for a direct caller', () => {
  const jobs = (stack: DeclaredStack) => (parseWorkflow(rendered(stack).images!) as Doc).jobs;
  const guard = (stack: DeclaredStack, env: Record<string, string> = {}) => {
    const step = jobs(stack).image.steps[0];
    assert.equal(step.if, "${{ inputs.push || inputs.release || github.ref == 'refs/heads/dev' }}");
    const result = spawnSync('bash', ['-c', 'export DOCKER_HOST="${TEST_HOST:-unix:///run/user/$(id -u)/docker.sock}"\n' + step.run], {
      windowsHide: true, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/v1.2.3', RUNNER_NAME: 'box-1-2',
        RUNNER_ENVIRONMENT: 'self-hosted', TEST_HOST: '', DOCKER_CONTEXT: '', BUILDX_BUILDER: '', BUILDKIT_HOST: '', ...env },
    });
    assert.ok(result.status === 0 || result.status === 1, result.stderr);
    return result.status;
  };
  const stack = productionImages(privateRegistry);
  const shared = productionImages({ host: 'ghcr.io', visibility: 'public' });
  assert.equal(guard(shared, { GITHUB_REF: 'refs/heads/main', RUNNER_ENVIRONMENT: 'github-hosted' }), 0);
  for (const route of [shared, stack]) {
    assert.equal(guard(route, { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' }), 1);
    assert.equal(guard(route, { GITHUB_EVENT_NAME: 'pull_request_target' }), 1);
    assert.equal(guard(route, { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/pull/7/head' }), 1);
  }
  assert.equal(guard(stack), 0);
  assert.equal(guard(stack, { GITHUB_REF: 'refs/heads/release/candidate-1' }), 0);
  for (const env of [{ RUNNER_NAME: 'box-1-2-1' }, { RUNNER_NAME: 'box-11-2' }, { RUNNER_ENVIRONMENT: 'github-hosted' },
    { BUILDKIT_HOST: 'tcp://another:1234' }, { BUILDX_BUILDER: 'another' }, { TEST_HOST: 'tcp://another:2375' }, { DOCKER_CONTEXT: 'remote' }, { GITHUB_REF: 'refs/heads/dev' }]) assert.equal(guard(stack, env), 1);
  for (const invalid of [productionImages(undefined), productionImages({ host: 'ghcr.io' }), productionImages({ ...privateRegistry, host: 'other.test' }), productionImages({ ...privateRegistry, mirrorGhcr: true }),
    productionImages(privateRegistry, { use: 'self-hosted' }), productionImages(privateRegistry, undefined, { host: 'ghcr.io' })]) assert.equal(guard(invalid), 1);
  const images = rendered(stack).images!;
  assert.doesNotMatch(rendered(productionImages({ ...privateRegistry, mirrorGhcr: true })).images!, /ghcr\.io/u);
  const all = jobs({ ...stack, ...TWO, charts: [{ path: 'charts/demo', repository: 'oci://registry.starci.org/demo/charts' }] });
  for (const name of ['image', 'image-sealed', 'collect', 'chart']) assert.deepEqual(all[name].steps[0], all.image.steps[0]);
  assert.match(images, /github\.event_name != 'pull_request'/u);
  assert.doesNotMatch(images, /STARCI_BUILDER_HOST|ghcr\.io|--driver remote/u);
  assert.match(rendered(productionImages({ host: 'ghcr.io', visibility: 'public' })).images!, /STARCI_BUILDER_HOST/u);
});
