// slot-classify.spec.mts - a scope places a path once: who asks again gets the same answer, which nobody can change for the next.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from './slots.mjs';

test('the place and the owner of a path are worked out once, for every spelling asked, and cannot be written to', () => {
  const manifest = loadSlotManifest();
  const resolver = createSlotResolver(manifest, resolveRepoDeclaration(manifest, { hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } }));
  const { be } = resolver.sides!, file = 'src/modules/domain/notes/notes.service.ts';
  assert.ok(be);
  const place = be.classifyPath(file), owner = be.ownerOf(file);
  assert.equal(owner?.root, 'src/modules/domain/notes');
  assert.equal(be.classifyPath(file), place);
  assert.equal(be.ownerOf(file), owner);
  assert.deepEqual(be.classifyPath(`./${file}`), place);
  assert.throws(() => { (place as { status: string }).status = 'forbidden'; }, TypeError);
  assert.equal(be.ownerOf('nowhere/at/all.ts'), null);
});
