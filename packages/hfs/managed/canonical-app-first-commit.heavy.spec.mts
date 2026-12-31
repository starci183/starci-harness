// The first commit of a scaffolded app against the staged guard (`starci app check --staged`): every file is staged as new.
import test from 'node:test';
import assert from 'node:assert/strict';
import { git, run, scaffolded } from '../test/helpers/canonical-app.mjs';

test('the first commit of a scaffolded app passes the staged guard, also where git could not make it (no user.name): every file is new, and each logic file brings its spec', async (t) => {
  for (const shape of [[], ['--contract', 'rest']]) {
    const root = await scaffolded(t, shape);
    git(root, 'checkout', '-q', '--orphan', 'unborn');
    const first = await run(['check', '--staged'], { cwd: root });
    assert.equal(first.code, 0, first.out + first.err);
    assert.ok(Number(/(\d+) staged file\(s\) checked/.exec(first.out)?.[1]) > 50, 'the whole app is staged as new');
  }
});
