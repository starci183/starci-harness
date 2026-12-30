// proves: HFS_DOCKER_BUILD_CONTEXT
// proves: HFS_DOCKER_BUILD_CONTEXT
// proves: HFS_DOCKER_STAGES
// proves: HFS_DOCKER_STAGES
// proves: HFS_DOCKER_ENTRY
// proves: HFS_DOCKER_ENTRY
// proves: HFS_DOCKER_BASE_PIN
// proves: HFS_DOCKER_BASE_PIN
// proves: HFS_DOCKER_SECRETS
// proves: HFS_DOCKER_SECRETS
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { imageFiles } from '../managed/index.mjs';
import type { ResolvedApp } from '../managed/index.mjs';
import { dockerFindings, NODE_IMAGE } from '../runtime/scripts/hfs/rules/docker.mjs';

const API = 'be/apps/api/Dockerfile';
const WORKER = 'be/apps/jobs/Dockerfile';
const CLI = 'be/apps/cli/Dockerfile';
const NEXT = 'fe/apps/web/Dockerfile';
const CONFIG = 'fe/apps/web/next.config.ts';

/** The app declaration (the hfs.json of an app) the image fixtures render their Dockerfiles for. */
const declarationOf = (project = 'proof') => ({
  hfs: 3, kind: 'app', project, sides: {
    be: { kinds: ['api', 'worker', 'cli'], apps: [
      { name: 'api', kind: 'api' }, { name: 'jobs', kind: 'worker' }, { name: 'cli', kind: 'cli' },
    ] },
    fe: { apps: [{ name: 'web', kind: 'next' }] },
  },
});
/** A small app declaration of the shape the shipped examples declare: one api app and one Next app. */
const shippedLite = () => ({
  hfs: 3, kind: 'app', project: 'shipped',
  sides: { be: { kinds: ['api'], apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } },
});

/** One textual change of a rendered file: `from` is replaced by `to` in the file at `path`. */
interface Mutation { path: string; from: string; to: string }

function fixture(t: TestContext, repo: object, mutation?: Mutation) {
  const temporaryRoot = path.resolve(os.tmpdir());
  const repoRoot = fs.mkdtempSync(path.join(temporaryRoot, 'hfs-docker-legacy-'));
  t.after(() => {
    const resolved = path.resolve(repoRoot);
    assert.equal(path.dirname(resolved), temporaryRoot);
    assert.ok(path.basename(resolved).startsWith('hfs-docker-legacy-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  // An app may opt into its Next image; the actual scaffold renderer is used.
  const files = imageFiles(repo as unknown as ResolvedApp, { hasImage: () => true }); // reason: the renderer reads only the project and sides of the declaration
  files.push({ path: CONFIG, content: 'export default { output: "standalone" };\n' });
  for (const file of files) {
    let content = file.content;
    if (mutation?.path === file.path) {
      assert.ok(content.includes(mutation.from), `fixture source missing ${mutation.from}`);
      content = content.replace(mutation.from, mutation.to);
    }
    const target = path.join(repoRoot, ...file.path.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return { repoRoot, repo, files: files.map((file) => file.path) };
}

const judged = (t: TestContext, code: string, mutation?: Mutation) => dockerFindings(fixture(t, declarationOf(), mutation))
  .filter((finding) => finding.code === code).map((finding) => finding.code);
const change = (file: string, from: string, to: string): Mutation => ({ path: file, from, to });

const SCHEMA = 'be/contracts/api/schema.graphql';
const COPY_CONTRACTS = 'COPY be/contracts be/contracts';

/** The build-context findings of a front end that reads be/contracts/: its Next image rendered with or without them, the app holding them or not. */
function contractFindings(t: TestContext, { rendered, held }: { rendered: boolean; held: boolean }) {
  const declaration = declarationOf('full');
  const repo = { ...declaration, sides: { ...declaration.sides, fe: { ...declaration.sides.fe, reads: ['be/contracts/'] } } };
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-docker-contracts-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const files = imageFiles(repo as unknown as ResolvedApp, { hasImage: () => true, hasContracts: rendered }); // reason: the renderer reads only the project and sides of the declaration
  files.push({ path: CONFIG, content: 'export default { output: "standalone" };\n' }, ...(held ? [{ path: SCHEMA, content: 'type Query { ok: Boolean }\n' }] : []));
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file.path)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file.path), file.content);
  }
  const next = files.find((file) => file.path === NEXT)?.content ?? '';
  const findings = dockerFindings({ repoRoot, repo, files: files.map((file) => file.path) }).filter((finding) => finding.code === 'HFS_DOCKER_BUILD_CONTEXT');
  return { copies: next.includes(COPY_CONTRACTS), messages: findings.map((finding) => finding.message) };
}

test('a Next image copies be/contracts only when the back end holds them: a COPY of a missing folder is refused, a Next app that reads none may skip it', (t) => {
  assert.deepEqual(contractFindings(t, { rendered: true, held: true }), { copies: true, messages: [] });
  assert.deepEqual(contractFindings(t, { rendered: false, held: false }), { copies: false, messages: [] }, 'a back end that emits no contract gets no COPY of a missing folder');
  const missing = contractFindings(t, { rendered: true, held: false });
  assert.equal(missing.messages.length, 1);
  assert.match(missing.messages[0] ?? '', /copies be\/contracts, which the app does not hold/u);
  assert.deepEqual(contractFindings(t, { rendered: false, held: true }), { copies: false, messages: [] }, 'the side-wide read does not oblige every Next app to copy the contract');
});

test(`HFS_DOCKER_BUILD_CONTEXT accepts valid build headers and sources`, (t) => {
  const code = 'HFS_DOCKER_BUILD_CONTEXT';
  assert.deepEqual(judged(t, code), []);
  const header = 'docker build -f be/apps/cli/Dockerfile -t proof/cli:<tag> .';
  assert.deepEqual(judged(t, code, change(CLI, header, 'starci docker build cli')), []);
  const nextHeader = 'docker build -f fe/apps/web/Dockerfile -t proof/web:<tag> .';
  assert.deepEqual(judged(t, code, change(NEXT, nextHeader, 'starci docker build web')), []);
});

test(`HFS_DOCKER_BUILD_CONTEXT rejects invalid headers and escaping sources`, (t) => {
  const code = 'HFS_DOCKER_BUILD_CONTEXT';
  const header = 'docker build -f be/apps/cli/Dockerfile -t proof/cli:<tag> .';
  for (const replacement of ['build this image', 'starci docker build other']) {
    assert.deepEqual(judged(t, code, change(CLI, header, replacement)), [code]);
  }
  for (const source of ['../outside', '/outside']) {
    assert.deepEqual(judged(t, code, change(CLI, 'USER node', `COPY ${source} ./input\nUSER node`)), [code]);
  }
});

test(`HFS_DOCKER_STAGES accepts valid image stages`, (t) => {
  assert.deepEqual(judged(t, 'HFS_DOCKER_STAGES'), []);
  assert.deepEqual(judged(t, 'HFS_DOCKER_STAGES', change(CLI, 'USER node', 'USER node\nHEALTHCHECK NONE')), []);
});

test(`HFS_DOCKER_STAGES rejects invalid stage discipline`, (t) => {
  const invalid = [
    change(CLI, 'USER node', 'RUN npm install -g turbo@2\nUSER node'),
    change(CLI, 'USER node', 'RUN npm install --global turbo@2\nUSER node'),
    change(CLI, 'RUN npm ci --ignore-scripts', 'RUN npm i -g turbo@2'),
    change(CLI, 'AS build', 'AS compilation'),
    change(CLI, 'AS runtime', 'AS final'),
    change(CLI, 'USER node', 'USER root'),
    change(CLI, 'RUN npm ci --ignore-scripts', 'RUN npm install'),
    change(CLI, 'USER node', 'RUN npm run build:be\nUSER node'),
    change(CLI, 'npm ci --omit=dev --ignore-scripts', 'npm ci --ignore-scripts'),
    change(CLI, 'npm ci --omit=dev --ignore-scripts', 'npm ci --omit=dev'),
    change(NEXT, 'USER node', 'RUN npm ci --omit=dev --ignore-scripts\nUSER node'),
  ];
  for (const mutation of invalid) {
    assert.deepEqual(judged(t, 'HFS_DOCKER_STAGES', mutation), ['HFS_DOCKER_STAGES']);
  }
});

test(`HFS_DOCKER_ENTRY accepts valid app entries`, (t) => {
  assert.deepEqual(judged(t, 'HFS_DOCKER_ENTRY'), []);
  assert.deepEqual(judged(t, 'HFS_DOCKER_ENTRY', change(CONFIG, 'output: "standalone"', 'output: "standalone", reactStrictMode: true')), []);
});

test(`HFS_DOCKER_ENTRY rejects invalid entries ports health and Next output`, (t) => {
  const invalid = [
    change(CLI, 'be/dist/apps/cli/src/main.js', 'be/dist/apps/other/src/main.js'),
    change(API, 'EXPOSE 3000', 'EXPOSE 8080'),
    change(API, 'HEALTHCHECK --interval', '# removed HEALTHCHECK --interval'),
    change(WORKER, 'HEALTHCHECK --interval', '# removed HEALTHCHECK --interval'),
    change(WORKER, 'USER node', 'USER node\nEXPOSE 3000'),
    change(CLI, 'HEALTHCHECK NONE', 'HEALTHCHECK CMD true'),
    change(CLI, 'HEALTHCHECK NONE', 'HEALTHCHECK NONE\nEXPOSE 3000'),
    change(NEXT, 'CMD ["node", "fe/apps/web/server.js"]', 'CMD ["npm", "start"]'),
    change(NEXT, '--filter=@proof/web', '--filter=@proof/other'),
    change(CONFIG, 'output: "standalone"', 'output: "export"'),
  ];
  for (const mutation of invalid) {
    assert.deepEqual(judged(t, 'HFS_DOCKER_ENTRY', mutation), ['HFS_DOCKER_ENTRY']);
  }
});

test(`HFS_DOCKER_BASE_PIN accepts valid pinned bases`, (t) => {
  assert.deepEqual(judged(t, 'HFS_DOCKER_BASE_PIN'), []);
  assert.deepEqual(judged(t, 'HFS_DOCKER_BASE_PIN', change(CLI, `FROM ${NODE_IMAGE} AS runtime`, 'FROM build AS runtime')), []);
  const digest = `FROM alpine:3.22@sha256:${'a'.repeat(64)} AS runtime`;
  assert.deepEqual(judged(t, 'HFS_DOCKER_BASE_PIN', change(CLI, `FROM ${NODE_IMAGE} AS runtime`, digest)), []);
});

test(`HFS_DOCKER_BASE_PIN rejects invalid moving or unresolved bases`, (t) => {
  for (const base of ['node:latest', 'node:22-alpine', '${BASE}']) {
    assert.deepEqual(judged(t, 'HFS_DOCKER_BASE_PIN', change(CLI, `FROM ${NODE_IMAGE} AS runtime`, `FROM ${base} AS runtime`)), ['HFS_DOCKER_BASE_PIN']);
  }
});

test(`HFS_DOCKER_SECRETS accepts valid public inputs`, (t) => {
  assert.deepEqual(judged(t, 'HFS_DOCKER_SECRETS'), []);
  for (const input of ['COPY be/.env.example ./sample', 'ARG NEXT_PUBLIC_MAPS_KEY', 'ENV TOKENIZER=none']) {
    assert.deepEqual(judged(t, 'HFS_DOCKER_SECRETS', change(CLI, 'USER node', `${input}\nUSER node`)), []);
  }
});

test(`HFS_DOCKER_SECRETS rejects invalid image secret inputs`, (t) => {
  const invalid = [
    'COPY .envbackup ./sample', 'ADD be/.envlocal ./sample', 'COPY .env.example.backup ./sample',
    'COPY .env ./sample', 'COPY be/.env.production ./sample', 'COPY .starcistacks/runtime ./sample',
    'COPY .secrets/input ./sample', 'COPY .volume/input ./sample', 'COPY certs/server.pem ./sample',
    'COPY be/kubeconfig.yaml ./sample', 'ADD https://example.com/tool.tgz ./tool.tgz',
    'ARG API_TOKEN', 'ARG DB_PASSWORD', 'ARG CLIENT_SECRET', 'ARG SIGNING_PRIVATE_KEY',
  ];
  for (const input of invalid) {
    assert.deepEqual(judged(t, 'HFS_DOCKER_SECRETS', change(CLI, 'USER node', `${input}\nUSER node`)), ['HFS_DOCKER_SECRETS']);
  }
});

test('an app declared inline passes the adopted context stages and secret rules for its rendered Dockerfiles', (t) => {
  const codes = new Set(['HFS_DOCKER_BUILD_CONTEXT', 'HFS_DOCKER_STAGES', 'HFS_DOCKER_SECRETS']);
  const rendered = fixture(t, shippedLite());
  assert.ok(rendered.files.some((file) => file.endsWith('/Dockerfile')));
  assert.deepEqual(dockerFindings(rendered).filter((finding) => codes.has(finding.code)), []);
});

const ADMIN_CONFIG = 'fe/apps/admin/next.config.ts';
const SHARED_CONFIG = 'packages/next-config/next.config.ts';
const RE_EXPORT = 'export { default } from "../../../packages/next-config/next.config"\n';
const STANDALONE = 'export default { output: "standalone" }\n';

/** The HFS_DOCKER_ENTRY findings of two Next apps whose configs, and whatever they re-export, are `configs`. */
function twoNextApps(t: TestContext, configs: Record<string, string>) {
  const declaration = declarationOf();
  const repo = { ...declaration, sides: { ...declaration.sides, fe: { apps: [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }] } } };
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-docker-next-config-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const files = imageFiles(repo as unknown as ResolvedApp, { hasImage: () => true }); // reason: the renderer reads only the project and sides of the declaration
  files.push(...Object.entries(configs).map(([file, content]) => ({ path: file, content })));
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file.path)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file.path), file.content);
  }
  return dockerFindings({ repoRoot, repo, files: files.map((file) => file.path) })
    .filter((finding) => finding.code === 'HFS_DOCKER_ENTRY').map((finding) => ({ path: finding.path, message: finding.message }));
}

test('HFS_DOCKER_ENTRY follows the re-export of two Next apps to the shared config it leads to', (t) => {
  assert.deepEqual(twoNextApps(t, { [CONFIG]: RE_EXPORT, [ADMIN_CONFIG]: RE_EXPORT, [SHARED_CONFIG]: STANDALONE }), []);
  const imported = 'import config from "../../../packages/next-config/next.config"\nexport default config\n';
  assert.deepEqual(twoNextApps(t, { [CONFIG]: imported, [ADMIN_CONFIG]: RE_EXPORT, [SHARED_CONFIG]: STANDALONE }), []);
  const byName = 'export { nextConfig as default } from "@proof/next-config"\n';
  assert.deepEqual(twoNextApps(t, {
    [CONFIG]: byName, [ADMIN_CONFIG]: byName,
    'packages/next-config/package.json': JSON.stringify({ name: '@proof/next-config', exports: { '.': './dist/index.js' } }),
    'packages/next-config/src/index.ts': 'export { nextConfig } from "./next-config"\n',
    'packages/next-config/src/next-config.ts': 'export const nextConfig = { output: "standalone" }\n',
  }), []);
});

test('HFS_DOCKER_ENTRY stays red when a re-export leads to a config without standalone', (t) => {
  const found = twoNextApps(t, { [CONFIG]: RE_EXPORT, [ADMIN_CONFIG]: RE_EXPORT, [SHARED_CONFIG]: 'export default { reactStrictMode: true }\n' });
  assert.deepEqual(found.map((finding) => finding.path), [CONFIG, ADMIN_CONFIG]);
  for (const finding of found) assert.match(finding.message, /re-exports packages\/next-config\/next\.config\.ts, which does not set `output: "standalone"`/u);
});

test('HFS_DOCKER_ENTRY says when a chain of re-exports leads nowhere', (t) => {
  const missing = twoNextApps(t, { [CONFIG]: RE_EXPORT, [ADMIN_CONFIG]: STANDALONE, [SHARED_CONFIG]: 'export { default } from "./gone"\n' });
  assert.deepEqual(missing.map((finding) => finding.path), [CONFIG]);
  assert.match(missing[0]?.message ?? '', /leads nowhere: packages\/next-config\/next\.config\.ts re-exports "\.\/gone", and no file is there/u);
  const circle = twoNextApps(t, { [CONFIG]: RE_EXPORT, [ADMIN_CONFIG]: STANDALONE, [SHARED_CONFIG]: 'export { default } from "../../fe/apps/web/next.config"\n' });
  assert.deepEqual(circle.map((finding) => finding.path), [CONFIG]);
  assert.match(circle[0]?.message ?? '', /leads nowhere: .*comes back to/u);
});
