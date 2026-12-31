import assert from 'node:assert/strict';
import test from 'node:test';
import { nodeExecFile, nodeSpawn, nodeStart } from './lib.mjs';

// nodejs/node#64274: the three starts of a runtime child put the flags before the arguments, so no compile job waits for the heap when it exits.
const FLAGS = ['--no-concurrent-sparkplug', '--no-maglev-build-code-on-background', '--no-maglev-deopt-data-on-background'];
const SAYS = ['-p', 'JSON.stringify(process.execArgv)'];
const flagsOf = (stdout: string): string[] => (JSON.parse(stdout) as string[]).slice(0, 3);

test('a runtime child that is waited for takes the flags', () => {
  assert.deepEqual(flagsOf(nodeSpawn(SAYS).stdout), FLAGS);
});

test('a runtime child that is started takes the flags', async () => {
  const child = nodeStart(SAYS, { stdio: ['ignore', 'pipe', 'inherit'] });
  let stdout = '';
  child.stdout?.on('data', (chunk) => { stdout += String(chunk); });
  await new Promise((done) => child.once('close', done));
  assert.deepEqual(flagsOf(stdout), FLAGS);
});

test('a runtime child that answers a callback takes the flags', async () => {
  const stdout = await new Promise<string>((done, fail) => { nodeExecFile(SAYS, {}, (error, out) => (error ? fail(error) : done(out))); });
  assert.deepEqual(flagsOf(stdout), FLAGS);
});
