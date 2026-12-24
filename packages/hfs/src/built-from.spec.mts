// What the build reads outside the package folder is named in its manifest (contexts/package/edit/change-package.yaml): the release judges a change of
// those files as a change of this package.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('starci.builtFrom names exactly the truths the build bundles', () => {
  const manifest: { starci?: { builtFrom?: string[] } } = JSON.parse(read('package.json'));
  const bundled = [...read('scripts/bundle-catalog.mts').matchAll(/new URL\('\.\.\/\.\.\/\.\.\/([^']+)'/gu)].map((match) => match[1]);
  assert.ok(bundled.length > 0);
  assert.deepEqual([...(manifest.starci?.builtFrom ?? [])].sort(), [...new Set(bundled)].sort());
});
