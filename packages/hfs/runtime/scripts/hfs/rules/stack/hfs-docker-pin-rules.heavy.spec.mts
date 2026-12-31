// The image rules of an app (hfs-docker-rules.heavy.spec.mts says the set-up): `docker-base-pin` HFS_DOCKER_BASE_PIN and `docker-secrets` HFS_DOCKER_SECRETS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NODE_IMAGE } from './docker.mjs';
import { cleanupDockerRuleFixtures } from '../../../../../test/helpers/hfs-hfs-docker-rules-fixture.mjs';
import { BE, FE, judged, replace } from '../../../../../test/helpers/hfs-docker-rule-cases.mjs';

test.after(cleanupDockerRuleFixtures);

// ------------------------------------------------------------------------------------------------ `docker-base-pin` HFS_DOCKER_BASE_PIN

test('HFS_DOCKER_BASE_PIN: a moving or foreign base is refused in every stage', () => {
  const floating = judged('HFS_DOCKER_BASE_PIN', BE, replace(`FROM ${NODE_IMAGE} AS runtime`, 'FROM node:22-alpine AS runtime'));
  assert.equal(floating.length, 1);
  assert.equal(floating[0]!.image, 'node:22-alpine');
  assert.equal(judged('HFS_DOCKER_BASE_PIN', BE, replace(`FROM ${NODE_IMAGE} AS build`, 'FROM node:latest AS build')).length, 1);
  assert.equal(judged('HFS_DOCKER_BASE_PIN', BE, replace(`FROM ${NODE_IMAGE} AS build`, 'FROM node AS build')).length, 1);
  assert.equal(judged('HFS_DOCKER_BASE_PIN', BE, replace(`FROM ${NODE_IMAGE} AS build`, 'FROM ${BASE} AS build')).length, 1);
});

test('HFS_DOCKER_BASE_PIN: the canon image, a prior stage, a digest-pinned image and a build argument that resolves to the canon are clean', () => {
  const digest = `FROM alpine:3.22@sha256:${'a'.repeat(64)} AS fetch\nRUN echo ok\n\n`;
  const nodeFrom = `FROM ${NODE_IMAGE}`;
  assert.deepEqual(judged('HFS_DOCKER_BASE_PIN', BE, (text) => text.replace(`FROM ${NODE_IMAGE} AS build`, `${digest}FROM ${NODE_IMAGE} AS build`)), []);
  assert.deepEqual(judged('HFS_DOCKER_BASE_PIN', BE, (text) => `ARG BASE=${NODE_IMAGE}\n${text.split(nodeFrom).join('FROM ${BASE}')}`), []);
  assert.deepEqual(judged('HFS_DOCKER_BASE_PIN', BE, replace(`FROM ${NODE_IMAGE} AS runtime`, 'FROM build AS runtime')), []);
});

// ------------------------------------------------------------------------------------------------ `docker-secrets` HFS_DOCKER_SECRETS

test('HFS_DOCKER_SECRETS: a COPY or ADD of an env file or of credential material is refused', () => {
  const copy = (source: string) => judged('HFS_DOCKER_SECRETS', BE, replace('COPY be/src be/src', `COPY be/src be/src\nCOPY ${source} /tmp/x`));
  for (const source of ['.env', 'be/.env.production', '.starcistacks/dev/runtime/files/keys.key', '.secrets/token', 'certs/server.pem', 'be/kubeconfig.yaml']) assert.equal(copy(source).length, 1, source);
  assert.deepEqual(copy('be/.env.example'), []);
  const url = judged('HFS_DOCKER_SECRETS', BE, replace('COPY be/src be/src', 'COPY be/src be/src\nADD https://example.com/tool.tgz /tmp/tool.tgz'));
  assert.equal(url.length, 1);
  assert.match(url[0]!.message!, /checksum-verified stage/);
});

test('HFS_DOCKER_SECRETS: an ARG or ENV that names a credential is refused; NEXT_PUBLIC_* build arguments are clean', () => {
  const named = (line: string) => judged('HFS_DOCKER_SECRETS', BE, replace('ENV NODE_ENV=production', `ENV NODE_ENV=production\n${line}`));
  for (const line of ['ENV API_TOKEN=abc', 'ARG DB_PASSWORD', 'ENV CLIENT_SECRET abc', 'ARG STRIPE_API_KEY=x', 'ENV A=1 SIGNING_PRIVATE_KEY=x']) assert.equal(named(line).length, 1, line);
  for (const line of ['ENV KEYCLOAK_URL=http://keycloak', 'ARG NEXT_PUBLIC_MAPS_KEY', 'ENV TOKENIZER=none']) assert.deepEqual(named(line), [], line);
  assert.deepEqual(judged('HFS_DOCKER_SECRETS', FE, replace('RUN npm run codegen --silent', 'ARG NEXT_PUBLIC_API_URL\nRUN npm run codegen --silent')), []);
});
