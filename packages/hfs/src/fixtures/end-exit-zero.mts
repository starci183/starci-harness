// A spec whose code ends the process with code 0 in the middle of a test. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';
import assert from 'node:assert/strict';

test('passes', () => undefined);
test('stops', () => {
  process.exit(0);
});
test('is red', () => {
  assert.fail('never ran');
});
