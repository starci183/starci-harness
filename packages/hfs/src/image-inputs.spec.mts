// proves: HFS_IMAGE_INPUT_MISSING
// image-inputs.spec.mts - `image-input-missing` (scripts/hfs/rules/image-inputs.mts): the COPY set of an image covers what its build reads. A Dockerfile that leaves out a workspace its
// build needs (a dependency, a turbo filter, an import), a file a script or a tsconfig reads, turbo.json or a canon root input is refused with the file named; the
// complete set passes; a file the .dockerignore leaves out on purpose (a test, an excluded entry's fixture) is never asked for.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageInputFindings, isDockerfile } from '../runtime/scripts/hfs/rules/image-inputs.mjs';
import { loadTypescript } from '../runtime/scripts/lib/package-at.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const RULES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'scripts', 'hfs', 'rules');
const BASE = 'node:22.20.0-alpine3.22@sha256:dbcedd8aeab47fbc0f4dd4bffa55b7c3c729a707875968d467aaaea42d6225af';
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A monorepo: the app workspace `apps/web` imports the library `packages/lib` (declared), its own `./util` and its tsconfig extends the root one. */
const SOURCES: Record<string, string> = {
  'package.json': json({ name: 'demo', private: true, workspaces: ['apps/*', 'packages/*'], scripts: { 'build:all': 'npm run gen && turbo run build', gen: 'node scripts/gen.mjs' } }),
  'package-lock.json': json({ name: 'demo', lockfileVersion: 3 }),
  'turbo.json': json({ tasks: { build: { dependsOn: ['^build'] } } }),
  'hfs.json': json({ hfs: 3, kind: 'app', project: 'demo' }),
  'statics/brand/logo.svg': '<svg/>\n',
  'scripts/gen.mjs': 'export {};\n',
  'tsconfig.base.json': json({ compilerOptions: { strict: true } }),
  '.dockerignore': '**/*.spec.ts\nnode_modules\n',
  'packages/lib/package.json': json({ name: '@demo/lib', private: true, scripts: { build: 'tsc -p tsconfig.json' } }),
  'packages/lib/tsconfig.json': json({ extends: '../../tsconfig.base.json' }),
  'packages/lib/src/index.ts': 'export const one = 1;\n',
  'packages/lib/src/index.spec.ts': "import { one } from './index';\nimport '../../../fixtures/never-copied';\nvoid one;\n",
  'apps/web/package.json': json({ name: '@demo/web', private: true, dependencies: { '@demo/lib': '*' }, scripts: { build: 'tsc -p tsconfig.json' } }),
  'apps/web/tsconfig.json': json({ extends: '../../tsconfig.base.json' }),
  'apps/web/src/main.ts': "import { one } from '@demo/lib';\nimport { two } from './util.js';\nexport const three = one + two;\n",
  'apps/web/src/util.ts': 'export const two = 2;\n',
  'fixtures/never-copied.ts': 'export {};\n',
};

/** The Dockerfile of the web image: `copies` are the COPY lines of its build stage, after the install. */
const dockerfile = (copies: readonly string[], run = 'RUN node_modules/.bin/turbo run build --filter=@demo/web'): string => [
  `FROM ${BASE} AS build`,
  'WORKDIR /app',
  'COPY package.json package-lock.json ./',
  'COPY apps/web/package.json apps/web/package.json',
  'COPY packages/lib/package.json packages/lib/package.json',
  'RUN npm ci --ignore-scripts',
  ...copies,
  run,
  `FROM ${BASE} AS runtime`,
  'COPY --from=build /app/apps/web/dist /app',
  '',
].join('\n');

const COMPLETE = ['COPY turbo.json hfs.json tsconfig.base.json ./', 'COPY statics/brand statics/brand', 'COPY packages/lib packages/lib', 'COPY apps/web apps/web'];

/** The findings of `image-input-missing` over a repository of `SOURCES` plus `extra`, every file tracked. */
function judge(t: TestContext, extra: Record<string, string>) {
  const root = mkdtemp(t, 'starci-image-inputs-');
  const files = { ...SOURCES, ...extra };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return imageInputFindings({ repoRoot: root, files: Object.keys(files).sort(), ts: loadTypescript(root, RULES) });
}

const inputs = (findings: ReturnType<typeof judge>): string[] => findings.map((finding) => `${finding.path} ${String(finding.input)}`).sort();

test('HFS_IMAGE_INPUT_MISSING: the complete COPY set of an image passes', (t) => {
  assert.deepEqual(judge(t, { 'apps/web/Dockerfile': dockerfile(COMPLETE) }), []);
});

test('HFS_IMAGE_INPUT_MISSING: a workspace dependency the image does not copy is refused, the folder and the dependency named', (t) => {
  const findings = judge(t, { 'apps/web/Dockerfile': dockerfile(COMPLETE.filter((line) => !line.includes('packages/lib packages/lib'))) });
  assert.deepEqual(inputs(findings), ['apps/web/Dockerfile packages/lib/']);
  const [finding] = findings;
  assert.equal(finding?.code, 'HFS_IMAGE_INPUT_MISSING');
  assert.match(finding?.message ?? '', /does not copy packages\/lib\/ \(2 of its 3 files, first packages\/lib\/src\/index\.ts\)/u);
  assert.match(finding?.message ?? '', /@demo\/web depends on @demo\/lib \(apps\/web\/package\.json\)/u);
  assert.match(finding?.message ?? '', /COPY packages\/lib packages\/lib/u);
});

test('HFS_IMAGE_INPUT_MISSING: turbo.json, a tsconfig the build extends and the canon root inputs are refused when not copied', (t) => {
  const findings = judge(t, { 'apps/web/Dockerfile': dockerfile(['COPY packages/lib packages/lib', 'COPY apps/web apps/web']) });
  assert.deepEqual(inputs(findings), ['apps/web/Dockerfile hfs.json', 'apps/web/Dockerfile statics/brand/', 'apps/web/Dockerfile tsconfig.base.json', 'apps/web/Dockerfile turbo.json']);
  assert.match(findings.find((finding) => finding.input === 'turbo.json')?.message ?? '', /apps\/web\/Dockerfile:9 runs turbo/u);
  assert.match(findings.find((finding) => finding.input === 'tsconfig.base.json')?.message ?? '', /apps\/web\/tsconfig\.json extends \.\.\/\.\.\/tsconfig\.base\.json/u);
});

test('HFS_IMAGE_INPUT_MISSING: a relative import of a copied source is followed to its file, outside every workspace too', (t) => {
  const main = "import { one } from '@demo/lib';\nimport { label } from '../../../shared/label.js';\nexport const three = `${label}${String(one)}`;\n";
  const extra = { 'apps/web/src/main.ts': main, 'shared/label.ts': "export const label = 'x';\n" };
  const findings = judge(t, { ...extra, 'apps/web/Dockerfile': dockerfile(COMPLETE) });
  assert.deepEqual(inputs(findings), ['apps/web/Dockerfile shared/label.ts']);
  assert.match(findings[0]?.message ?? '', /apps\/web\/src\/main\.ts imports \.\.\/\.\.\/\.\.\/shared\/label\.js/u);
  assert.deepEqual(judge(t, { ...extra, 'apps/web/Dockerfile': dockerfile([...COMPLETE, 'COPY shared shared']) }), []);
});

test('HFS_IMAGE_INPUT_MISSING: the files an npm script runs are read through the script, and an import names the workspace to build', (t) => {
  const run = 'RUN npm run build:all';
  const withoutScripts = judge(t, { 'apps/web/Dockerfile': dockerfile(COMPLETE, run) });
  assert.deepEqual(inputs(withoutScripts), ['apps/web/Dockerfile scripts/gen.mjs']);
  assert.match(withoutScripts[0]?.message ?? '', /npm run gen\) runs node scripts\/gen\.mjs/u);
  assert.deepEqual(judge(t, { 'apps/web/Dockerfile': dockerfile([...COMPLETE, 'COPY scripts scripts'], run) }), []);
  // No filter names the library and no manifest of the copied app declares it: the import alone makes the build need it.
  const undeclared = { 'apps/web/package.json': json({ name: '@demo/web', private: true }) };
  const imported = judge(t, { ...undeclared, 'apps/web/Dockerfile': dockerfile(['COPY turbo.json hfs.json tsconfig.base.json ./', 'COPY statics/brand statics/brand', 'COPY apps/web apps/web']) });
  assert.deepEqual(inputs(imported), ['apps/web/Dockerfile packages/lib/']);
  assert.match(imported[0]?.message ?? '', /apps\/web\/src\/main\.ts imports @demo\/lib/u);
});

test('HFS_IMAGE_INPUT_MISSING: what the .dockerignore leaves out is never asked for, and an image that builds nothing needs no workspace', (t) => {
  // The spec file is ignored, so its fixture import is not followed and the library counts as complete without it.
  assert.deepEqual(judge(t, { 'apps/web/Dockerfile': dockerfile(COMPLETE) }), []);
  // A manifests-only image (an install and nothing built) needs the manifests of what it installs, not their sources nor the root inputs.
  const manifests = [`FROM ${BASE}`, 'WORKDIR /app', 'COPY package.json package-lock.json ./', 'COPY apps/web/package.json apps/web/package.json', 'RUN npm ci --omit=dev', ''].join('\n');
  assert.deepEqual(inputs(judge(t, { 'apps/web/Dockerfile': manifests })), ['apps/web/Dockerfile packages/lib/package.json']);
  // A command run from a folder outside the context (a `cd` to an absolute path) is not judged against the context.
  const elsewhere = [`FROM ${BASE}`, 'RUN cd /opt/tool && npm ci && node build.mjs', ''].join('\n');
  assert.deepEqual(judge(t, { 'images/tool/Dockerfile': elsewhere }), []);
});

test('HFS_IMAGE_INPUT_MISSING: every Dockerfile name is judged, its .dockerignore is not', () => {
  assert.deepEqual(['be/apps/api/Dockerfile', 'images/db/Dockerfile.prod', 'images/x.Dockerfile', 'images/migrate/Dockerfile.dockerignore', 'docs/Dockerfiles.md'].filter(isDockerfile), ['be/apps/api/Dockerfile', 'images/db/Dockerfile.prod', 'images/x.Dockerfile']);
});
