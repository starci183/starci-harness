// The image jobs of images.yml (after NIVO v0.0.29 ran 13 image jobs at once against the remote BuildKit and four failed on transient errors):
// `ci.imageMaxParallel` caps the matrix (default 4, fail-fast false, a positive integer), and a TRANSIENT failure of the install, the key, the registry calls or the
// build is retried (at most two more attempts, 30 s then 60 s) by generated bash; a real failure fails at the first attempt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { renderTargets } from './index.mjs';
import { DEFAULT_IMAGE_MAX_PARALLEL, NPM_FETCH_ENV, RETRY_DELAYS_SECONDS, TRANSIENT_FAILURE_PATTERNS, declaredStack } from './stack-images.mjs';
import type { DeclaredStack } from './stack-images.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { supplyChainFindings } from '../runtime/scripts/hfs/rules/ci/supply-chain.mjs';
import { releaseProvenanceFindings } from '../runtime/scripts/hfs/rules/ci/release-provenance.mjs';
import { validateAgainstSchema } from '../runtime/scripts/lib/json-schema.mjs';
import { APP, PRESETS } from '../test/helpers/hfs-cli-fixture.mjs';

// reason: a workflow document is parsed-YAML-shaped data the cases read freely.
type Doc = any;
// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const environment = (name: string, platforms = ['linux/amd64']) => ({ name, auto: true, approval: 'none' as const, platforms });
const STACK: DeclaredStack = {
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

const schema = parseYaml(fs.readFileSync(new URL('../runtime/modules/schemas/application-stacks.schema.yaml', import.meta.url), 'utf8'));
const judgeCi = (value: unknown) => validateAgainstSchema(value, { $ref: '#/$defs/ciDeclaration', $defs: schema.$defs });
const BUILD = 'build and push the image';

test('ci.imageMaxParallel defaults to 4 and caps every image matrix, fail-fast stays false', () => {
  assert.equal(DEFAULT_IMAGE_MAX_PARALLEL, 4);
  const images: Doc = parseWorkflow(rendered(STACK)['images']!);
  for (const id of ['image', 'image-sealed']) {
    assert.equal(images.jobs[id].strategy['max-parallel'], 4, id);
    assert.equal(images.jobs[id].strategy['fail-fast'], false, `${id}: one failure cancels no other image`);
  }
  assert.equal(parseWorkflow(rendered({ ...STACK, imageMaxParallel: 2 })['images']!).jobs.image.strategy['max-parallel'], 2, 'the declared value');
  assert.match(rendered(STACK)['images']!, / {6}fail-fast: false\n {6}max-parallel: 4\n/u);
});

test('the other workflows open no builder connection through a matrix: image-verify is one job, the chart job pushes charts', () => {
  const verify = parseWorkflow(rendered({ ...STACK })['image-verify']!);
  assert.equal(verify.jobs['image-verify']?.strategy, undefined, 'one image at random, on the runner builder: no matrix to cap');
});

test('the declaration projects ci.imageMaxParallel: a positive integer, else the default; the stacks schema refuses the rest', () => {
  assert.equal(declaredStack({ ci: { imageMaxParallel: 6 } }).imageMaxParallel, 6);
  assert.equal(declaredStack({ ci: {} }).imageMaxParallel, 4);
  assert.equal(declaredStack({}).imageMaxParallel, 4);
  for (const bad of [0, -1, 2.5, '4', true, null]) assert.equal(declaredStack({ ci: { imageMaxParallel: bad } }).imageMaxParallel, 4, `${String(bad)} renders the default`);
  for (const good of [1, 4, 13]) assert.deepEqual(judgeCi({ imageMaxParallel: good }), [], String(good));
  for (const bad of [0, -3, 2.5, '4', true, null]) assert.notDeepEqual(judgeCi({ imageMaxParallel: bad }), [], `${JSON.stringify(bad)} is refused`);
});

test('the image job sets npm fetch retries and the supply-chain and release-provenance rules accept the bash build', (t) => {
  const text = rendered(STACK)['images']!;
  const images: Doc = parseWorkflow(text);
  assert.deepEqual(images.jobs.image.env, NPM_FETCH_ENV);
  assert.equal(NPM_FETCH_ENV['npm_config_fetch_retries'], '5');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-image-retry-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'images.yml'), text);
  const files = ['.github/workflows/images.yml'];
  assert.deepEqual(supplyChainFindings({ repoRoot: dir, files, repo: { kind: 'app' }, isRoot: true } as never).filter((finding: Doc) => finding.code === 'HFS_SBOM_MISSING'), []);
  assert.deepEqual(releaseProvenanceFindings({ repoRoot: dir, files, repo: { kind: 'app', profile: 'app' }, isRoot: true, env: {} }), []);
  // A release name built (not retagged) is still refused in the bash build.
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'images.yml'), text.replace('tags=(--tag "$REPO:sha-$GITHUB_SHA")', 'tags=(--tag "$REPO:sha-$GITHUB_SHA" --tag "$REPO:$GITHUB_REF_NAME")'));
  assert.deepEqual(releaseProvenanceFindings({ repoRoot: dir, files, repo: { kind: 'app', profile: 'app' }, isRoot: true, env: {} }).map((finding: Doc) => finding.code), ['HFS_RELEASE_TAG_MISMATCH']);
});

const hasBash = spawnSync('bash', ['-c', 'true'], { windowsHide: true }).status === 0;

interface Outcome { status: number | null; out: string; sleeps: string[]; calls: number }

/** Runs the `run` script of a generated step in bash, in a scratch folder, with `fake` (shell functions that stand for npm, docker, sleep) defined first. */
function runStep(script: string, fake: string, env: Record<string, string> = {}): Outcome {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-image-retry-run-'));
  try {
    const prelude = [
      'sleep() { echo "$1" >> sleeps; }',
      'tick() { n=$(cat calls 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > calls; }',
      fake,
    ].join('\n');
    const run = spawnSync('bash', ['-c', `${prelude}\n${script}`], { cwd: dir, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env, RUNNER_TEMP: '.' } });
    const read = (name: string) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8').trim() : '');
    return { status: run.status, out: `${run.stdout}${run.stderr}`, sleeps: read('sleeps').split('\n').filter(Boolean), calls: Number(read('calls') || 0) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A fake command that fails with `message` on the attempts in `failing` (1-based; `all` for every attempt) and succeeds otherwise. */
const fakeCommand = (name: string, message: string, failing: number[] | 'all'): string => {
  const say = `printf '%s\\n' '${message.replaceAll("'", `'\\''`)}' >&2; return 1`;
  return failing === 'all' ? `${name}() { tick; ${say}; }` : `${name}() { tick; case " ${failing.join(' ')} " in *" $(cat calls) "*) ${say};; esac; echo "$*"; }`;
};

const installScript = (): string => {
  const images: Doc = parseWorkflow(rendered(STACK)['images']!);
  return images.jobs.image.steps.find((step: Doc) => step.name === 'install the app').run as string;
};

const SAMPLES: Record<string, string> = {
  ECONNRESET: 'npm error code ECONNRESET', ETIMEDOUT: 'npm error code ETIMEDOUT', EAI_AGAIN: 'getaddrinfo EAI_AGAIN registry.npmjs.org', 'socket hang up': 'npm error network socket hang up',
  'Connection reset by peer': 'read: Connection reset by peer', 'Connection timed out': 'port 22: Connection timed out', 'context deadline exceeded': 'ERROR: context deadline exceeded',
  'error reading server preface': 'error reading server preface: EOF', 'failed to list workers': 'ERROR: failed to list workers: Unavailable', 'ssh: connect to host': 'ssh: connect to host h port 22: No route',
  kex_exchange_identification: 'kex_exchange_identification: read: Connection reset', 'Connection refused': 'dial tcp: Connection refused', 'Connection closed by': 'Connection closed by 10.0.0.1 port 22',
  'HTTP status: 50[234]': 'received unexpected HTTP status: 503', '50[234] (Bad Gateway|Service Unavailable|Gateway Time-?out)': 'error: 502 Bad Gateway', toomanyrequests: 'toomanyrequests: too many failed login attempts',
  '429 Too Many Requests': 'error: 429 Too Many Requests',
};
const REAL = ['error TS2322: Type string is not assignable to type number', '1 failing', 'Dockerfile:12 COPY failed: file not found in build context', 'ERROR: failed to solve: process "/bin/sh -c npm run build" did not complete successfully: exit code: 1', 'npm error code E404'];

test('every transient pattern has a sample, and the list is the whole sample set', () => {
  assert.deepEqual(Object.keys(SAMPLES).sort(), [...TRANSIENT_FAILURE_PATTERNS].sort());
  assert.deepEqual([...RETRY_DELAYS_SECONDS], [30, 60]);
});

test('a transient failure of npm ci retries after 30 s and then passes, naming the attempt and the matched pattern', { skip: !hasBash && 'bash is not installed here' }, () => {
  const outcome = runStep(installScript(), fakeCommand('npm', 'npm error code ECONNRESET', [1]));
  assert.equal(outcome.status, 0, outcome.out);
  assert.equal(outcome.calls, 2);
  assert.deepEqual(outcome.sleeps, ['30']);
  assert.match(outcome.out, /::warning::npm ci: attempt 1 of 3 failed on a transient failure \(ECONNRESET\), waiting 30 s before attempt 2/u);
});

test('each transient pattern retries; each real failure fails at the first attempt, no retry', { skip: !hasBash && 'bash is not installed here' }, () => {
  for (const [pattern, sample] of Object.entries(SAMPLES)) {
    const outcome = runStep(installScript(), fakeCommand('npm', sample, [1]));
    assert.equal(outcome.status, 0, `${pattern}: ${outcome.out}`);
    assert.equal(outcome.calls, 2, pattern);
  }
  for (const sample of REAL) {
    const outcome = runStep(installScript(), fakeCommand('npm', sample, 'all'));
    assert.notEqual(outcome.status, 0, sample);
    assert.equal(outcome.calls, 1, `${sample}: not retried`);
    assert.deepEqual(outcome.sleeps, []);
    assert.doesNotMatch(outcome.out, /::warning::/u);
  }
});

test('the attempt cap holds: two retries (30 s, 60 s), three attempts, then the step fails', { skip: !hasBash && 'bash is not installed here' }, () => {
  const outcome = runStep(installScript(), fakeCommand('npm', 'npm error code ETIMEDOUT', 'all'));
  assert.notEqual(outcome.status, 0);
  assert.equal(outcome.calls, 3);
  assert.deepEqual(outcome.sleeps, ['30', '60']);
  assert.match(outcome.out, /::warning::npm ci: attempt 2 of 3 failed on a transient failure \(ETIMEDOUT\), waiting 60 s before attempt 3/u);
  assert.match(outcome.out, /::error::npm ci failed on a transient failure \(ETIMEDOUT\) in all 3 attempts/u);
  const third = runStep(installScript(), fakeCommand('npm', 'npm error code ETIMEDOUT', [1, 2]));
  assert.equal(third.status, 0, 'the third attempt may pass');
  assert.equal(third.calls, 3);
});

test('the build step retries a builder connection failure with the same flags, and fails a Dockerfile error at once', { skip: !hasBash && 'bash is not installed here' }, () => {
  const images: Doc = parseWorkflow(rendered({ ...STACK, imageCache: 'registry' })['images']!);
  const build = images.jobs.image.steps.find((step: Doc) => step.name === BUILD);
  const env = { DOCKERFILE: 'apps/core/Dockerfile', BUILD_ARGS: 'A=1\nB=2', PUSH: 'true', REPO: 'ghcr.io/o/core', IN_TAG: 'ghcr.io/o/core:in-abc', LABEL: 'org.starci.source-key=abc', CACHE_FROM: 'type=registry,ref=r:buildcache', CACHE_TO: 'type=registry,ref=r:buildcache,mode=max', GITHUB_SHA: 'deadbeef' };
  const flaky = runStep(build.run, fakeCommand('docker', 'ERROR: failed to list workers: Unavailable', [1]), env);
  assert.equal(flaky.status, 0, flaky.out);
  assert.equal(flaky.calls, 2);
  assert.deepEqual(flaky.sleeps, ['30']);
  const printed = flaky.out.split('\n').filter((line) => line.startsWith('buildx build'));
  assert.equal(printed.length, 1, 'the successful attempt printed its arguments');
  for (const part of ['--file apps/core/Dockerfile', '--platform linux/amd64', '--sbom=true', '--provenance=mode=max', '--tag ghcr.io/o/core:sha-deadbeef', '--tag ghcr.io/o/core:in-abc', '--build-arg A=1', '--build-arg B=2', '--label org.starci.source-key=abc', '--push', '--cache-from type=registry,ref=r:buildcache', '--cache-to type=registry,ref=r:buildcache,mode=max']) assert.ok(printed[0]!.includes(part), part);
  const broken = runStep(build.run, fakeCommand('docker', 'ERROR: failed to solve: process "/bin/sh -c npm run build" did not complete successfully: exit code: 2', 'all'), env);
  assert.notEqual(broken.status, 0);
  assert.equal(broken.calls, 1);
  assert.deepEqual(broken.sleeps, []);
  const notPushed = runStep(build.run, fakeCommand('docker', '', []), { ...env, PUSH: 'false', IN_TAG: '', LABEL: '', CACHE_TO: '' });
  assert.equal(notPushed.status, 0);
  assert.doesNotMatch(notPushed.out, /--push|--label|--cache-to|:in-/u, 'a pull request run pushes nothing and writes no source tag');
});

test('a Dockerfile that declares APP_COMMIT is built with the commit, before the values of the app; any other is built as it was', { skip: !hasBash && 'bash is not installed here' }, () => {
  const images: Doc = parseWorkflow(rendered(STACK)['images']!);
  const steps: Doc[] = images.jobs.image.steps;
  const build = steps.find((step: Doc) => step.name === BUILD)!;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'app-commit-'));
  try {
    const built = (dockerfile: string, args = ''): string => {
      const file = path.join(folder, 'Dockerfile');
      fs.writeFileSync(file, dockerfile);
      const run = runStep(build.run, fakeCommand('docker', '', []), { DOCKERFILE: file.replaceAll('\\', '/'), BUILD_ARGS: args, PUSH: 'false', REPO: 'r', IN_TAG: '', LABEL: '', CACHE_FROM: '', CACHE_TO: '', GITHUB_SHA: 'deadbeef' });
      assert.equal(run.status, 0, run.out);
      return run.out;
    };
    for (const line of ['ARG APP_COMMIT', 'ARG APP_COMMIT=""', 'ARG APP_COMMIT=unknown']) assert.match(built(`FROM scratch\n${line}\nENV APP_COMMIT=$APP_COMMIT\n`), /--build-arg APP_COMMIT=deadbeef/u, line);
    assert.match(built('FROM scratch\nARG APP_COMMIT\n', 'APP_COMMIT=own'), /--build-arg APP_COMMIT=deadbeef --build-arg APP_COMMIT=own/u, 'the value the app declares is the last one');
    for (const line of ['', 'ARG NEXT_PUBLIC_APP_COMMIT', 'ARG APP_COMMITTER', '# ARG APP_COMMIT']) assert.doesNotMatch(built(`FROM scratch\n${line}\n`), /APP_COMMIT=/u, line);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  const key = steps.find((step: Doc) => step.id === 'key')!;
  assert.doesNotMatch(key.run, /APP_COMMIT/u, 'the commit is no part of the source key');
});

test('each image logs what happened to it: reused <digest> (fingerprint match) and retagged, or rebuilt', { skip: !hasBash && 'bash is not installed here' }, () => {
  const images: Doc = parseWorkflow(rendered(STACK)['images']!);
  const reuse = images.jobs.image.steps.find((step: Doc) => step.name === 'reuse the build of this source');
  const digest = `sha256:${'a'.repeat(64)}`;
  const env = { KEY: 'k1', REPO: 'ghcr.io/o/core', GITHUB_SHA: 'deadbeef', GITHUB_OUTPUT: 'out', GITHUB_STEP_SUMMARY: 'summary' };
  // The registry holds in-k1: the lookup answers its digest, and the commit name is a retag of it (imagetools create), never a build.
  const held = `docker() { tick; if [[ "$3" == inspect ]]; then echo '{"digest":"${digest}"}'; else echo "$*"; fi; }\njq() { sed -E 's/.*"digest":"([^"]+)".*/\\1/'; }`;
  const hit = runStep(reuse.run, held, env);
  assert.equal(hit.status, 0, hit.out);
  assert.match(hit.out, new RegExp(`ghcr\\.io/o/core: reused ${digest} \\(fingerprint match: source k1\\), not rebuilt`, 'u'));
  assert.match(hit.out, new RegExp(`buildx imagetools create --tag ghcr\\.io/o/core:sha-deadbeef ghcr\\.io/o/core@${digest}`, 'u'), 'the release name lands on the digest already built');
  const missing = runStep(reuse.run, `docker() { tick; echo 'ERROR: not found' >&2; return 1; }\njq() { cat; }`, env);
  assert.equal(missing.status, 0, missing.out);
  assert.match(missing.out, /ghcr\.io\/o\/core: rebuilt \(no build of the source k1 yet\)/u);
  const build = images.jobs.image.steps.find((step: Doc) => step.name === BUILD);
  const unkeyed = runStep(build.run, fakeCommand('docker', '', []), { DOCKERFILE: 'apps/core/Dockerfile', BUILD_ARGS: '', PUSH: 'false', REPO: 'ghcr.io/o/core', IN_TAG: '', LABEL: '', CACHE_FROM: '', CACHE_TO: '', GITHUB_SHA: 'deadbeef', LOOKED_UP: 'skipped' });
  assert.equal(unkeyed.status, 0, unkeyed.out);
  assert.match(unkeyed.out, /ghcr\.io\/o\/core: rebuilt \(no fingerprint lookup/u, 'a build the reuse step never looked up for says so too');
});
