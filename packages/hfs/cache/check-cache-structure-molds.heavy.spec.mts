// proves: BE_JOB_SHAPE
// The molds are judged inside the machine, so its record must move with everything they read. Every step compares the diff run with a `--fresh` one of the same tree.
// Here: a source git does not track yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFiles } from '../test/helpers/hfs-arch-fixture.mjs';
import { app, faulty, processor, queue, same } from '../test/helpers/structure-rest-molds.mjs';

test('a file git does not track yet is judged, and the machine is due again when it changes', async (t) => {
  const { side, root } = app(t);
  await same(root);

  writeFiles(side, { [queue('push')]: processor('Push', false) });
  const added = await same(root, { unstaged: true });
  assert.deepEqual(added.children, ['machine']);
  assert.ok(faulty(added, queue('push')));
  const still = await same(root, { unstaged: true });
  assert.deepEqual(still.children, [], 'nothing changed');
  assert.ok(faulty(still, queue('push')), 'its fault stands');

  writeFiles(side, { [queue('push')]: processor('Push', true) });
  const mended = await same(root, { unstaged: true });
  assert.deepEqual(mended.children, ['machine']);
  assert.ok(!faulty(mended, queue('push')));
});
