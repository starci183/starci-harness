// The StarCi service images (harness images/README.md): an upstream image that works is used as is and pinned in contexts/package/stack/pins.yaml only;
// an image StarCi publishes is a `wrap` (FROM the upstream digest plus only what is missing) or, as a last resort, a `source` build. Each published
// one has its recipe and a README beside images/sources.json, its published reference is its pin, and the hfs constants that render an app's db
// image, storage image and declared Redis are those pins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { DB_BASE_IMAGE, DB_BASE_MAJOR, MC_IMAGE } from '../db/image.mjs';
import { REDIS_IMAGE } from '../managed/index.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const IMAGES = path.join(REPOSITORY, 'images');
const pins = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8')).images;
type Source = { kind: string; why: string; repository: string; recipe: string; workflow: string; published?: { reference: string; built: { repository: string; commit: string; workflow: string; run: string } } };
const sources = JSON.parse(fs.readFileSync(path.join(IMAGES, 'sources.json'), 'utf8')) as Record<string, Source>;

test('every image StarCi publishes is a wrap or a source build under ghcr.io/starci183, pinned once, with its recipe and a README saying why', () => {
  for (const [name, image] of Object.entries(sources)) {
    assert.ok(image.kind === 'wrap' || image.kind === 'source', `${name}: kind is wrap or source`);
    assert.ok(image.why.trim().length > 0, `${name}: why it is not the upstream image as is`);
    assert.equal(image.repository, 'https://github.com/starci183/starci-harness', `${name}: every image is built from the harness repository`);
    assert.equal(image.recipe, `images/${name}/Dockerfile`, name);
    assert.equal(image.workflow, '.github/workflows/images.yml', name);
    assert.ok(fs.existsSync(path.join(REPOSITORY, image.workflow)), `${name}: ${image.workflow}`);
    assert.match(fs.readFileSync(path.join(IMAGES, name, 'Dockerfile'), 'utf8'), /org\.opencontainers\.image\.source="https:\/\/github\.com\/starci183\/starci-harness"/u, `${name}: the image.source label links the ghcr package to the harness repository`);
    assert.ok(fs.existsSync(path.join(IMAGES, name, 'Dockerfile')), `${name}: images/${name}/Dockerfile`);
    assert.match(fs.readFileSync(path.join(IMAGES, name, 'README.md'), 'utf8'), new RegExp(`\\b${image.kind}\\b`, 'u'), `${name}: images/${name}/README.md states its kind`);
    // A recipe not yet pushed has no `published`; the lane that records the digest adds it and raises the pin together.
    if (image.published === undefined) continue;
    assert.match(image.published.built.commit, /^[0-9a-f]{40}$/u, `${name}: published.built is the repository, commit and run that pushed the pinned reference`);
    assert.match(image.published.built.run, /^https:\/\/github\.com\/starci183\/[a-z-]+\/actions\/runs\/\d+$/u, name);
    assert.equal(image.published.reference, `ghcr.io/starci183/${name}:${String(pins[name]?.version)}`, `${name}: contexts/package/stack/pins.yaml images.${name} is the published reference`);
    assert.match(image.published.reference, /@sha256:[0-9a-f]{64}$/u, name);
  }
  const folders = fs.readdirSync(IMAGES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.deepEqual(folders, Object.keys(sources).sort(), 'an images/ folder exists only for an image StarCi publishes; an upstream image used as is has none');
});

test('an app\'s db image is FROM the StarCi PostgreSQL, its storage image copies the StarCi mc, and its declared Redis is the pinned upstream redis', () => {
  assert.equal(DB_BASE_IMAGE, sources.postgresql?.published?.reference);
  assert.equal(DB_BASE_MAJOR, 17);
  assert.equal(MC_IMAGE, sources.mc?.published?.reference);
  assert.equal(REDIS_IMAGE, `redis:${String(pins.redis?.version)}`);
});

test('the images workflow offers exactly the images of sources.json', () => {
  const workflow = fs.readFileSync(path.join(REPOSITORY, '.github', 'workflows', 'images.yml'), 'utf8');
  const options = /options: \[([^\]]*)\]/u.exec(workflow)?.[1]?.split(',').map((name) => name.trim()).sort();
  assert.deepEqual(options, Object.keys(sources).sort());
});
