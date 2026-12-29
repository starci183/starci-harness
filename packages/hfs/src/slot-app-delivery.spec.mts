import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

// The slot app.scripts.delivery: the product's build, secret and image tooling under scripts/, apart from the managed app.scripts.

const manifest = loadSlotManifest();
const resolver = createSlotResolver(manifest, resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'fixture', sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } }));

test('app.scripts.delivery holds a file the running image loads before the app (preload-*.mts)', () => {
  for (const file of ['scripts/preload-tracing.mts', 'scripts/build-image.mts', 'scripts/env-sync.mts']) {
    assert.equal(resolver.classifyPath(file).slot, 'app.scripts.delivery', file);
  }
  assert.notEqual(resolver.classifyPath('scripts/preload.mts').slot, 'app.scripts.delivery', 'the slot takes the preload-*.mts form only');
});
