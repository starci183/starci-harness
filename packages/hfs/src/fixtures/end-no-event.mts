// A spec whose process is gone in the middle of a test, with code 0 and without an `exit` event. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';

test('passes', () => undefined);
test('is gone', () => {
  // reason: the one way out of a process that runs no `exit` handler, which is what this spec is about.
  (process as unknown as { reallyExit: (code: number) => never }).reallyExit(0);
});
