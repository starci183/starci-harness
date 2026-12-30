// The package's spec run (scripts/node-test.mts) never hangs and never loses a result: a test that outlives the timeout fails at error level, a spec process held open after its
// tests passed is ended, and a file that did not come to its end is red (.github/scripts/spec-end.mts). A spec process that does not end at all is named and
// ended by the runner's watch (scripts/spec-watch.mts). Without them `node --test` waits for each of these for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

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

test('every result of a file reaches the run, also when a pipe cannot hold them all at once', { timeout: 90_000 }, () => {
  const result = run('end-many-results.mts');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /the last of them all/u);
  assert.match(result.stdout, /tests 401\b/u);
});

test('a file that is not read to its end is red and named: a test after a top-level await would never run', { timeout: 90_000 }, () => {
  const result = run('end-late-test.mts');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout + result.stderr, /SPEC_ENDED_EARLY .*end-late-test\.mts: .*top-level `await`/u);
});

test('a file whose code calls process.exit(0) in a test is red and named: the tests after it never ran', { timeout: 90_000 }, () => {
  const result = run('end-exit-zero.mts');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout + result.stderr, /SPEC_ENDED_EARLY .*end-exit-zero\.mts: .*ended the process with code 0/u);
});

test('a process that leaves without an `exit` event is judged as well', { timeout: 90_000 }, () => {
  const result = run('end-no-event.mts');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout + result.stderr, /SPEC_ENDED_EARLY .*end-no-event\.mts: .*ended the process with code 0/u);
});

test('a process a spec forks and a worker it starts may end as they like: only the spec is judged', { timeout: 90_000 }, () => {
  const result = run('end-forks.mts');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /SPEC_/u);
});

test('a file the run has no word of is red and named, whatever node says of it', { timeout: 90_000 }, () => {
  const result = run('end-no-word.mts');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /SPEC_NOT_ENDED .*end-no-word\.mts/u);
});

test('a file without a test is red and named; a file whose tests are all skipped is not', { timeout: 90_000 }, () => {
  const empty = run('end-no-test.mts');
  assert.equal(empty.status, 1, empty.stdout);
  assert.match(empty.stdout + empty.stderr, /SPEC_ENDED_EARLY .*end-no-test\.mts: it holds no test/u);
  const skipped = run('end-all-skipped.mts');
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
});

test('a test that never settles is named by node, not taken for a file without one', { timeout: 90_000 }, () => {
  const result = run('end-never-settles.mts');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /never settles/u);
  assert.doesNotMatch(result.stdout + result.stderr, /it holds no test/u);
});

/** The runner over fixtures with the watch's limits in seconds instead of minutes. */
const watched = (names: readonly string[], more: NodeJS.ProcessEnv = {}) => {
  const env: NodeJS.ProcessEnv = { ...process.env, STARCI_SPEC_LIMIT_MS: '4000', STARCI_SPEC_LINGER_MS: '1000', STARCI_SPEC_WATCH_MS: '200', ...more };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [RUNNER, ...names.map(fixture)], { encoding: 'utf8', timeout: 80_000, env });
};

/** Whether a process is gone within 5 s; on Linux a killed one stays a zombie until its new parent reads its end. */
const gone = async (pid: number): Promise<boolean> => {
  for (let turn = 0; turn < 50; turn += 1) {
    try {
      process.kill(pid, 0);
      if (process.platform === 'linux' && /\) Z /u.test(fs.readFileSync(`/proc/${String(pid)}/stat`, 'utf8'))) return true;
    } catch {
      return true;
    }
    await sleep(100);
  }
  return false;
};

test('a spec process that spins is named and ended, the other files run on and the run is red', { timeout: 90_000 }, () => {
  const result = watched(['hang-spins.mts', 'end-many-results.mts']);
  assert.equal(result.error, undefined, 'the run ended by itself');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /SPEC_HUNG .*hang-spins\.mts: pid \d+ still runs \d+ s after it started, its end not written; it is ended/u);
  if (process.platform === 'linux') assert.match(result.stderr, /thread \d+ .*: R .*wchan/u);
  assert.match(result.stdout, /the last of them all/u);
  assert.doesNotMatch(result.stderr, /SPEC_HUNG .*end-many-results/u);
});

test('a spec file that waits for ever is ended with its children', { timeout: 90_000 }, async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-spec-hung-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'child');
  const result = watched(['hang-waits.mts'], { STARCI_FIXTURE_CHILD: file });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /SPEC_HUNG .*hang-waits\.mts: [^\n]*its end not written/u);
  const child = Number(fs.readFileSync(file, 'utf8'));
  assert.match(result.stderr, new RegExp(`children: [^\\n]*\\b${String(child)} `, 'u'));
  assert.ok(await gone(child), 'the child of the hung process is gone too');
});

test('a spec process that stays after it wrote its end is named and ended', { timeout: 90_000 }, () => {
  const result = watched(['hang-after-exit.mts']);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /SPEC_HUNG .*hang-after-exit\.mts: pid \d+ still runs \d+ s after it wrote its end/u);
});

test('a run whose processes end by themselves is untouched by the watch', { timeout: 90_000 }, () => {
  const result = watched(['end-many-results.mts', 'end-all-skipped.mts'], { STARCI_SPEC_LIMIT_MS: '60000' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /SPEC_|spec-watch/u);
});

test('a pattern that matches no file is red', { timeout: 90_000 }, () => {
  const result = run('end-of-nothing-*.mts');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SPEC_NOT_ENDED: no spec file matches/u);
});
