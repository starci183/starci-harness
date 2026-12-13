// cache-verify-lock.mts - the verify lock of the release check (`starci app check --release`). The release check reuses the
// warm committed cache by default: it runs diff-only at the release commit, whose cache main's CI already verified. The managed cache-verify.yml (sharded like ci.yml, one job per
// family, each `app check --fresh --gate <family>`) proves that trust: nightly on the default branch, and on `workflow_dispatch` on any branch, for that branch's head.
// The gate reads the verify runs that speak for the release: those of the default branch and those of the release's own sha (any branch). The newest finished one decides:
//   open      it is green (a green verify of this very sha, dispatched on `dev` or a candidate, outranks an older red run of main), or the app has none yet
//   locked    it is red: HFS_CHECK_CACHE_VERIFY_LOCKED, naming its run, until a newer green one (a newer red verify of main locks again)
//   unread    GitHub could not be read: HFS_CHECK_CACHE_VERIFY_LOCKED too, since a release never trusts the cache blind
//   partial   it is red, but its shard verdicts (cache-verify-verdict.mts) prove it red only because some families' checks failed, with no forged or rewritten
//             record: the release reuses every other family and runs those fresh (`--fresh-gate`); any doubt stays `locked`
// A locked or unread verify never refuses the release: the check runs fresh instead (gate.mts cachePlan, its app-check row with --fresh). An explicit
// `--fresh` reads no verify at all. `--full` no longer means fresh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SpawnResult, VerbContext } from './index.mjs';
import type { FamilyId } from '../cache/types.mjs';
import { partialTrust, VERDICT_ARTIFACT_PREFIX, type VerifyJob } from './cache-verify-verdict.mjs';

/** The code of a release refused by a red or unreadable nightly verify. */
export const VERIFY_LOCKED = 'HFS_CHECK_CACHE_VERIFY_LOCKED';
/** The managed workflow of the nightly verify. */
export const VERIFY_WORKFLOW = 'cache-verify.yml';

const FIELDS = 'databaseId,status,conclusion,url,createdAt,headSha';

/** A run of the verify workflow as `gh run list --json` answers it. */
export interface VerifyRun { databaseId?: number | string; status?: string; conclusion?: string; url?: string; createdAt?: string; headSha?: string }

/** Where the lock stands, and the line the gate prints. */
export interface VerifyLock {
  readonly state: 'open' | 'locked' | 'unread' | 'partial';
  readonly line: string;
  /** For `locked`: the red run, whose verdicts `readVerifyLock` may still read. */
  readonly run?: VerifyRun;
  /** For `partial`: the families the release runs fresh. */
  readonly distrust?: readonly FamilyId[];
}

/**
 * The lock over the runs `gh` listed: `main` are the runs of the default branch, `sameSha` the runs of the release's own sha on any branch. A cancelled, skipped or
 * running run is no verdict; the newest finished run of both lists decides. Pure.
 */
export function lockOf(main: readonly VerifyRun[] | null, sameSha: readonly VerifyRun[] = [], sha?: string): VerifyLock {
  if (main === null) return { state: 'unread', line: `${VERIFY_LOCKED}: the runs of ${VERIFY_WORKFLOW} cannot be read; a release never trusts the cache without the cache verify, so it runs fresh (gh auth status)` };
  const ids = new Set<string>();
  const finished = [...main, ...sameSha].filter((row) => row.status === 'completed' && row.conclusion !== 'cancelled' && row.conclusion !== 'skipped')
    .filter((row) => row.databaseId === undefined || !ids.has(String(row.databaseId)) && ids.add(String(row.databaseId)))
    .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? '') || Number(b.databaseId) - Number(a.databaseId));
  const newest = finished[0];
  if (newest === undefined) return { state: 'open', line: `cache verify   no finished ${VERIFY_WORKFLOW} run yet: the gate trusts the cache main's CI verified` };
  const own = sha !== undefined && newest.headSha === sha ? ' for this sha' : '';
  if (newest.conclusion === 'success') return { state: 'open', line: `cache verify   green${own} (${newest.url ?? String(newest.databaseId)})` };
  return { state: 'locked', run: newest, line: `${VERIFY_LOCKED}: the newest cache verify${own} concluded ${newest.conclusion ?? 'unknown'} (${newest.url ?? String(newest.databaseId)}); the release check runs fresh until a verify is green for this sha (or a newer verify of main is): fix the record it names and dispatch ${VERIFY_WORKFLOW} on the release branch` };
}

/** gh's answer for a workflow file the default branch does not hold yet: HTTP 404 naming the workflow, on its error stream or in its output. */
function isWorkflowNotOnDefaultBranch(answer: Partial<SpawnResult> & { status: number | null }): boolean {
  if (answer.status === 0) return false;
  const text = `${String(answer.stderr ?? '')}\n${String(answer.stdout ?? '')}`;
  return /HTTP 404\b/u.test(text) && text.includes(`workflow ${VERIFY_WORKFLOW} not found on the default branch`);
}

/** The runs `gh run list` answered for `args`, or null when gh could not answer. */
function listRuns(ctx: VerbContext, args: readonly string[]): VerifyRun[] | null {
  let answer: Partial<SpawnResult> & { status: number | null };
  try { answer = ctx.spawn('gh', ['run', 'list', '--workflow', VERIFY_WORKFLOW, ...args, '--limit', '20', '--json', FIELDS], { cwd: ctx.cwd, env: ctx.env }); } catch { answer = { status: null }; }
  // GitHub answers 404 for a workflow its default branch does not hold yet (an app whose first release brings cache-verify.yml to main):
  // no verify has run, which is the "none yet" case, not an unreadable one.
  if (!answer.error && isWorkflowNotOnDefaultBranch(answer)) return [];
  if (answer.error || answer.status !== 0) return null;
  try {
    const rows: unknown = JSON.parse(String(answer.stdout));
    return Array.isArray(rows) ? (rows as VerifyRun[]) : null;
  } catch {
    return null;
  }
}

/** The jobs of a run (`gh run view --json jobs`), or null when gh cannot answer. */
function readJobs(ctx: VerbContext, id: string): VerifyJob[] | null {
  let answer: Partial<SpawnResult> & { status: number | null };
  try { answer = ctx.spawn('gh', ['run', 'view', id, '--json', 'jobs'], { cwd: ctx.cwd, env: ctx.env }); } catch { return null; }
  if (answer.error || answer.status !== 0) return null;
  try {
    const parsed: unknown = JSON.parse(String(answer.stdout));
    const jobs = (parsed as { jobs?: unknown } | null)?.jobs;
    return Array.isArray(jobs) ? (jobs as VerifyJob[]) : null;
  } catch { return null; }
}

/** The text of every shard verdict a run uploaded (`gh run download --pattern`), or null when gh cannot fetch them (none uploaded included). */
function readVerdicts(ctx: VerbContext, id: string): string[] | null {
  let folder: string | undefined;
  try {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-verify-verdicts-'));
    const answer = ctx.spawn('gh', ['run', 'download', id, '--pattern', `${VERDICT_ARTIFACT_PREFIX}*`, '--dir', folder], { cwd: ctx.cwd, env: ctx.env });
    if (answer.error || answer.status !== 0) return null;
    const texts: string[] = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory()) return null;
      for (const file of fs.readdirSync(path.join(folder, entry.name))) texts.push(fs.readFileSync(path.join(folder, entry.name, file), 'utf8'));
    }
    return texts;
  } catch { return null; } finally { if (folder !== undefined) fs.rmSync(folder, { recursive: true, force: true }); }
}

/** A locked verify, read further: `partial` when its verdicts prove it red only because some families' checks failed, else the lock it was. Never throws. */
export function refineLock(ctx: VerbContext, lock: VerifyLock, read: { jobs: typeof readJobs; verdicts: typeof readVerdicts } = { jobs: readJobs, verdicts: readVerdicts }): VerifyLock {
  const run = lock.run;
  if (lock.state !== 'locked' || run === undefined || run.databaseId === undefined || run.headSha === undefined) return lock;
  const id = String(run.databaseId);
  const trust = partialTrust(run.headSha, read.jobs(ctx, id), read.verdicts(ctx, id));
  if (trust.families === undefined) return { ...lock, line: `${lock.line} (no partial trust: ${trust.reason})` };
  return { state: 'partial', run, distrust: trust.families, line: `cache verify   ${run.url ?? id} is ${trust.line}: the release reuses every other family and runs ${trust.families.join(', ')} fresh` };
}

/** The lock of a release: the verify runs of the app's default branch and, with `sha`, those of the release's own sha on any branch. */
export function readVerifyLock(ctx: VerbContext, defaultBranch: string, sha?: string): VerifyLock {
  const main = listRuns(ctx, ['--branch', defaultBranch]);
  if (main === null) return lockOf(null);
  // A sha whose runs cannot be read speaks for nothing: the default branch alone decides.
  const own = sha === undefined ? [] : listRuns(ctx, ['--commit', sha]) ?? [];
  return refineLock(ctx, lockOf(main, own, sha));
}
