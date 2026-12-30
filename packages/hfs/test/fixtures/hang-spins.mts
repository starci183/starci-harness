// A spec whose test never gives the process back: no test timeout can end a loop. The runner spec (node-test-runner.heavy.spec.mts) runs it under a short limit.
import test from 'node:test';

test('spins', () => {
  for (;;);
});
