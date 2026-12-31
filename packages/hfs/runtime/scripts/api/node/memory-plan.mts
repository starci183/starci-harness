// memory-plan.mts - the memory plan an app check runs under, as starci-harness hands it (STARCI_MEMORY_PLAN, cli/src/shared/heavy/memory-plan.ts): the
// heap of the check's own process, sized from the app's scope. It says nothing of the memory free on the host: how many children run together is the CLI's
// pool's to decide, and how many files one ESLint child judges is the child's own heap's (lint/eslint-list.cts).

/** The environment variable that carries the plan. */
export const MEMORY_PLAN_ENV = 'STARCI_MEMORY_PLAN';

/** The parts of the plan this package reads. */
export interface PlanInForce {
  readonly parentMb: number;
}

/** The plan in force for this process; undefined without one or when it does not read as one. */
export function planInForce(env: NodeJS.ProcessEnv = process.env): PlanInForce | undefined {
  const text = env[MEMORY_PLAN_ENV];
  if (text === undefined || text === '') return undefined;
  try {
    const plan = JSON.parse(text) as Partial<PlanInForce>;
    if (typeof plan.parentMb !== 'number') return undefined;
    return plan as PlanInForce;
  } catch {
    return undefined;
  }
}

/** The plan in one clause for an out-of-memory message (`the memory plan in force: parent 5632 MB`); empty without one. */
export function planClause(env: NodeJS.ProcessEnv = process.env): string {
  const plan = planInForce(env);
  if (plan === undefined) return '';
  return `the memory plan in force: parent ${String(plan.parentMb)} MB (starci app check --explain prints it whole)`;
}
