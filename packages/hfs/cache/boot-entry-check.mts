// boot-entry-check.mts - the boot entry check of `starci app check` (`be-boot-entry-failed`, contexts/code/be/injection/boot-entry.yaml): for each back-end app hfs.json
// `sides.be.apps[].boot` declares, the composition root a command of the app boots is composed for real, without listening (runtime/scripts/hfs/app-boot.mts).
// It runs inside the `checks` step, beside the project checks and the nivoos package checks, so it runs wherever the hfs gate runs: a project that switched the
// wiring gate off still has the entry it declared composed (the incident: wiring off, a provider injecting a token its module did not import, the stack seed
// down for forty minutes). Each app has a verdict of its own (cache/check-verdicts.mts, step `boot-entry`), keyed on its declared entry, the Node major and what composing it read
// (cache/recorded-reads.mts: the sources it loaded, the packages, the folders it resolved in, the harness code that composed it), so an edit composes the apps that load it and no other.
// A composition that could not be followed is keyed on the whole back end, `packages/`, `hfs.json`, the lockfile and the harness. A timeout reached no verdict and is never stored.
import fs from 'node:fs';
import path from 'node:path';
import { allChildren, childrenInTurn, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { appBootAsync, bootEntries, type BootEntry, type BootRepo, type BootResult } from '../runtime/scripts/hfs/app-boot.mjs';
import type { WiringFinding } from '../runtime/scripts/hfs/app-wiring.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { VerdictBook, verdictKey, VERDICT_FOLDER, wholeKey, type VerdictKey } from './check-verdicts.mjs';
import { withRecording } from './recorded-reads.mjs';
import { sideKey } from './side-key.mjs';
import type { CheckSession } from './types.mjs';
import { timed, unfollowedLines, type UnfollowedRun } from './unfollowed.mjs';

/** The step of the boot entry verdict in the records of check/build. */
export const BOOT_ENTRY_STEP = 'boot-entry';

/** hfs.json at `repoRoot`, or undefined when it cannot be read (the structure pass judges that). */
function declarationOf(repoRoot: string): BootRepo | undefined {
  try { return JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')) as BootRepo; } catch { return undefined; }
}

/** The key of one app's verdict: its declared entry; and, for a composition that was not followed, the back-end side and what else it may read. */
function keyOf(session: CheckSession, repoRoot: string, repo: BootRepo, entry: BootEntry): VerdictKey {
  const extra = { '#boot': JSON.stringify(entry), '#sides': String(repo.sides !== undefined) };
  let whole: ReturnType<VerdictKey['whole']> | undefined;
  const everything = (): ReturnType<VerdictKey['whole']> => {
    if (repo.sides === undefined) return verdictKey(session, ['.'], extra).whole();
    const side = sideKey(repoRoot, session.index, 'be');
    const base = verdictKey(session, ['packages', 'hfs.json'], { ...extra, '#side': side.key });
    return wholeKey(session, { key: base.key, inputs: [...base.inputs, ...side.inputs], captured: { ...base.captured, ...side.hashes } });
  };
  return { ...verdictKey(session, [], extra), whole: () => (whole ??= everything()) };
}

/** `repo` with `entry` as its only app. */
const onlyOf = (repo: BootRepo, entry: BootEntry): BootRepo => ({ ...repo, sides: { ...repo.sides, be: { ...repo.sides?.be, apps: (repo.sides?.be?.apps ?? []).filter((app) => app.name === entry.app) } } });

/** The result a verdict carries, or undefined when it cannot be read or judged nothing. */
function resultOf(message: string | undefined): Pick<BootResult, 'findings' | 'states'> | undefined {
  try {
    const result = JSON.parse(message ?? '') as BootResult;
    return Array.isArray(result.findings) && Array.isArray(result.states) && judged(result) ? result : undefined;
  } catch { return undefined; }
}

const finding = (item: WiringFinding): CheckFinding => ({ code: item.code, level: item.level, path: item.path, message: item.message });

/** The lines of a result, one per declared app: `boot entry <app>: green|red|not judged`. */
const linesOf = (result: Pick<BootResult, 'states'>, reused: boolean): string[] => result.states.map(({ app, state }) => `  boot entry ${app}: ${state}${reused ? ' (reused, nothing it reads changed)' : ''}`);

/** True when the wiring was judged: a worker that died, ran out of time or failed before it is `not judged`, which says nothing about the tree and is kept nowhere. */
const judged = (result: Pick<BootResult, 'states'> & Partial<Pick<BootResult, 'loaded'>>): boolean => result.loaded !== null && result.states.every(({ state }) => state !== 'not judged');

/**
 * Runs the declared boot entries: their findings (a Nest wiring error, an error; a failure outside the wiring, a warning) and one line per app. With a `session`, an app whose key is unchanged
 * takes the verdict recorded for it; `boot` replaces the run (a spec's seam). An app that declares none runs nothing and its stale verdicts are dropped.
 */
export async function runBootEntryChecks({ repoRoot, session, execute, boot }: { repoRoot: string; session?: CheckSession | undefined; execute?: HeavyNodeRun | undefined; boot?: ((repo: BootRepo) => Promise<BootResult> | BootResult) | undefined }): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const repo = declarationOf(repoRoot);
  const book = session === undefined ? undefined : new VerdictBook(session, BOOT_ENTRY_STEP, session.decide('hfs').mode === 'diff');
  if (repo === undefined || bootEntries(repo).length === 0) {
    if (session !== undefined && session.records(VERDICT_FOLDER).some((record) => record.step === BOOT_ENTRY_STEP)) book?.finish();
    return { findings: [], lines: [] };
  }
  const findings: CheckFinding[] = [];
  const lines: string[] = [];
  const unfollowed: UnfollowedRun[] = [];
  const children = childrenInTurn();
  // Each boot has its own process and recording. Let the CLI allocate slots, then report in declaration order.
  const results = await allChildren(bootEntries(repo).map((entry) => async () => {
    const id = `${BOOT_ENTRY_STEP}/${entry.app}`;
    const key = session === undefined ? undefined : keyOf(session, repoRoot, repo, entry);
    const held = key === undefined ? undefined : resultOf(book?.held(id, key)?.message);
    if (held !== undefined) return { held };
    // A verdict that will rest on the whole back end rests on it as it was before the run.
    key?.whole();
    const one = onlyOf(repo, entry);
    const ran = await children.of(() => timed(() => withRecording(async (recording) => {
      const result = await (boot === undefined ? appBootAsync({ repoRoot, repo: one, execute: session === undefined ? execute : recording.heavy(execute) }) : boot(one));
      const reads = session === undefined || boot !== undefined ? undefined : recording.reads(session, {});
      // Hash the inputs now. An untracked file can change while another boot is still running.
      if (key !== undefined && judged(result)) book?.put(id, key, { red: result.findings.some((item) => item.level === 'error'), message: JSON.stringify({ findings: result.findings, states: result.states }) }, false, reads);
      else book?.forget(id);
      return { result, reads };
    })));
    return { entry, ran };
  }));
  for (const answer of results) {
    if (answer.held !== undefined) {
      findings.push(...answer.held.findings.map(finding));
      lines.push(...linesOf(answer.held, true));
      continue;
    }
    const { entry, ran } = answer;
    if (ran === undefined) continue;
    const { result: { result, reads }, seconds } = ran;
    if (reads !== undefined && 'untraced' in reads) unfollowed.push({ name: entry.app, why: reads.untraced, seconds });
    findings.push(...result.findings.map(finding));
    lines.push(...linesOf(result, false));
  }
  book?.finish();
  children.end();
  lines.push(...unfollowedLines('boot entries', unfollowed));
  return { findings, lines };
}
