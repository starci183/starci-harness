// The image rules of an app (scripts/hfs/rules/stack/docker.mts over scripts/lib/dockerfile.mts): `docker-build-context` HFS_DOCKER_BUILD_CONTEXT, `docker-stages`
// HFS_DOCKER_STAGES, `docker-entry` HFS_DOCKER_ENTRY, `docker-base-pin` HFS_DOCKER_BASE_PIN and `docker-secrets` HFS_DOCKER_SECRETS. The clean app of
// test/helpers/hfs-cli-fixture.mts holds the Dockerfile each declared app's template renders (the passing base); each violating
// case changes one fact of one Dockerfile.
// This file: the clean apps, the slot, `docker-build-context` and `docker-stages`; `docker-entry` is hfs-docker-entry-rules, `docker-base-pin` and `docker-secrets` hfs-docker-pin-rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { byCodeUnit } from '../../lib/list.mjs';
import { checkTargets, renderTargets } from '../../../../managed/index.mjs';
import { newImages } from '../../../../scaffold/image.mjs';
import { APP, PRESETS } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import { cleanupDockerRuleFixtures } from '../../../../test/helpers/hfs-hfs-docker-rules-fixture.mjs';
import { BE, FE, MIXED, at, checked, edit, judged, only, put, repoOf, replace } from '../../../../test/helpers/hfs-docker-rule-cases.mjs';

test.after(cleanupDockerRuleFixtures);
const CODES = ['HFS_DOCKER_BUILD_CONTEXT', 'HFS_DOCKER_STAGES', 'HFS_DOCKER_ENTRY', 'HFS_DOCKER_BASE_PIN', 'HFS_DOCKER_SECRETS'];

test('the clean app, one api and one Next app, is clean to every docker rule and holds its managed .dockerignore and images workflow', () => {
  const result = checked(repoOf(APP));
  for (const code of CODES) assert.deepEqual(only(result, code), [], code);
  assert.deepEqual(result.findings.filter((f) => ['HFS_SLOT_REQUIRED_MISSING', 'HFS_MANAGED_FILE_DRIFT'].includes(f.code)), []);
});

test('every kind of be app and several fe apps are clean: api, worker, cli and two Next apps', () => {
  const result = checked(repoOf(MIXED));
  for (const code of CODES) assert.deepEqual(only(result, code), [], code);
});

// ------------------------------------------------------------------------------------------------ the slot: one Dockerfile per app

test('repo.app-image: an app without its Dockerfile is refused, and so is a Dockerfile outside apps/<app>/', () => {
  const missing = checked(repoOf(APP, (dir) => fs.rmSync(at(dir, BE))));
  assert.ok(missing.findings.some((f) => f.code === 'HFS_SLOT_REQUIRED_MISSING' && f.path === BE));
  const outside = checked(repoOf(APP, (dir) => put(dir, 'be/Dockerfile', 'FROM scratch\n')));
  assert.ok(outside.findings.some((f) => f.path === 'be/Dockerfile'), JSON.stringify(outside.findings.map((f) => [f.code, f.path])));
  const stray = checked(repoOf(APP, (dir) => put(dir, 'fe/apps/web/src/Dockerfile', 'FROM scratch\n')));
  assert.ok(stray.findings.some((f) => f.path === 'fe/apps/web/src/Dockerfile'));
});

test('the managed .dockerignore and images workflow are required at the app root and judged for drift', () => {
  const bare = checked(repoOf(APP, (dir) => { fs.rmSync(at(dir, '.dockerignore')); fs.rmSync(at(dir, '.github/workflows/images.yml')); }));
  for (const file of ['.dockerignore', '.github/workflows/images.yml']) assert.ok(bare.findings.some((f) => f.code === 'HFS_SLOT_REQUIRED_MISSING' && f.path === file), file);
  const statusOf = (dir: string, file: string) => checkTargets(dir, renderTargets(APP, PRESETS)).find((item) => item.path === file)?.status;
  assert.equal(statusOf(repoOf(APP), '.dockerignore'), 'ok');
  assert.equal(statusOf(repoOf(APP, edit('.dockerignore', (text) => text.replace('.starcistacks\n', ''))), '.dockerignore'), 'drift');
  assert.equal(statusOf(repoOf(APP, edit('.github/workflows/images.yml', replace('--provenance=mode=max', '--provenance=false'))), '.github/workflows/images.yml'), 'drift');
});

const EDITED = ['# the app edited this file', 'FROM scratch', ''].join('\n');
test('add image restores a missing Next Dockerfile without replacing the API or the other frontend', () => {
  const dir = repoOf(MIXED, root => {
    fs.rmSync(at(root, 'fe/apps/app/Dockerfile'));
    put(root, 'fe/apps/landing/Dockerfile', EDITED);
  });
  const api = fs.readFileSync(at(dir, 'be/apps/core/Dockerfile'), 'utf8');
  assert.deepEqual(newImages({ repoRoot: dir }), ['fe/apps/app/Dockerfile']);
  assert.equal(fs.readFileSync(at(dir, 'be/apps/core/Dockerfile'), 'utf8'), api);
  assert.equal(fs.readFileSync(at(dir, 'fe/apps/landing/Dockerfile'), 'utf8'), EDITED);
  assert.deepEqual(newImages({ repoRoot: dir }), []);
});

test('starci app add image writes the Dockerfile of every declared back-end app that has none and never overwrites one', () => {
  const dir = repoOf(MIXED, (root) => { fs.rmSync(at(root, 'be/apps/jobs/Dockerfile')); put(root, 'be/apps/cli/Dockerfile', EDITED); });
  assert.deepEqual(newImages({ repoRoot: dir }).sort(byCodeUnit), ['be/apps/jobs/Dockerfile']);
  assert.equal(fs.readFileSync(at(dir, 'be/apps/cli/Dockerfile'), 'utf8'), EDITED);
  assert.deepEqual(newImages({ repoRoot: dir }), []);
  const result = checked(dir);
  for (const file of ['be/apps/jobs/Dockerfile']) assert.deepEqual(result.findings.filter((f) => f.path === file), [], file);
});

// ------------------------------------------------------------------------------------------------ `docker-build-context` HFS_DOCKER_BUILD_CONTEXT

test('HFS_DOCKER_BUILD_CONTEXT: a header with another path, a context other than the root, or no command is refused', () => {
  const wrong = judged('HFS_DOCKER_BUILD_CONTEXT', BE, replace('docker build -f be/apps/core/Dockerfile', 'docker build -f be/apps/other/Dockerfile'));
  assert.deepEqual(wrong.map((f) => f.path), [BE]);
  assert.match(wrong[0]!.message!, /docker build -f be\/apps\/core\/Dockerfile/);
  assert.equal(judged('HFS_DOCKER_BUILD_CONTEXT', BE, replace('-t demo/core:<tag> .', '-t demo/core:<tag> be')).length, 1);
  assert.equal(judged('HFS_DOCKER_BUILD_CONTEXT', FE, (text) => text.split('\n').filter((line) => !line.includes('docker build')).join('\n')).length, 1);
});

test('HFS_DOCKER_BUILD_CONTEXT: a COPY source that leaves the context is refused; a COPY --from stage is clean', () => {
  const up = judged('HFS_DOCKER_BUILD_CONTEXT', BE, replace('COPY be/src be/src', 'COPY ../shared shared'));
  assert.equal(up.length, 1);
  assert.equal(up[0]!.source, '../shared');
  assert.equal(judged('HFS_DOCKER_BUILD_CONTEXT', BE, replace('COPY be/src be/src', 'COPY /etc/hosts hosts')).length, 1);
  assert.deepEqual(judged('HFS_DOCKER_BUILD_CONTEXT', BE, replace('COPY be/src be/src', 'COPY be/src be/src\nCOPY --from=manifests /app/package.json ./copy.json')), []);
});

// ------------------------------------------------------------------------------------------------ `docker-stages` HFS_DOCKER_STAGES

test('HFS_DOCKER_STAGES: a single-stage Dockerfile, or one whose last stage is not runtime, is refused', () => {
  const single = judged('HFS_DOCKER_STAGES', BE, (text) => text.slice(0, text.indexOf('FROM', text.indexOf('AS build'))));
  assert.ok(single.some((f) => /multi-stage/.test(f.message!)));
  assert.equal(judged('HFS_DOCKER_STAGES', BE, replace('AS runtime', 'AS final')).filter((f) => /multi-stage/.test(f.message!)).length, 1);
});

test('HFS_DOCKER_STAGES: a runtime that is root, that builds, or a stage that runs npm install is refused', () => {
  const root = judged('HFS_DOCKER_STAGES', BE, replace('USER node\n', ''));
  assert.equal(root.length, 1);
  assert.equal(root[0]!.user, 'root');
  assert.equal(judged('HFS_DOCKER_STAGES', BE, replace('USER node\n', 'USER root\n')).length, 1);
  const builds = judged('HFS_DOCKER_STAGES', BE, replace('COPY --from=build /app/be/dist be/dist', 'RUN npm run build:be\nCOPY --from=build /app/be/dist be/dist'));
  assert.equal(builds.length, 1);
  assert.match(builds[0]!.message!, /runs the build/);
  assert.equal(judged('HFS_DOCKER_STAGES', BE, replace('RUN npm ci --ignore-scripts\n', 'RUN npm install\n')).length, 1);
  const globalInstall = judged('HFS_DOCKER_STAGES', BE, replace('RUN npm ci --ignore-scripts\n', 'RUN npm install -g turbo && npm ci --ignore-scripts\n'));
  assert.equal(globalInstall.length, 1);
  assert.match(globalInstall[0]!.message!, /runs `npm install`/);
});

test('HFS_DOCKER_STAGES: a back-end runtime installs --omit=dev --ignore-scripts and a front-end runtime installs nothing', () => {
  assert.equal(judged('HFS_DOCKER_STAGES', BE, replace('npm ci --omit=dev --ignore-scripts', 'npm ci --ignore-scripts')).length, 1);
  assert.equal(judged('HFS_DOCKER_STAGES', BE, replace('npm ci --omit=dev --ignore-scripts', 'npm ci --omit=dev')).length, 1);
  const fe = judged('HFS_DOCKER_STAGES', FE, replace('USER node', 'RUN npm ci --omit=dev --ignore-scripts\nUSER node'));
  assert.equal(fe.length, 1);
  assert.match(fe[0]!.message!, /installs nothing/);
});
