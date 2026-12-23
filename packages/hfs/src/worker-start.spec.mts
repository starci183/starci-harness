// proves: BE_WORKER_START_EXIT
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import ts from 'typescript';
import { workerStartFindings } from '../runtime/scripts/hfs/rules/worker-start.mjs';
import { workerMain } from '../scaffold/add-worker.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const judge = (t: TestContext, main: string, kind = 'worker', boots = true): string[] => {
  const root = mkdtemp(t, 'worker-start-');
  const file = 'be/apps/jobs/src/main.ts';
  fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), boots ? `const boot = () => NestFactory.createApplicationContext(AppModule)\n${main}` : main);
  // reason: the rule reads only sides.be.apps of the resolved declaration.
  return workerStartFindings({ repoRoot: root, files: [file], repo: { sides: { be: { apps: [{ name: 'jobs', kind }] } } } as never, ts }).map((finding) => finding.code);
};

test('BE_WORKER_START_EXIT: a start failure that ends the process passes, as a promise catch or a catch block', (t) => {
  assert.deepEqual(judge(t, 'boot().catch((error) => { log(error); process.exit(1) })'), []);
  assert.deepEqual(judge(t, 'const run = async () => { try { await boot() } catch (error) { log(error); process.exit(2) } }; void run()'), []);
});

test('BE_WORKER_START_EXIT: an exit code alone, exit 0, or an exit outside the failure handler is refused', (t) => {
  for (const main of ['boot().catch(() => { process.exitCode = 1 })', 'boot().catch(() => process.exit(0))', 'void boot(); process.on("SIGTERM", () => process.exit(1))', 'void boot()']) assert.deepEqual(judge(t, main), ['BE_WORKER_START_EXIT'], main);
});

test('BE_WORKER_START_EXIT: an api app is not judged', (t) => { assert.deepEqual(judge(t, 'boot().catch(() => { process.exitCode = 1 })', 'api'), []); });

test('BE_WORKER_START_EXIT: an entry that boots no application is not judged', (t) => { assert.deepEqual(judge(t, 'serveCells()', 'worker', false), []); });

test('the worker `starci app add worker` writes passes', (t) => { assert.deepEqual(judge(t, workerMain(), 'worker', false), []); });
