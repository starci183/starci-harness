// A spec that passes, and whose process writes no line for the run at its end. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';

test('passes', () => {
  delete process.env['STARCI_SPEC_ENDS'];
});
