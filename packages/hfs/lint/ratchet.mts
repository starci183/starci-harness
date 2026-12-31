// ratchet.mts - the lint ratchet (`lint-ratchet-raised` LINT_RATCHET_RAISED) of a branch whose profile runs lint as `report`: a commit there never adds lint findings to the
// files it touches. Each touched source file has no more ESLint error findings than at the base, and a new file has none; the findings it already
// carried stay report-only. Both versions of each touched file are linted as texts in place of the file (lintText with the file's path: lint/eslint-list.cts),
// through the side's installed config. A ratchet violation is an error finding, so it turns the gate red (gate-verdict.mts).
//   staged   `starci app check --ratchet`, asked by hand: the staged files (index content) against HEAD, the parent of the commit to be; in a merge only those that also differ from MERGE_HEAD
//   range    the pre-push hook and CI (the lint family of `starci app check` under the profile): the files the commits since the base touched (HEAD content)
//            against the base, the merge-base of HEAD with STARCI_BASE_REF (CI's pushed range), else with origin/<branch>, else HEAD^
import { runGit } from '../runtime/scripts/api/git/lib.mjs';
import { allChildren } from '../runtime/scripts/api/node/run-node.mjs';
import { SIDES } from '../runtime/scripts/hfs/slot/slots.mjs';
import { PACKAGES, PART_FILES, lintScopeOf, runLinter, type LintScope, type LintText, type LinterRunner } from './run.mjs';

export const LINT_RATCHET_RAISED = 'LINT_RATCHET_RAISED';

/** One touched file: app-relative path, its text at the base (null when it is new there) and its text now. */
export interface TouchedFile { file: string; base: string | null; current: string }
/** A ratchet finding: one touched file whose error count rose. */
export type RatchetFinding = { code: typeof LINT_RATCHET_RAISED; level: 'error'; path: string; message: string; rules: string[] };
/** The ratchet's answer: its findings, the files it compared and every tool error (a scope it could not lint: the check then exits 2). */
export interface RatchetResult { findings: RatchetFinding[]; compared: number; errors: string[] }

// reason: ESLint's json results come from the child and carry the message fields this module reads
type EslintResultJson = { messages?: { ruleId?: string | null; severity?: number; fatal?: boolean }[] };

const SOURCE = /\.(?:[cm]?[jt]sx?)$/u;
const git = (repoRoot: string, args: readonly string[]): string | null => {
  const run = runGit(args, { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 });
  return !run.error && run.status === 0 ? String(run.stdout ?? '') : null;
};
const lines = (text: string | null): string[] => (text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
const sha = (repoRoot: string, ref: string): string | null => git(repoRoot, ['rev-parse', '--verify', '-q', `${ref}^{commit}`])?.trim() || null;

/** The base the range ratchet compares with, and why: the merge-base of HEAD with STARCI_BASE_REF, else with origin/<branch>, else HEAD^; null for a root commit. */
export function ratchetBase(repoRoot: string, env: NodeJS.ProcessEnv, branch: string | null): { base: string | null; source: string } {
  const head = sha(repoRoot, 'HEAD');
  const named = env.STARCI_BASE_REF?.trim();
  for (const [ref, source] of [[named, 'STARCI_BASE_REF'], [branch === null ? undefined : `origin/${branch}`, `origin/${branch ?? ''}`]] as const) {
    if (ref === undefined || ref === '') continue;
    const merged = git(repoRoot, ['merge-base', 'HEAD', ref])?.trim();
    if (merged && merged !== head) return { base: merged, source: `the merge-base of HEAD with ${source}` };
  }
  const parent = sha(repoRoot, 'HEAD^1');
  return parent === null ? { base: null, source: 'a root commit: every file is new' } : { base: parent, source: 'HEAD^' };
}

/**
 * The base of the gate that judges what a lane brings (the gallery coupling and the UI audit): the merge-base of HEAD with STARCI_BASE_REF, else with origin/dev, else origin/main, so a lane's own
 * check judges the same diff the lane gate does (a detached merge of the lane into origin/dev, whose base is origin/dev). On `main` or `dev` themselves, or when none of those refs is
 * behind HEAD, it is the range ratchet's base. The origin/<branch> of the lane is deliberately skipped: once the lane is pushed it equals HEAD, and the base would fall to HEAD^, the last commit alone.
 */
export function landingBase(repoRoot: string, env: NodeJS.ProcessEnv, branch: string | null): { base: string | null; source: string } {
  if (branch !== 'main' && branch !== 'dev') {
    const head = sha(repoRoot, 'HEAD');
    const named = env.STARCI_BASE_REF?.trim();
    for (const ref of [named, 'origin/dev', 'origin/main']) {
      if (ref === undefined || ref === '') continue;
      const merged = git(repoRoot, ['merge-base', 'HEAD', ref])?.trim();
      if (merged && merged !== head) return { base: merged, source: `the merge-base of HEAD with ${ref}` };
      // a lane with no commit of its own yet sits on the ref's tip: its diff is the work tree alone, never the ref's history since an older one
      if (merged && merged === head) return { base: head, source: `HEAD, which ${ref} already holds (only uncommitted changes are judged)` };
    }
  }
  return ratchetBase(repoRoot, env, branch);
}

/** The text of `file` at `rev` (`:` the index), or null when it does not exist there. */
const textAt = (repoRoot: string, rev: string, file: string): string | null => git(repoRoot, ['show', `${rev}:${file}`]);

/** The touched source files of the commits base..HEAD (HEAD content), each with its text at the base; a root commit touches every file of HEAD. */
export function rangeTouched(repoRoot: string, base: string | null): TouchedFile[] {
  const names = base === null ? lines(git(repoRoot, ['ls-tree', '-r', '--name-only', 'HEAD'])) : lines(git(repoRoot, ['diff', '--name-only', '--no-renames', '--diff-filter=ACM', base, 'HEAD']));
  return names.filter((file) => SOURCE.test(file)).flatMap((file) => {
    const current = textAt(repoRoot, 'HEAD', file);
    return current === null ? [] : [{ file, base: base === null ? null : textAt(repoRoot, base, file), current }];
  });
}

/** The staged source files (index content), each with its text at HEAD, the parent of the commit being made. */
export function stagedTouched(repoRoot: string): TouchedFile[] {
  const head = sha(repoRoot, 'HEAD');
  // In a merge only what differs from both parents is this commit's own; the rest was judged when it landed.
  const merged = sha(repoRoot, 'MERGE_HEAD');
  const theirs = merged === null ? null : new Set(lines(git(repoRoot, ['diff', '--cached', '--name-only', '--no-renames', merged])));
  return lines(git(repoRoot, ['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=ACM'])).filter((file) => SOURCE.test(file) && (theirs === null || theirs.has(file))).flatMap((file) => {
    const current = textAt(repoRoot, '', file);
    return current === null ? [] : [{ file, base: head === null ? null : textAt(repoRoot, 'HEAD', file), current }];
  });
}

/** The error findings of one result, by rule. */
function errorsByRule(result: EslintResultJson | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const message of result?.messages ?? []) {
    if (message.severity !== 2 && message.fatal !== true) continue;
    const rule = message.ruleId ?? 'eslint-error';
    counts.set(rule, (counts.get(rule) ?? 0) + 1);
  }
  return counts;
}
const total = (counts: Map<string, number>): number => [...counts.values()].reduce((sum, count) => sum + count, 0);

/** The scope a touched file is linted in (be, fe or the root packages) and its path relative to that scope's folder. */
function scopeOf(file: string): { scope: string; relative: string } | null {
  const side = SIDES.find((candidate: string) => file.startsWith(`${candidate}/`));
  if (side !== undefined) return { scope: side, relative: file.slice(side.length + 1) };
  return file.startsWith(`${PACKAGES}/`) ? { scope: PACKAGES, relative: file } : null;
}

/**
 * The ratchet over `touched`: per scope (limited to `side` when given) the files the installed config selects, both texts of each linted, and a finding for
 * each file whose error count rose. `branch` names the profile in the message.
 */
export async function ratchetFindings({ repoRoot, touched, side, branch, run = runLinter }: {
  repoRoot: string; touched: readonly TouchedFile[]; side?: string | undefined; branch: string; run?: LinterRunner | undefined;
}): Promise<RatchetResult> {
  const byScope = new Map<string, Placed[]>();
  for (const file of touched) {
    const placed = scopeOf(file.file);
    if (placed === null || (side !== undefined && placed.scope !== side)) continue;
    byScope.set(placed.scope, [...(byScope.get(placed.scope) ?? []), { ...file, relative: placed.relative }]);
  }
  const answers = await allChildren([...byScope].map(([scope, files]) => async (): Promise<RatchetResult> => {
    let lintScope: LintScope;
    try { lintScope = await lintScopeOf({ repoRoot, side: scope }); }
    catch (error) { return { findings: [], compared: 0, errors: [`the lint ratchet cannot read the lint scope of ${scope}/: ${String((error as Error | undefined)?.message ?? error)}`] }; }
    const selected = files.filter(({ relative }) => lintScope.selects(relative));
    // each file is two texts, the base and the current one
    const step = PART_FILES / 2;
    const parts = Array.from({ length: Math.ceil(selected.length / step) }, (_, at) => selected.slice(at * step, (at + 1) * step));
    return folded(await allChildren(parts.map((part) => () => judgePart({ files: part, cwd: lintScope.cwd, scope, branch, run }))));
  }));
  return folded(answers);
}

const folded = (answers: readonly RatchetResult[]): RatchetResult => ({
  findings: answers.flatMap(({ findings }) => findings), errors: answers.flatMap(({ errors }) => errors), compared: answers.reduce((sum, { compared }) => sum + compared, 0),
});

/** A touched file with its path relative to the folder its scope is linted from. */
type Placed = TouchedFile & { relative: string };

/** Both texts of each file linted in one child, and a finding for each file whose error count rose. */
async function judgePart({ files, cwd, scope, branch, run }: { files: readonly Placed[]; cwd: string; scope: string; branch: string; run: LinterRunner }): Promise<RatchetResult> {
  const texts: LintText[] = files.flatMap(({ relative, base, current }) => [...(base === null ? [] : [{ file: relative, text: base }]), { file: relative, text: current }]);
  const linted = await run({ linter: 'eslint', cwd, files: [], texts, part: 'ratchet' });
  const results = (linted.results ?? []) as EslintResultJson[];
  if (linted.error !== undefined || results.length !== texts.length) {
    return { findings: [], compared: 0, errors: [`the lint ratchet could not lint ${scope}/: ${linted.error ?? `${String(results.length)} results for ${String(texts.length)} texts`}`] };
  }
  const findings: RatchetFinding[] = [];
  let at = 0;
  for (const { file, base } of files) {
    const before = base === null ? new Map<string, number>() : errorsByRule(results[at++]);
    const now = errorsByRule(results[at++]);
    if (total(now) <= total(before)) continue;
    const rules = [...now].filter(([rule, count]) => count > (before.get(rule) ?? 0)).map(([rule]) => rule).sort();
    const was = base === null ? 'it is new, so it carries none' : `${String(total(before))} at the base`;
    findings.push({ code: LINT_RATCHET_RAISED, level: 'error', path: file, rules,
      message: `${file}: ${String(total(now))} lint error finding(s), ${was}; on branch ${branch} lint reports, but a commit never adds lint findings to a file it touches (raised: ${rules.join(', ')})` });
  }
  return { findings, compared: files.length, errors: [] };
}
