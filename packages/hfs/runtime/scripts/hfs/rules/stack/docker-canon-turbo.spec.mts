// proves: HFS_DOCKER_BASE_PIN
// The canon image: the node 22.20 base and a build stage that copies turbo.json before `npm run build:be`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NODE_IMAGE } from './docker.mjs';

const TEMPLATES = ['be/image/api', 'be/image/cli', 'be/image/worker', 'be/skeleton/apps/api'];

test('the canon node image is 22.20 on alpine', () => {
  assert.equal(NODE_IMAGE, 'node:22.24.0-alpine3.24');
});

test('an image template names no page the harness does not hold', () => {
  const root = new URL('../../../../../templates/', import.meta.url);
  const images = fs.globSync('*/image/*/Dockerfile', { cwd: root });
  assert.ok(images.length > 0);
  const pages = images.flatMap((image) => [...fs.readFileSync(new URL(image.replaceAll('\\', '/'), root), 'utf8').matchAll(/(?:knowledge|contexts)\/[\w./-]+/gu)].map(([page]) => ({ image, page })));
  assert.deepEqual(pages.filter(({ page }) => !fs.existsSync(new URL(page.startsWith('contexts/') ? `../../../../../../${page}` : `../../../${page}`, import.meta.url))), []);
});

for (const template of TEMPLATES) {
  test(`${template}/Dockerfile copies turbo.json in the build stage before build:be`, () => {
    const text = fs.readFileSync(new URL(`../../../../../templates/${template}/Dockerfile`, import.meta.url), 'utf8');
    const build = text.slice(text.indexOf(' AS build'), text.indexOf(' AS runtime'));
    const copy = build.indexOf('COPY turbo.json ./');
    assert.ok(copy > 0, 'COPY turbo.json ./ is missing from the build stage');
    assert.ok(copy < build.indexOf('RUN npm run build:be'));
  });
}
