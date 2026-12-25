// A spec with a test nothing ever ends. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';

test('never settles', async () => {
  await new Promise(() => undefined);
});
