// unfollowed.mts - the runs whose reads could not be recorded (recorded-reads.mts). Their verdict stands on the wide key, so any change of a package of the install or of the code of the
// harness judges them again. The output of a check names each with its reason and its seconds: what that rule costs is read there, not guessed (contexts/lane/cache/invalidated-by.yaml).
import type { HeavyRunFacts } from '../runtime/scripts/api/node/run-node.mjs';

/** One run that was judged: its name, why its verdict stands on more than it read, and how long it took. */
export interface UnfollowedRun { readonly name: string; readonly why: string; readonly seconds: number }

/** What a run answered and the seconds it worked: from its own clock when the governor kept one, so a wait in the line does not count. */
export async function timed<R>(work: () => Promise<R>, facts: (result: R) => HeavyRunFacts | undefined = () => undefined): Promise<{ result: R; seconds: number }> {
  const asked = Date.now();
  const result = await work();
  const { startedAt, endedAt } = facts(result) ?? {};
  return { result, seconds: startedAt === undefined || endedAt === undefined ? (Date.now() - asked) / 1000 : (endedAt - startedAt) / 1000 };
}

/** One line for the runs of `what`, slowest first, with their number and the sum of their seconds; none when there is none. */
function lineOf(what: string, runs: readonly UnfollowedRun[]): string[] {
  if (runs.length === 0) return [];
  const slowestFirst = [...runs].sort((left, right) => right.seconds - left.seconds || (left.name < right.name ? -1 : 1));
  const sum = runs.reduce((total, run) => total + run.seconds, 0);
  return [`  ${what}: ${String(runs.length)}, ${sum.toFixed(1)} s: ${slowestFirst.map((run) => `${run.name} ${run.seconds.toFixed(1)} s (${run.why.replaceAll(/\s+/gu, ' ')})`).join('; ')}`];
}

/** The line of the runs nobody could follow. `kind` names them: `project checks`. */
export const unfollowedLines = (kind: string, runs: readonly UnfollowedRun[]): string[] => lineOf(`${kind} that cannot be followed, judged again after a change of any package or of the harness`, runs);

/** The line of the runs whose verdict is never kept. */
export const unkeptLines = (kind: string, runs: readonly UnfollowedRun[]): string[] => lineOf(`${kind} judged on every run`, runs);
