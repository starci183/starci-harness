// The CLI's orchestrator as a spec needs it: a step starts once the steps it is after have ended, a judge gets `more`, and a command is run by the node or the command seam of
// the spec. The real one is the CLI's (shared/orchestrate), proved there; this one holds only what a plan of this package may rely on.
import type { CommandStep, Orchestrate, PlanStep, StepResult } from '../../runtime/scripts/api/node/plan.mjs';
import type { HeavyNodeRequest, HeavyNodeResult } from '../../runtime/scripts/api/node/run-node.mjs';
import { nativeTestNode } from './heavy-node.mts';

const iso = (at: number | undefined): string | null => (at === undefined ? null : new Date(at).toISOString());

/** What the CLI answers for a child: the `data` of the command's envelope beside the state of its run. */
export const outcomeStep = (id: string, ran: HeavyNodeResult): StepResult => ({
  id, state: ran.state ?? (ran.status === 0 ? 'passed' : 'failed'), ...(ran.error === undefined ? {} : { reason: ran.error.code === 'ETIMEDOUT' ? 'timeout' : ran.error.message }),
  output: { exitCode: ran.status, stdout: ran.stdout, stderr: ran.stderr, peakMb: ran.peakMb ?? null, workers: ran.workers ?? null, startedAt: iso(ran.startedAt), endedAt: iso(ran.endedAt) },
});

/** Runs a command step natively: only `npm exec -- node <file>` has a native form here. */
export const nativeCommand = async (step: CommandStep): Promise<StepResult> => {
  const at = step.args.indexOf('--');
  if (step.command !== 'npm exec' || step.args[at + 1] !== 'node') throw new Error(`this spec runs no ${step.command} ${step.args.join(' ')}`);
  const kind = step.args[step.args.indexOf('--kind') + 1] as HeavyNodeRequest['kind'];
  return outcomeStep(step.id, await nativeTestNode({ kind, label: step.id, args: step.args.slice(at + 2), cwd: step.cwd ?? '.', env: { ...step.baseEnv, ...step.env }, maxBuffer: step.maxOutputBytes ?? 1024 * 1024, timeoutMs: step.timeoutMs }));
};

/** An orchestrator whose commands `command` runs; `seen` gets every step in the order it started. */
export const orchestrateWith = (command: (step: CommandStep) => Promise<StepResult>, seen: PlanStep[] = []): Orchestrate => async (steps) => {
  const known = new Map(steps.map((step) => [step.id, step]));
  const results = new Map<string, Promise<StepResult>>();
  const start = (step: PlanStep): Promise<StepResult> => {
    const running = results.get(step.id);
    if (running !== undefined) return running;
    const result = (async (): Promise<StepResult> => {
      await Promise.all((step.after ?? []).map((id) => { const other = known.get(id); if (other === undefined) throw new Error(`${step.id} is after ${id}, which is no step`); return start(other); }));
      seen.push(step);
      try {
        if (step.judge === undefined) return await command(step);
        const output = await step.judge((more) => Promise.all(more.map(async (one) => { seen.push(one); return command({ ...one, priority: one.priority ?? step.priority }); })));
        return { id: step.id, state: (output as { ok?: unknown } | undefined)?.ok === false ? 'failed' : 'passed', output };
      } catch (error) {
        return { id: step.id, state: 'failed', output: undefined, reason: (error as Error).message };
      }
    })();
    results.set(step.id, result);
    return result;
  };
  return Promise.all(steps.map(start));
};

export const nativeOrchestrate = orchestrateWith(nativeCommand);
