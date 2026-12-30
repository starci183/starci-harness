// A spec whose test passes but whose process never ends: a timer left running. The runner spec (node-test-runner.spec.mts) runs it under a short timeout.
import test from 'node:test';

test('passes and leaves a timer running', () => {
  setInterval(() => undefined, 1000);
});
