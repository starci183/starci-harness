// node-apart.mts - a spec's native child that does not block the spec's thread, so children that are independent of each other run side by side.
import { execFile } from 'node:child_process';
import type { CommandStep, StepResult } from '../../runtime/scripts/api/node/plan.mjs';
import type { HeavyNodeRequest, HeavyNodeRun } from '../../runtime/scripts/api/node/run-node.mjs';
import { outcomeStep } from './orchestrate.mts';

/** `node <args>` of a request, answered as the blocking transport answers it. */
export const nodeApart: HeavyNodeRun = (request) => new Promise((resolve) => {
  const options = { cwd: request.cwd, env: request.env ?? process.env, maxBuffer: request.maxBuffer, encoding: 'utf8' as const, windowsHide: true, ...(request.timeoutMs === undefined ? {} : { timeout: request.timeoutMs }) };
  const child = execFile(process.execPath, [...request.args], options, (error, stdout, stderr) => {
    const status = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
    resolve({ status, signal: error?.signal ?? null, stdout, stderr, ...(error !== null && typeof error.code !== 'number' ? { error: error as NodeJS.ErrnoException } : {}) });
  });
  for (const stream of ['stdout', 'stderr'] as const) child[stream]?.on('data', (text: string) => request.onOutput?.(Buffer.from(text), stream));
});

/** A command step run natively as `nativeCommand` (orchestrate.mts) runs it, without blocking: only `npm exec -- node <file>` has a native form. */
export const commandApart = async (step: CommandStep): Promise<StepResult> => {
  const at = step.args.indexOf('--');
  if (step.command !== 'npm exec' || step.args[at + 1] !== 'node') throw new Error(`this spec runs no ${step.command} ${step.args.join(' ')}`);
  const kind = step.args[step.args.indexOf('--kind') + 1] as HeavyNodeRequest['kind'];
  return outcomeStep(step.id, await nodeApart({ kind, label: step.id, args: step.args.slice(at + 2), cwd: step.cwd ?? '.', env: { ...step.baseEnv, ...step.env }, maxBuffer: step.maxOutputBytes ?? 1024 * 1024, timeoutMs: step.timeoutMs }));
};
