// proves: STACK_BUILD_BUILDER_HOST
// proves: STACK_BUILD_BUILDER_HOST
// proves: STACK_BUILD_REMOTE_UNREACHABLE
// proves: STACK_BUILD_REMOTE_UNREACHABLE
// The remote BuildKit of a managed VPS on the client side (contexts/machine/buildkit/service.yaml): images.yml renders exactly as before unless the app
// declares ci.imageBuilder remote; with it, the job tries the builder over ssh with the repository's key and falls back to the runner's builder,
// ci.yml passes the three builder secrets, a multi-architecture build stays on the runner; `starci app stack build --builder-host` creates and
// bootstraps the buildx builder `starci-remote` and builds through it, and refuses an unreachable one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderTargets } from '../managed/index.mjs';
import type { DeclaredStack } from '../managed/stack-images.mjs';
import { declaredStack } from '../managed/stack-images.mjs';
import { BUILDER_SECRETS, REMOTE_BUILDER, RUNNER_FALLBACK } from '../stack/remote-builder.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { workflowContextsFindings } from '../runtime/scripts/hfs/rules/workflow-contexts.mjs';
import { supplyChainFindings } from '../runtime/scripts/hfs/rules/supply-chain.mjs';
import { ensureRemoteBuilder, remoteBuilderEndpoint } from '../stack/build.mjs';
import type { DeployConfig } from '../stack/config.mjs';
import type { RunResult, StackContext } from '../stack/context.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';

// reason: a workflow document is parsed-YAML-shaped data the cases read freely.
type Doc = any;
// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const environment = (name: string, platforms = ['linux/amd64']) => ({ name, auto: true, approval: 'none' as const, platforms });
const STACK: DeclaredStack = {
  registry: declaredStack({ images: { registry: { host: 'ghcr.io', visibility: 'public' } } }).registry ?? null,
  images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }, { service: 'web', app: 'web', buildArgs: true, sealed: true }],
  passEnv: [],
  imageEnvironments: { 'prod/app': ['core', 'web'] },
  environments: [environment('prod/app')],
  imageCache: 'gha',
};

function rendered(stack: DeclaredStack): Record<string, string> {
  const source = { files: [], read: () => '', stack, hasImage: () => true } as unknown as AppSource;
  const targets = renderTargets({ ...structuredClone(APP) }, PRESETS, { source });
  return Object.fromEntries(targets.filter((target) => target.path.startsWith('.github/workflows/')).map((target) => [path.basename(target.path, '.yml'), target.content]));
}

const stepIndex = (steps: Doc[], test: (step: Doc) => boolean): number => steps.findIndex(test);

test('without ci.imageBuilder (or with runner) images.yml and ci.yml render exactly as before: no remote step, no builder secret', () => {
  const plain = rendered(STACK);
  assert.deepEqual(rendered({ ...STACK, imageBuilder: 'runner' }), plain);
  for (const text of [plain['images']!, plain['ci']!]) assert.doesNotMatch(text, /STARCI_BUILDER|starci-remote|remote builder/u);
  const images: Doc = parseWorkflow(plain['images']!);
  assert.equal(images.on.workflow_call.secrets, undefined);
  for (const id of ['image', 'image-sealed']) {
    const setup = images.jobs[id].steps.find((step: Doc) => String(step.uses).startsWith('docker/setup-buildx-action@'));
    assert.equal(setup.if, undefined);
  }
  // The sealed image job reads its Environment's SOPS_AGE_KEY, which a called workflow sees only by inheritance.
  assert.equal((parseWorkflow(plain['ci']!) as Doc).jobs.images.secrets, 'inherit');
});

test('with ci.imageBuilder remote every image job tries the remote builder first and falls back to the runner, and ci.yml passes the secrets by inheritance', () => {
  const workflows = rendered({ ...STACK, imageBuilder: 'remote' });
  const images: Doc = parseWorkflow(workflows['images']!);
  assert.equal(images.on.workflow_call.secrets, undefined, 'no declared secrets: they would hide the SOPS_AGE_KEY of the release environment');
  const ci: Doc = parseWorkflow(workflows['ci']!);
  assert.equal(ci.jobs.images.secrets, 'inherit');
  for (const id of ['image', 'image-sealed']) {
    const steps: Doc[] = images.jobs[id].steps;
    const remote = stepIndex(steps, (step) => step.id === 'builder');
    const setup = stepIndex(steps, (step) => String(step.uses).startsWith('docker/setup-buildx-action@'));
    const build = stepIndex(steps, (step) => step.name === 'build and push the image');
    const cleanup = stepIndex(steps, (step) => step.name === 'remove the remote builder');
    assert.equal(stepIndex(steps, (step) => step.name === 'remove the remote builder'), cleanup);
    assert.ok(remote >= 0 && remote < setup && setup < build && build < cleanup && cleanup === steps.length - 1, `${id}: remote, fallback, build, cleanup in order`);
    assert.equal(steps[setup].if, "${{ steps.builder.outputs.remote != 'true' }}");
    assert.equal(steps[cleanup].if, "${{ always() && steps.builder.outputs.remote == 'true' }}");
    const step = steps[remote];
    const trusted = "!startsWith(github.event_name, 'pull_request') && !startsWith(github.ref, 'refs/pull/')";
    assert.equal(step.if, `\${{ ${trusted} }}`, 'a pull request uses the fallback without any remote secrets');
    assert.deepEqual(Object.keys(step.env), ['BUILDER_KEY', 'BUILDER_HOST', 'BUILDER_KNOWN_HOSTS']);
    assert.deepEqual(Object.values(step.env), BUILDER_SECRETS.map((name) => `\${{ ${trusted} && secrets.${name} || '' }}`));
    const run = String(step.run);
    assert.ok(run.includes(RUNNER_FALLBACK));
    assert.ok(run.includes(`docker buildx create --name "$name" --driver remote ssh://${REMOTE_BUILDER.user}@${REMOTE_BUILDER.alias}`));
    assert.doesNotMatch(run, /--use\b/u, 'the builder is selected through BUILDX_BUILDER, never the shared default of the HOME');
    assert.match(run, /BUILDX_BUILDER="\$name" timeout 60 docker buildx inspect --bootstrap/u);
    assert.match(run, /StrictHostKeyChecking yes/u);
    assert.doesNotMatch(run, /set \+e/u, 'no errexit switched off (HFS_BYPASS_MARKER in the app)');
    assert.match(run, /^set -euo pipefail$/mu);
    for (const line of run.split('\n').filter((l) => /^(docker buildx create|timeout )/u.test(l))) assert.match(line, /\|\| runner "/u, `${line}: a failure falls back to the runner`);
    assert.match(run, /runner\(\) \{[^\n]*if docker buildx inspect "\$name" >\/dev\/null 2>&1; then docker buildx rm "\$name" >\/dev\/null 2>&1; fi/u, 'the fallback removes only this job\'s builder, and only when it exists');
    assert.doesNotMatch(run, /\$\{\{/u, 'no expression in the script; the secrets come through env');
    assert.doesNotMatch(run, /echo[^\n]*\$(?:BUILDER_KEY|BUILDER_HOST|host|BUILDER_KNOWN_HOSTS)/u, 'nothing printed names the host or the key');
  }
  const text = workflows['images']!;
  assert.doesNotMatch(text, /continue-on-error|\|\| true|set \+e/u);
  const root = '/repo';
  const ctx = { repoRoot: root, files: ['.github/workflows/images.yml', '.github/workflows/ci.yml'], repo: { kind: 'app' }, isRoot: true, read: (file: string) => workflows[path.basename(file, '.yml')] ?? null };
  assert.deepEqual(workflowContextsFindings(ctx), []);
  assert.deepEqual(supplyChainFindings(ctx).filter((finding) => finding.code === 'HFS_WORKFLOW_PIN'), []);
});

test('actionlint accepts the pipeline with the remote builder when the machine has it', (t) => {
  const probe = spawnSync('actionlint', ['-version'], { encoding: 'utf8', windowsHide: true });
  if (probe.error || probe.status !== 0) return t.skip('actionlint is not installed here');
  const workflows = rendered({ ...STACK, imageBuilder: 'remote' });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-remote-builder-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  for (const [name, text] of Object.entries(workflows)) fs.writeFileSync(path.join(root, '.github', 'workflows', `${name}.yml`), text);
  const out = spawnSync('actionlint', ['-shellcheck=', ...Object.keys(workflows).map((name) => path.join(root, '.github', 'workflows', `${name}.yml`))], { encoding: 'utf8', windowsHide: true });
  assert.equal(out.status, 0, `${out.stdout}${out.stderr}`);
});

test('a multi-architecture build stays on the runner even when the remote builder is declared (the builder is the server\'s amd64)', () => {
  const workflows = rendered({ ...STACK, imageBuilder: 'remote', environments: [environment('prod/app', ['linux/amd64', 'linux/arm64'])] });
  assert.doesNotMatch(workflows['images']!, /STARCI_BUILDER|starci-remote/u);
  assert.doesNotMatch(workflows['ci']!, /STARCI_BUILDER/u);
});

test('the remote builder caches in the registry, never the GitHub Actions cache a daemon off the runner cannot reach (nivoos v0.0.23)', () => {
  const images = rendered({ ...STACK, imageBuilder: 'remote' })['images']!;
  assert.match(images, /CACHE_FROM: type=registry,ref=\$\{\{ steps\.names\.outputs\.repo \}\}:buildcache/u);
  assert.doesNotMatch(images, /type=gha/u);
  assert.match(rendered({ ...STACK })['images']!, /type=gha/u, 'the runner alone keeps the declared cache (gha by default)');
});

test('the declaration projects ci.imageBuilder: remote when declared, runner otherwise', () => {
  assert.equal(declaredStack({ ci: { imageBuilder: 'remote' } }).imageBuilder, 'remote');
  assert.equal(declaredStack({ ci: { imageBuilder: 'elsewhere' } }).imageBuilder, 'runner');
  assert.equal(declaredStack({}).imageBuilder, 'runner');
});

const ok = (stdout = ''): RunResult => ({ status: 0, stdout, stderr: '' });
const failed = (stderr: string): RunResult => ({ status: 1, stdout: '', stderr });

function fakeCtx(answers: (args: readonly string[]) => RunResult): { ctx: StackContext; calls: { args: readonly string[]; timeout: unknown }[] } {
  const calls: { args: readonly string[]; timeout: unknown }[] = [];
  const spawn = (command: string, args: readonly string[], options: { timeout?: unknown } = {}): RunResult => {
    assert.equal(command, 'docker');
    calls.push({ args, timeout: options.timeout });
    return answers(args);
  };
  return { ctx: { spawn, env: {} } as unknown as StackContext, calls }; // reason: ensureRemoteBuilder uses the spawn seam alone
}
const config = { repoRoot: '/repo' } as DeployConfig; // reason: ensureRemoteBuilder reads the repository root alone

test('stack build --builder-host builds through ssh://starci-build@<host>: an alias or host[:port], nothing else', () => {
  assert.equal(remoteBuilderEndpoint('sv-hk-1'), 'ssh://starci-build@sv-hk-1');
  assert.equal(remoteBuilderEndpoint('203.0.113.7:2222'), 'ssh://starci-build@203.0.113.7:2222');
  for (const bad of ['', 'user@host', 'host;id', '-oProxyCommand=x', 'host/path', 'ssh://host']) {
    assert.throws(() => remoteBuilderEndpoint(bad), (error: { code?: string }) => error.code === 'STACK_BUILD_BUILDER_HOST', bad);
  }
});

test('the dev builder is created when missing, re-created when it points elsewhere, kept when it is the same, and bootstrapped under a timeout', () => {
  const endpoint = 'ssh://starci-build@sv-hk-1';
  const missing = fakeCtx((args) => (args[1] === 'inspect' && args.length === 3 ? failed('no builder') : ok()));
  assert.equal(ensureRemoteBuilder(missing.ctx, config, endpoint), 'starci-remote');
  assert.deepEqual(missing.calls.map((call) => call.args.join(' ')), ['buildx inspect starci-remote', `buildx create --name starci-remote --driver remote ${endpoint}`, 'buildx inspect --bootstrap starci-remote']);
  assert.equal(missing.calls.at(-1)?.timeout, REMOTE_BUILDER.bootstrapSeconds * 1000);
  const elsewhere = fakeCtx((args) => (args[1] === 'inspect' && args.length === 3 ? ok('Name: starci-remote\nDriver: remote\nNodes:\nName: starci-remote0\nEndpoint: ssh://starci-build@other\n') : ok()));
  ensureRemoteBuilder(elsewhere.ctx, config, endpoint);
  assert.deepEqual(elsewhere.calls.map((call) => call.args[1]), ['inspect', 'rm', 'create', 'inspect']);
  const same = fakeCtx((args) => (args[1] === 'inspect' && args.length === 3 ? ok(`Name: starci-remote\nEndpoint: ${endpoint}\n`) : ok()));
  ensureRemoteBuilder(same.ctx, config, endpoint);
  assert.deepEqual(same.calls.map((call) => call.args[1]), ['inspect', 'inspect']);
});

test('an unreachable remote builder is a refusal that names the endpoint; nothing is built', () => {
  const endpoint = 'ssh://starci-build@sv-hk-1';
  const unreachable = fakeCtx((args) => (args.includes('--bootstrap') ? failed('ssh: connect to host sv-hk-1 port 22: Connection timed out') : args[1] === 'inspect' ? failed('no builder') : ok()));
  assert.throws(() => ensureRemoteBuilder(unreachable.ctx, config, endpoint), (error: { code?: string; message?: string }) => error.code === 'STACK_BUILD_REMOTE_UNREACHABLE' && String(error.message).includes(endpoint));
  const refusedCreate = fakeCtx((args) => (args[1] === 'create' ? failed('invalid endpoint') : args[1] === 'inspect' ? failed('no builder') : ok()));
  assert.throws(() => ensureRemoteBuilder(refusedCreate.ctx, config, endpoint), (error: { code?: string }) => error.code === 'STACK_BUILD_REMOTE_UNREACHABLE');
  assert.ok(!unreachable.calls.some((call) => call.args[1] === 'build'));
});

test('with ci.imageBuilder buildkit-host every image job on the own runner builds through BUILDKIT_HOST, with no fallback and no secret; a hosted run keeps its builder', () => {
  const own = { ...STACK, imageBuilder: 'buildkit-host' as const, runner: { use: 'self-hosted' as const, labels: ['nivo-build'] } };
  const workflows = rendered(own);
  const images: Doc = parseWorkflow(workflows['images']!);
  assert.doesNotMatch(workflows['images']!, /STARCI_BUILDER/u);
  const OWN = "runner.environment != 'github-hosted'";
  for (const id of ['image', 'image-sealed']) {
    assert.match(images.jobs[id]['runs-on'], /fromJSON\('\["self-hosted","linux","x64","nivo-build"\]'\)/);
    const steps: Doc[] = images.jobs[id].steps;
    const builder = stepIndex(steps, (step) => step.name === 'builder of the runner (BUILDKIT_HOST)');
    const hosted = stepIndex(steps, (step) => String(step.uses).startsWith('docker/setup-buildx-action@'));
    const build = stepIndex(steps, (step) => step.name === 'build and push the image');
    const cleanup = stepIndex(steps, (step) => step.name === 'remove the builder entry');
    assert.ok(builder >= 0 && builder < hosted && hosted < build && build < cleanup && cleanup === steps.length - 1, `${id}: builder, hosted builder, build, cleanup in order`);
    assert.equal(steps[builder].if, `\${{ ${OWN} }}`);
    assert.equal(steps[hosted].if, `\${{ !(${OWN}) }}`, `${id}: the runner's builder only on the hosted image (a pull request run)`);
    assert.equal(steps[cleanup].if, `\${{ always() && ${OWN} }}`);
    assert.match(steps[builder].run, /BUILDKIT_HOST is not set/);
    assert.doesNotMatch(`${steps[builder].run}
${steps[cleanup].run}`, /\|\| true/, 'no swallowed failure (HFS_BYPASS_MARKER)');
    assert.match(steps[cleanup].run, /^if docker buildx inspect starci-buildkit-host >\/dev\/null 2>&1; then docker buildx rm starci-buildkit-host; fi$/);
    assert.match(steps[builder].run, /docker buildx create --name starci-buildkit-host --driver remote --use "\$BUILDKIT_HOST"/);
  }
  const hostedOnly = parseWorkflow(rendered({ ...STACK, imageBuilder: 'buildkit-host' })['images']!) as Doc;
  assert.equal(hostedOnly.jobs.image.steps.some((step: Doc) => step.name === 'builder of the runner (BUILDKIT_HOST)'), false, 'the hosted image keeps its own builder');
  assert.equal(declaredStack({ ci: { imageBuilder: 'buildkit-host' } }).imageBuilder, 'buildkit-host');
});

// The self-hosted runners of one machine share a HOME. The remote-builder setup used to write ~/.ssh/starci-builder and every job's cleanup deleted it, so a job that
// finished took the key from a sibling still building (ssh with no identity, `context deadline exceeded`, three retries burnt). Per-job state only.
const remoteSteps = (): { setup: string; cleanup: string } => {
  const images: Doc = parseWorkflow(rendered({ ...STACK, imageBuilder: 'remote' })['images']!);
  const steps: Doc[] = images.jobs.image.steps;
  return { setup: String(steps.find((step) => step.id === 'builder').run), cleanup: String(steps.find((step) => step.name === 'remove the remote builder').run) };
};

test('the rendered remote-builder steps never write or delete a shared ~/.ssh file: the key lives in the job\'s own ssh-agent', () => {
  for (const text of [remoteSteps().setup, remoteSteps().cleanup, rendered({ ...STACK, imageBuilder: 'remote' })['images']!]) {
    assert.doesNotMatch(text, /~\/\.ssh|\$HOME|IdentityFile|IdentitiesOnly/u, 'nothing under the shared HOME');
    assert.doesNotMatch(text, /rm -f [^\n]*starci-builder/u);
  }
  const { setup, cleanup } = remoteSteps();
  assert.match(setup, /ssh-add -/u, 'the key is loaded into the agent from stdin');
  assert.doesNotMatch(setup, /BUILDER_KEY" >/u, 'the key is never redirected into a file');
  assert.match(setup, /SSH_AUTH_SOCK=.*SSH_AGENT_PID=.*BUILDX_BUILDER=/u);
  assert.match(setup, /UserKnownHostsFile %s/u, 'known_hosts is the job\'s own file');
  assert.match(cleanup, /ssh-agent -k/u);
  for (const line of cleanup.split('\n').filter((l) => /^rm\b/u.test(l))) assert.match(line, /^rm -rf "\$RUNNER_TEMP\/starci-builder-ssh"$/u, 'cleanup removes only the job\'s own directory');
  assert.doesNotMatch(cleanup, /buildx rm starci-remote\b(?!-)/u);
});

test('two jobs on one HOME: the setup and cleanup of one leave the credentials and the builder of the other intact (shell-level simulation)', async (t) => {
  const has = (tool: string): boolean => { const probe = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8', windowsHide: true }); return !probe.error && probe.status === 0; };
  if (!has('bash') || !has('ssh-agent') || !has('ssh-add') || !has('ssh-keygen')) return t.skip('bash with ssh-agent is not installed here');
  // A Unix socket's path holds about 100 characters and ssh-agent puts its socket under HOME, so the shell of a step gets HOME relative to the folder it runs in:
  // however deep the temporary folder of the machine is, the path stays short. The folder is deep here on purpose, so that an absolute HOME fails everywhere.
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'two-'));
  const root = path.join(top, 'deep'.repeat(20));
  const posix = (file: string): string => file.replace(/\\/gu, '/');
  const home = path.join(root, 'h');
  const stub = path.join(root, 'stub');
  const state = path.join(root, 'builders');
  for (const dir of [home, stub, state]) fs.mkdirSync(dir, { recursive: true });
  // A docker that only keeps the names of the builders it was told to create, as buildx does in the shared HOME.
  fs.writeFileSync(path.join(stub, 'docker'), [
    '#!/bin/bash',
    'if [[ "$2" == inspect && "${3:-}" == --bootstrap ]]; then [[ -e "$STATE/$BUILDX_BUILDER" ]]; exit; fi',
    'case "$2" in inspect) [[ -e "$STATE/$3" ]];; create) : > "$STATE/$4";; rm) rm -f "$STATE/$3";; *) exit 1;; esac',
  ].join('\n') + '\n', { mode: 0o755 });
  const keyFile = path.join(root, 'key');
  assert.equal(spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', keyFile], { windowsHide: true }).status, 0);
  const key = fs.readFileSync(keyFile, 'utf8');
  const { setup, cleanup } = remoteSteps();
  const job = (name: string) => {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'temp'), { recursive: true });
    for (const file of ['env', 'output', 'path']) fs.writeFileSync(path.join(dir, file), '');
    const base = { ...process.env, PATH: `${posix(stub)}:${process.env['PATH']}`, STATE: posix(state), RUNNER_TEMP: posix(path.join(dir, 'temp')), RUNNER_NAME: `runner ${name}`,
      GITHUB_ENV: posix(path.join(dir, 'env')), GITHUB_OUTPUT: posix(path.join(dir, 'output')), GITHUB_PATH: posix(path.join(dir, 'path')) } as NodeJS.ProcessEnv;
    delete base['SSH_AUTH_SOCK']; delete base['SSH_AGENT_PID'];
    const run = (script: string, extra: NodeJS.ProcessEnv = {}) => new Promise<{ status: number | null; said: string }>((resolve, reject) => {
      const child = spawn('bash', ['-e', '-c', `export HOME=${path.basename(home)}\n${script}`], { cwd: root, env: { ...base, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let said = '';
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { said += text; });
      // `exit`, not `close`: the agent a setup starts lives on and may hold the pipes open.
      child.on('error', reject).on('exit', (status) => resolve({ status, said }));
    });
    // The runner exports a step's GITHUB_ENV lines to the later steps of the same job.
    const later = (): NodeJS.ProcessEnv => Object.fromEntries(fs.readFileSync(path.join(dir, 'env'), 'utf8').split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    return { dir, setup: () => run(setup, { BUILDER_KEY: key, BUILDER_HOST: 'builder.invalid:2222', BUILDER_KNOWN_HOSTS: 'builder.invalid ssh-ed25519 AAAA' }), cleanup: () => run(cleanup, later()), later, run, output: () => fs.readFileSync(path.join(dir, 'output'), 'utf8') };
  };
  const [a, b, c] = [job('a'), job('b'), job('c')] as const;
  // A red run leaves no agent behind either.
  t.after(async () => { await Promise.all([a, b, c].filter((j) => fs.existsSync(path.join(j.dir, 'temp', REMOTE_BUILDER.stateDir))).map((j) => j.cleanup())); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const isSetUp = async (j: ReturnType<typeof job>): Promise<void> => { const out = await j.setup(); assert.equal(out.status, 0, out.said); assert.match(j.output(), /remote=true/u, out.said); };
  await Promise.all([isSetUp(a), isSetUp(b)]);
  const agentOf = async (j: ReturnType<typeof job>): Promise<number | null> => (await j.run('ssh-add -l', j.later())).status;
  assert.equal(await agentOf(b), 0, 'job b holds its key in its own agent');
  const [cleaned] = await Promise.all([a.cleanup(), isSetUp(c)]);
  assert.equal(cleaned.status, 0, cleaned.said);
  // A has gone while C was being set up; B and C are untouched: the agent still has the key, its files and its builder exist, and nothing was ever written under the shared HOME.
  assert.equal(new Set([a, b, c].map((j) => j.later()['SSH_AGENT_PID'])).size, 3, 'one agent per job');
  assert.equal(fs.existsSync(path.join(a.dir, 'temp', REMOTE_BUILDER.stateDir)), false, 'job a removed its own state');
  assert.equal(fs.existsSync(path.join(b.dir, 'temp', REMOTE_BUILDER.stateDir, 'config')), true, 'job b keeps its ssh config');
  for (const j of [b, c]) assert.equal(await agentOf(j), 0, 'jobs b and c still hold their keys after job a finished');
  assert.deepEqual(fs.readdirSync(state).toSorted(), ['starci-remote-runner-b', 'starci-remote-runner-c'], 'only the builders of jobs b and c are left');
  // A recent OpenSSH keeps each agent's own socket under ~/.ssh/agent (a unique name, removed by the `ssh-agent -k` of its job); no key, config or known_hosts is ever written there.
  const homeFiles = (): string[] => fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory() && !entry.isSocket() && !/^s\..*\.agent\./u.test(entry.name)).map((entry) => entry.name);
  assert.deepEqual(homeFiles(), [], 'no file under the shared HOME: no key, no config, no known_hosts');
  for (const out of await Promise.all([b.cleanup(), c.cleanup()])) assert.equal(out.status, 0, out.said);
  assert.deepEqual(fs.readdirSync(state), []);
  assert.deepEqual(homeFiles(), []);
});
