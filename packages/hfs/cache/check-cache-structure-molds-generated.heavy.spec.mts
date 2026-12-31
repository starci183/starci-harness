// proves: BE_JOB_SHAPE
// The molds are judged inside the machine, so its record must move with everything they read. Every step compares the diff run with a `--fresh` one of the same tree.
// Here: generated code git ignores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFiles } from '../test/helpers/hfs-arch-fixture.mjs';
import { app, BASE, faulty, FILES, queue, same } from '../test/helpers/structure-rest-molds.mjs';

test('generated code git ignores is part of what the machine rests on', async (t) => {
  const { side, root } = app(t);
  const generated = 'src/modules/platform/jobs/__generated__/base.ts';
  writeFiles(root, { '.gitignore': 'node_modules\n__generated__\n' });
  writeFiles(side, { [BASE]: "export { FencedProcessor } from './__generated__/base'\n", [generated]: String(FILES[BASE]) });
  const cold = await same(root);
  assert.ok(!faulty(cold, queue('mail')));

  writeFiles(side, { [generated]: 'export abstract class Other {}\n' });
  const moved = await same(root);
  assert.deepEqual(moved.children, ['machine']);
  assert.ok(faulty(moved, queue('mail')));
});
