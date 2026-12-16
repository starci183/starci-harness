// convergeStack (stack/converge.mts) over a fake docker: a replicated-job converges once its current spec completed, an unchanged spec keeps the
// completion of its earlier run, and a job fails only when Swarm made its last attempt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { convergeStack } from '../stack/converge.mjs';
import type { DeployConfig } from '../stack/config.mjs';

const TAB = String.fromCodePoint(9);
const TEMPLATE = { ContainerSpec: { Image: 'demo/static-assets@sha256:1' }, RestartPolicy: { Condition: 'on-failure', MaxAttempts: 2 } };
const config = { stack: 'demo' } as DeployConfig; // reason: convergeStack reads the stack name alone

/** A docker whose one stack service is a job with the given task rows ([state, timestamp]). */
function docker(tasks: Array<[string, string]>, template: unknown = TEMPLATE) {
  let clock = Date.parse('2026-12-16T00:00:00Z');
  const spawn = (_command: string, args: readonly string[]) => {
    const out = (stdout: string) => ({ status: 0, stdout, stderr: '' });
    if (args[0] === 'service' && args[1] === 'ls') return out('demo_storage-init\n');
    if (args[0] === 'service' && args[1] === 'inspect') return out(JSON.stringify({ Spec: { Mode: { ReplicatedJob: { TotalCompletions: 1 } }, TaskTemplate: template } }));
    if (args[0] === 'service' && args[1] === 'ps') return out(tasks.map((_row, index) => `t${index}`).join('\n'));
    if (args[0] === 'inspect') return out(tasks.map(([state, at]) => `shutdown|${state}|${at}|exit 1${TAB}${JSON.stringify(template)}`).join('\n'));
    return out('');
  };
  return { spawn, now: () => clock, sleep: async (ms: number) => { clock += ms; } } as never;
}
const since = '2026-12-16T00:00:00Z';

test('a job converges once its current spec completed, and an earlier completion of the same spec counts', async () => {
  assert.equal((await convergeStack(docker([['complete', '2026-12-16T00:00:05Z']]), config, { since })).ok, true);
  assert.equal((await convergeStack(docker([['complete', '2026-12-01T00:00:05Z']]), config, { since })).ok, true, 'an unchanged statics image runs nothing again');
});

test('a job that keeps failing fails once its retries are spent, and stays pending while Swarm still retries', async () => {
  const spent = await convergeStack(docker([['failed', '2026-12-16T00:00:05Z'], ['failed', '2026-12-16T00:00:15Z'], ['failed', '2026-12-16T00:00:25Z']]), config, { since });
  assert.equal(spent.ok, false);
  assert.match(spent.lines.join('\n'), /FAILED[\s\S]*demo_storage-init: task failed/u);
  const retrying = await convergeStack(docker([['failed', '2026-12-16T00:00:05Z']]), config, { since, timeoutSeconds: 20 });
  assert.equal(retrying.ok, false);
  assert.match(retrying.lines.join('\n'), /TIMEOUT[\s\S]*job 0\/1 completed/u);
});
