// The StarCi service images (harness images/sources.json, images/README.md): every source-built image has its recipe beside the manifest, a published
// reference that is the pin of contexts/stack/pins.yaml, and the hfs constants that render an app's db image and declared Redis are those references.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { DB_BASE_IMAGE, DB_BASE_MAJOR } from '../db/image.mjs';
import { REDIS_IMAGE } from '../sync/index.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const pins = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'stack', 'pins.yaml'), 'utf8')).images;
const sources = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'images', 'sources.json'), 'utf8')) as Record<string, { repository: string; commit: string; published: { reference: string } }>;

test('every source-built image is published under ghcr.io/starci183 by digest, pinned once, with its recipe in images/<name>/Dockerfile', () => {
  for (const [name, image] of Object.entries(sources)) {
    assert.equal(image.repository, `https://github.com/starci183/${name}`, name);
    assert.match(image.commit, /^[0-9a-f]{40}$/u, name);
    assert.equal(image.published.reference, `ghcr.io/starci183/${name}:${String(pins[name]?.version)}`, `${name}: contexts/stack/pins.yaml images.${name} is the published reference`);
    assert.match(image.published.reference, /@sha256:[0-9a-f]{64}$/u, name);
    assert.ok(fs.existsSync(path.join(REPOSITORY, 'images', name, 'Dockerfile')), `${name}: images/${name}/Dockerfile`);
  }
});

test('an app\'s db image is FROM the StarCi PostgreSQL and its declared Redis runs the StarCi Redis', () => {
  assert.equal(DB_BASE_IMAGE, sources.postgresql?.published.reference);
  assert.equal(DB_BASE_MAJOR, 17);
  assert.equal(REDIS_IMAGE, sources.redis?.published.reference);
});
