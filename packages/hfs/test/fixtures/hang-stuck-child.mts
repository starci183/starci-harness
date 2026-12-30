// A spec that never ends: a test waiting on a child that never exits. The runner spec (node-test-runner.spec.mts) runs it under a short timeout.
import test from 'node:test';
import { spawn } from 'node:child_process';

test('waits for a child that never exits', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  await new Promise(() => child.pid);
});
