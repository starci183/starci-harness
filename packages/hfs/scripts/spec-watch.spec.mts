// The judgement of the watch over the spec processes (scripts/spec-watch.mts): which process is past its limit, and which one it may never end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { descendantsOf, isHung, limitsOf, recordsOf, watchSpecs } from './spec-watch.mjs';

const line = (at: string, pid: number, file: string, time: number): string => `${JSON.stringify({ at, pid, file, time })}\n`;

test('the ledger tells each process its start and end; a line still being written waits', () => {
  const ledger = `${line('start', 7, 'a', 1)}${line('end', 7, 'a', 2)}${line('start', 7, 'b', 3)}{"at":"end","pid":7`;
  assert.deepEqual(recordsOf(ledger), [{ pid: 7, file: 'a', started: 1, ended: 2 }, { pid: 7, file: 'b', started: 3 }]);
});

test('a light file has 5 minutes, a heavy one 15 (an hour on Windows), never less than a test timeout the caller set, and a written end 60 s', () => {
  const limits = limitsOf({}, 'linux');
  assert.equal(limitsOf({}, 'win32').heavy, 3_600_000);
  assert.deepEqual(limits, { light: 300_000, heavy: 900_000, linger: 60_000, watch: 5_000 });
  assert.deepEqual(limitsOf({ STARCI_TEST_TIMEOUT_MS: '600000' }, 'linux'), { ...limits, light: 600_000 });
  const light = { pid: 1, file: '/x/a.spec.mts', started: 0 };
  assert.equal(isHung(light, 300_001, limits), true);
  assert.equal(isHung({ ...light, file: '/x/a.heavy.spec.mts' }, 300_001, limits), false);
  assert.equal(isHung({ ...light, ended: 300_000 }, 360_000, limits), false);
  assert.equal(isHung({ ...light, ended: 300_000 }, 360_001, limits), true);
});

test('a child born before its parent is none of it: a process id is handed out again', () => {
  const table = new Map([[10, { parent: 1, born: 100, name: 'spec' }], [11, { parent: 10, born: 101, name: 'sh' }], [12, { parent: 11, born: 102, name: 'git' }], [13, { parent: 10, born: 50, name: 'older' }]]);
  assert.deepEqual(descendantsOf(table, 10), [11, 12]);
});

test('a process that is no child of this run is not ended, however long the ledger says it runs', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-spec-watch-'));
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => {
    other.kill('SIGKILL');
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const ledger = path.join(folder, 'ends');
  fs.writeFileSync(ledger, line('start', other.pid ?? 0, 'a.spec.mts', Date.now()));
  // The run is another process than the one that started `other`.
  const watch = watchSpecs(ledger, process.pid + 1_000_000, { light: 1, heavy: 1, linger: 1, watch: 50 });
  await sleep(500);
  assert.equal(watch.stop(), 0);
  assert.equal(process.kill(other.pid ?? 0, 0), true);
});
