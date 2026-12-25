// A spec that forks a program ending with process.exit(0) and starts a worker that does the same. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const PROGRAM = new URL('./end-program.mts', import.meta.url);

test('a forked program', async () => {
  assert.equal((await once(fork(fileURLToPath(PROGRAM)), 'exit'))[0], 0);
});
test('a worker', async () => {
  assert.equal((await once(new Worker(PROGRAM), 'exit'))[0], 0);
});
