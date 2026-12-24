// What a request of a family becomes in the plan of `app check` (cache/steps.mts): one CLI command with the facts its words do not say, and what the CLI answers read back as the
// child it ran.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { asOneStep, childOf, commandStep, nodeStep } from '../cache/steps.mjs';
import type { CommandStep } from '../runtime/scripts/api/node/plan.mjs';
import { shellArgv } from '../cache/parity-family.mjs';
import { nativeCommand, nativeOrchestrate, orchestrateWith, outcomeStep } from './fixtures/orchestrate.mts';

const cwd = path.resolve('app');
const env = { PATH: 'p' };

test('a node child is `npm exec -- node <file>` of its kind, with its environment, limits and label beside it', () => {
  const step = nodeStep({ kind: 'eslint', label: 'app check lint be 1/2', cwd, args: ['list.cjs', 'job.json'], env: { ...env, NODE_OPTIONS: '--require "x.cjs"' }, cacheMode: 'cache', workers: 2, workloadDir: 'be', timeoutMs: 5000, maxBuffer: 1024, restartable: false });
  assert.deepEqual([step.command, step.args, step.cwd], ['npm exec', ['--kind', 'eslint', '--', 'node', 'list.cjs', 'job.json'], cwd]);
  assert.deepEqual([step.id, step.label, step.cacheMode, step.workers, step.workloadDir, step.timeoutMs, step.maxOutputBytes, step.restartable], ['app check lint be 1/2', 'app check lint be 1/2', 'cache', 2, 'be', 5000, 1024, false]);
  assert.deepEqual(step.env, { NODE_OPTIONS: '--require "x.cjs"' });
  assert.deepEqual(nodeStep({ kind: 'tsc', label: 'tsc', cwd, args: ['tsc.js'], env, maxBuffer: 1 }).env, { NODE_OPTIONS: '' }, 'an environment that names none gets none of this process');
});

test('a command is the CLI command of its name where there is one, and is never stopped to be measured', () => {
  const words = (argv: readonly string[], kind: 'build' | 'install' = 'build'): string => { const step = commandStep({ kind, label: 'x', cwd, argv, env }); assert.equal(step.restartable, false); return [step.command, ...step.args].join(' '); };
  assert.equal(words(['npm', 'run', 'codegen']), 'npm run codegen --kind appBuild');
  assert.equal(words(['npm', 'run', 'build', '--force']), 'npm run build --kind appBuild -- --force');
  assert.equal(words(['npm', 'ci'], 'install'), 'npm ci');
  assert.equal(words([process.execPath, 'scripts/check.mjs', '--all']), 'npm exec --kind appBuild -- node scripts/check.mjs --all');
  assert.match(words(['helm', 'lint', 'charts/x'], 'install'), /^npm exec --kind install -- node \S+command-worker\.mjs helm lint charts\/x$/u);
});

test('a command npm does not hold runs through the worker with its output and its exit; one that is not installed is an exit too', async () => {
  const run = async (argv: readonly string[]) => childOf(await nativeCommand(commandStep({ kind: 'build', label: 'ci step', cwd: process.cwd(), argv, env: process.env })));
  const shell = await run(shellArgv('echo one&& exit 3'));
  assert.deepEqual([shell.status, shell.stdout.trim(), shell.error], [3, 'one', undefined]);
  const missing = await run(['starci-no-such-program']);
  assert.equal(missing.status, 127);
  assert.match(missing.stderr, /starci-no-such-program/u);
});

test('the answer of a command is read as the child it ran', () => {
  const ran = childOf({ id: 'x', state: 'failed', reason: 'exit 1', output: { exitCode: 1, stdout: 'out', stderr: 'err', peakMb: 321, workers: 6, startedAt: '2026-01-01T00:01:00.000Z', endedAt: '2026-01-01T00:02:00.000Z' } });
  assert.deepEqual(ran, { status: 1, signal: null, stdout: 'out', stderr: 'err', error: undefined, peakMb: 321, workers: 6, startedAt: Date.parse('2026-01-01T00:01:00.000Z'), endedAt: Date.parse('2026-01-01T00:02:00.000Z'), state: 'failed' });
  const none = { exitCode: null, stdout: '', stderr: '', peakMb: null, workers: null, startedAt: null, endedAt: null };
  assert.equal(childOf({ id: 'x', state: 'measured', output: none }).state, 'measured');
  assert.equal(childOf({ id: 'x', state: 'failed', reason: 'overflow', output: none }).error?.code, 'CLI_TOOL_INCOMPLETE');
  const late = childOf({ id: 'x', state: 'stopped', reason: 'timeout', output: none });
  assert.deepEqual([late.error?.code, late.state], ['ETIMEDOUT', 'failed'], 'a deadline is the verdict of whoever set it, not an interrupted run');
  assert.equal(childOf({ id: 'x', state: 'stopped', reason: 'interrupted', output: none }).state, 'stopped');
});

test('a step the CLI refused has no child: it throws with the code of the refusal', () => {
  const codeOf = (reason: string): unknown => { try { childOf({ id: 'x', state: 'failed', reason, output: undefined }); return 'no throw'; } catch (error) { return [(error as { code?: unknown }).code, (error as { exitCode?: unknown }).exitCode]; } };
  assert.deepEqual(codeOf('HOST_HELD: the host is held'), ['HOST_HELD', 75]);
  assert.deepEqual(codeOf('NPM_NO_LOCKFILE: no lockfile'), ['NPM_NO_LOCKFILE', undefined]);
  assert.deepEqual(codeOf('spawn failed'), ['CLI_TOOL_INCOMPLETE', undefined]);
});

test('a verb whose children need no order hands them over as one judge, and its answer or error comes back', async () => {
  const seen: CommandStep[] = [];
  const orchestrate = orchestrateWith(async (step) => { seen.push(step); return outcomeStep(step.id, { status: 0, signal: null, stdout: 'answer', stderr: '' }); });
  assert.equal(await asOneStep(orchestrate, 'emit', async (execute) => (await execute({ kind: 'tsc', label: 'emit api', cwd, args: ['worker.mjs'], env, maxBuffer: 1 })).stdout), 'answer');
  assert.deepEqual(seen.map((step) => step.id), ['emit api']);
  const broken = new Error('broken');
  await assert.rejects(asOneStep(nativeOrchestrate, 'emit', async () => { throw broken; }), (error) => error === broken);
  await assert.rejects(asOneStep(undefined, 'emit', async () => 1), { code: 'HFS_NODE_GOVERNOR_MISSING' });
});
