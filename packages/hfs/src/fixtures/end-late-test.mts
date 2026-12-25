// A spec with a red test after a top-level `await`: a forced exit comes before it is registered. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';
import assert from 'node:assert/strict';

test('early', () => undefined);
await new Promise((done) => setTimeout(done, 300));
test('late', () => {
  assert.fail('registered late');
});
