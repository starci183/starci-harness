// plan.mts - the contract of a plan between @starci/hfs and the CLI that runs it (contexts/project/check-cache.md, "Orchestration"): the steps a verb hands over and what comes
// back. The CLI's orchestrator takes these shapes as they are; the adapters of the families are in cache/steps.mts.
import type { HeavyState } from './run-node.mjs';

/** What the check knows of a command that its words do not say. */
interface StepFacts {
  readonly label?: string;
  /** The environment of the child: `baseEnv` is the whole of it, `env` lies over it. */
  readonly baseEnv?: NodeJS.ProcessEnv | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly cacheMode?: 'cache' | 'no-cache' | undefined;
  readonly workers?: number | undefined;
  /** The folder whose source sizes the run, when it is not the one it runs in. */
  readonly workloadDir?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxOutputBytes?: number | undefined;
  readonly restartable?: boolean | undefined;
}

interface StepOrder {
  readonly id: string;
  /** The steps that must have ended, whatever they came to. */
  readonly after?: readonly string[] | undefined;
  readonly priority?: number | undefined;
}

/** A step that is one CLI command, with its arguments as a person would type them. */
export interface CommandStep extends StepOrder, StepFacts {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string | undefined;
  readonly judge?: undefined;
}

/** Runs more steps for a judge and gives their results in the order they were named. */
export type More = (steps: readonly CommandStep[]) => Promise<readonly StepResult[]>;

/** A step that decides: it starts no process, and what must run it hands to `more`. */
export interface JudgeStep extends StepOrder {
  readonly judge: (more: More) => Promise<unknown>;
  readonly command?: undefined;
}

export type PlanStep = CommandStep | JudgeStep;

/** What a step came to. */
export interface StepResult {
  readonly id: string;
  readonly state: HeavyState | 'skipped';
  /** What a command answered (`CommandOutcome`), or the judge. */
  readonly output: unknown;
  readonly reason?: string | undefined;
}

/** The CLI's orchestrator: runs a plan to the end of its last step. */
export type Orchestrate = (steps: readonly PlanStep[]) => Promise<readonly StepResult[]>;
