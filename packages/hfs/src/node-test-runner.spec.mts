// The package's spec run (scripts/node-test.mts) never hangs: a test that outlives the timeout fails at error level, and a spec process held open after its tests passed is ended.
// Before, `node --test` waited for either for ever (managed-prettier.spec.mts held a gate for 50 minutes).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const RUNNER = path.resolve(import.meta.dirname, '..', 'scripts', 'node-test.mjs');
const fixture = (name: string): string => path.resolve(import.meta.dirname, 'fixtures', name);

/** The runner over one fixture with a 2 s test timeout; a run that is itself still going after 60 s is killed and says so. */
const run = (name: string) => {
  // Without NODE_TEST_CONTEXT of the outer run, the inner `node --test` is a runner of its own and not a child test of this spec.
  const env: NodeJS.ProcessEnv = { ...process.env, STARCI_TEST_TIMEOUT_MS: '2000' };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [RUNNER, fixture(name)], { encoding: 'utf8', timeout: 60_000, env });
};

test('a test that waits for ever fails with a timeout and the run ends', { timeout: 90_000 }, () => {
  const result = run('hang-stuck-child.mts');
  assert.equal(result.error, undefined, 'the run ended by itself');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /timed out after 2000ms/u);
});

test('a spec process held open by a running timer after its tests passed is ended', { timeout: 90_000 }, () => {
  const result = run('hang-open-handle.mts');
  assert.equal(result.error, undefined, 'the run ended by itself');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
