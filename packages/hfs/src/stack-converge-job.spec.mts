// convergeStack (stack/converge.mts) over a fake docker: a replicated-job converges once its current spec completed, an unchanged spec keeps the
// completion of its earlier run, and a job fails only when Swarm made its last attempt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { convergeStack } from '../stack/converge.mjs';
import type { DeployConfig } from '../stack/config.mjs';

const TAB = String.fromCodePoint(9);
const TEMPLATE = { ContainerSpec: { Image: 'demo/static-assets@sha256:1' }, RestartPolicy: { Condition: 'on-failure', MaxAttempts: 2 } };
const config = { stack: 'demo' } as DeployConfig; // reason: convergeStack reads the stack name alone

/** A docker whose one stack service is a job with the given task rows ([state, timestamp]), whose tasks hold the spec `ran`. */
function docker(tasks: Array<[string, string]>, template: unknown = TEMPLATE, ran: unknown = template) {
  let clock = Date.parse('2026-12-16T00:00:00Z');
  const spawn = (_command: string, args: readonly string[]) => {
    const out = (stdout: string) => ({ status: 0, stdout, stderr: '' });
    if (args[0] === 'service' && args[1] === 'ls') return out('demo_storage-init\n');
    if (args[0] === 'service' && args[1] === 'inspect') return out(JSON.stringify({ Spec: { Mode: { ReplicatedJob: { TotalCompletions: 1 } }, TaskTemplate: template } }));
    if (args[0] === 'service' && args[1] === 'ps') return out(tasks.map((_row, index) => `t${index}`).join('\n'));
    if (args[0] === 'inspect') return out(tasks.map(([state, at]) => `shutdown|${state}|${at}|exit 1${TAB}${JSON.stringify(ran)}`).join('\n'));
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

test('the defaults docker fills into the inspected service alone do not hide a completed job, and another spec still does', async () => {
  // As docker 26 answers: `service inspect` fills the defaults in, `inspect --type task` shows the spec as it was sent.
  const filled = { ...TEMPLATE, ContainerSpec: { ...TEMPLATE.ContainerSpec, DNSConfig: {}, StopGracePeriod: 10_000_000_000 }, Runtime: 'container' };
  const done: Array<[string, string]> = [['complete', '2026-12-16T00:00:05Z']];
  assert.equal((await convergeStack(docker(done, filled, TEMPLATE), config, { since })).ok, true);
  const pending = async (template: unknown, ran: unknown) => (await convergeStack(docker(done, template, ran), config, { since, timeoutSeconds: 20 })).lines.join('\n');
  const older = { ...TEMPLATE, ContainerSpec: { Image: 'demo/static-assets@sha256:0' } };
  assert.match(await pending(filled, older), /job 0\/1 completed/u, 'an earlier image');
  assert.match(await pending({ ...filled, ContainerSpec: { ...filled.ContainerSpec, StopGracePeriod: 30_000_000_000 } }, TEMPLATE), /job 0\/1 completed/u, 'a field the new spec sets to something else');
  assert.match(await pending(filled, { ...TEMPLATE, ForceUpdate: 1 }), /job 0\/1 completed/u, 'a field the new spec dropped');
});
