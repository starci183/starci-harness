// A spec whose process ran its `exit` event, so its end is written, and then stays. The runner spec (node-test-runner.heavy.spec.mts) runs it.
import test from 'node:test';

test('passes', () => {
  process.on('exit', () => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  });
});
