// project-checks.mts - the `checks` step of `starci app check` (`project-check-failed`, contexts/lane/lint/own-rule-engine.yaml): the project checks the project's extension manifest declares
// (`ext/manifest.json` `checks`, each { id, run, why } with `run` the program path), which the step runs with the Node that runs the
// check, from the app root, through the heavy governor (a `build` child of the step's parity port), one after another in declaration order. A check
// is green when it exits 0 and red otherwise: its finding HFS_PROJECT_CHECK_FAILED names the check, its file, its exit and the last lines it
// printed. A check reads what it reads (the tree, a generated file, the network), so by default no cache key could hold its verdict: it runs on every run that
// selects hfs, never reused. A check that DECLARES what it reads (`reads`: tracked files or folders; `refs`: git revisions `<ref>:<path>` whose object it compares the tree with) is scoped: its verdict
// is a record of check/build (cache/check-verdicts.mts) keyed on the content of those tracked paths, the objects the refs name, its own file, the Node major and what its run read besides (the
// packages it loaded, its helpers: cache/recorded-reads.mts; the harness version and the whole lockfile when the run could not be followed), and an unchanged key reuses it (a check whose
// verdict hangs on the network, the clock or the environment must not declare reads). The shape of the declaration is judged with the rest of the manifest (scripts/lib/project-ext.mts, `ext-invalid`).
import fs from 'node:fs';
import path from 'node:path';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { hashText } from './hash.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { judgeChecks, PROJECT_EXT_API, PROJECT_EXT_MANIFEST, PROJECT_EXT_SCHEMA, type ExtCheck } from '../runtime/scripts/lib/project-ext.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { codeOf, judgedByItself, revisionSha, under, VerdictBook, verdictKey, type VerdictKey } from './check-verdicts.mjs';
import { withRecording } from './recorded-reads.mjs';
import { timed, unfollowedLines, unkeptLines, type UnfollowedRun } from './unfollowed.mjs';
import type { CheckSession } from './types.mjs';
import type { CommandRun } from './steps.mjs';

/** The finding of a project check that failed or could not run. */
export const PROJECT_CHECK_FAILED = 'HFS_PROJECT_CHECK_FAILED';
/** The most lines of a red check's output its finding carries. */
const TAIL_LINES = 20;

/** One check the manifest declares: its id, the file it runs and why the project keeps it. */
export type ProjectCheck = ExtCheck;

/** The step of a project check's verdict in the records of check/build. */
export const PROJECT_CHECK_STEP = 'project-check';

/** The checks ext/manifest.json `checks` declares at `repoRoot`, in order; none when it declares none or cannot be read (`ext-invalid` judges the manifest's shape). */
export function declaredChecks(repoRoot: string): ProjectCheck[] {
  let declaration: { checks?: unknown; schema?: unknown; api?: unknown } | null;
  try { declaration = JSON.parse(fs.readFileSync(path.join(repoRoot, PROJECT_EXT_MANIFEST), 'utf8')) as typeof declaration; } catch { return []; }
  if (declaration?.schema !== PROJECT_EXT_SCHEMA || declaration.api !== PROJECT_EXT_API) return [];
  return judgeChecks(declaration.checks).checks;
}

/** The last TAIL_LINES non-empty lines of a check's output, joined. */
const tailOf = (text: string): string => text.split(/\r?\n/u).map((line) => line.trimEnd()).filter((line) => line.trim() !== '').slice(-TAIL_LINES).join('\n');

/** The key of a check that declares what it reads, and whether its verdict may be stored (every ref it names resolved); undefined for a check that declares no reads. */
function keyOfCheck(session: CheckSession, repoRoot: string, check: ProjectCheck, packagesKey: string): { key: VerdictKey; complete: boolean } | undefined {
  if (check.reads === undefined) return undefined;
  const extra: Record<string, string> = { '#program': check.run, '#why': check.why, '#packagesLint': packagesKey, '#judge': codeOf(runProjectChecks, runChecks, tailOf) };
  let complete = true;
  for (const revision of check.refs ?? []) {
    const sha = revisionSha(repoRoot, revision);
    if (sha === null) complete = false;
    extra[`ref:${revision}`] = sha ?? 'unresolved';
  }
  const key = verdictKey(session, [...check.reads, check.run], extra);
  if (!key.inputs.includes(check.run) || !check.reads.every((prefix) => key.inputs.some((file) => under(file, prefix)))) return undefined;
  return { key, complete };
}

/**
 * Runs every declared check: its findings (one per red check) and one line per check, `project check <id> (<file>): green|red (exit n)`. With a `session`, a check that declares `reads`
 * takes the verdict recorded for an unchanged key (`green (reused)`) and records the one it ran to its own exit; a refs revision git cannot name (a ref not fetched) runs the check and stores nothing.
 */
export async function runProjectChecks({ repoRoot, run, env, session, packagesLint = [] }: { repoRoot: string; run: CommandRun; env: NodeJS.ProcessEnv; session?: CheckSession | undefined; packagesLint?: readonly string[] }): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const checks = declaredChecks(repoRoot);
  const book = session === undefined ? undefined : new VerdictBook(session, PROJECT_CHECK_STEP, session.decide('hfs').mode === 'diff');
  if (checks.length === 0) {
    book?.finish();
    return { findings: [], lines: ['  project checks: none declared (ext/manifest.json checks)'] };
  }
  // Pass coverage by file so a large package does not overflow the process environment on Windows.
  const dir = packagesLint.length > 0 ? makeTempDir('starci-packages-lint-') : null;
  try {
    const file = dir === null ? '' : path.join(dir, 'files.json');
    const list = JSON.stringify([...packagesLint].sort());
    if (dir !== null) fs.writeFileSync(file, list);
    const childEnv = { ...env, STARCI_PROJECT_PACKAGES_LINT_BLOCKING: dir === null ? '0' : '1', STARCI_PROJECT_PACKAGES_LINT_FILES: file };
    return await runChecks(checks, repoRoot, run, childEnv, session, book, hashText(list));
  } finally {
    if (dir !== null) fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function runChecks(checks: ProjectCheck[], repoRoot: string, run: CommandRun, env: NodeJS.ProcessEnv, session: CheckSession | undefined, book: VerdictBook | undefined, packagesKey: string) {
  const findings: CheckFinding[] = [];
  const lines: string[] = [];
  const unfollowed: UnfollowedRun[] = [], unkept: UnfollowedRun[] = [];
  const children = childrenInTurn();
  for (const check of checks) {
    if (!fs.statSync(path.join(repoRoot, check.run), { throwIfNoEntry: false })?.isFile()) {
      findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message: `project check ${check.id} runs ${check.run}, which the app does not hold: restore the file or remove the check from ext/manifest.json checks` });
      lines.push(`  project check ${check.id} (${check.run}): red, the file is missing`);
      continue;
    }
    const keyed = session === undefined ? undefined : keyOfCheck(session, repoRoot, check, packagesKey);
    const recordId = `${PROJECT_CHECK_STEP}/${check.id}`;
    // A check that names refs is keyed on what this checkout fetched, not on what its commit carries: its verdict is machine-local (CheckSession.localRecords).
    const local = (check.refs ?? []).length > 0;
    if (local) book?.dropCommitted(recordId);
    const held = keyed === undefined || !keyed.complete ? undefined : book?.held(recordId, keyed.key, local);
    if (held !== undefined) {
      if (!held.red) lines.push(`  project check ${check.id} (${check.run}): green (reused, nothing it reads changed)`);
      else {
        findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message: `${held.message} (the verdict recorded for this tree)` });
        lines.push(`  project check ${check.id} (${check.run}): red (reused, nothing it reads changed)`);
      }
      continue;
    }
    const launch = (childEnv: NodeJS.ProcessEnv) => children.of(() => timed(() => run({ kind: 'build', label: `app check project check ${check.id}`, cwd: repoRoot, argv: [process.execPath, check.run], env: childEnv }), (facts) => facts));
    const covered = new Set(keyed?.key.inputs);
    const { result: ran, reads } = session === undefined || keyed?.complete !== true ? { result: await launch(env), reads: undefined } : await withRecording(async (recording) => ({
      result: await launch(recording.env(env, path.join(repoRoot, check.run))),
      // A check that names refs compares the tree with them through git: what it asks git is the commit its key holds.
      reads: recording.reads(session, { file: (file) => covered.has(file), git: () => local }),
    }));
    if (ran === undefined) continue;
    const { result, seconds } = ran;
    if (keyed?.complete !== true) unkept.push({ name: check.id, why: check.reads === undefined ? 'it declares no reads' : keyed === undefined ? 'a path it declares holds no tracked file' : 'a git revision it names is not fetched', seconds });
    else if (reads !== undefined && 'untraced' in reads) unfollowed.push({ name: check.id, why: reads.untraced, seconds });
    const output = tailOf(`${result.stdout}\n${result.stderr}`);
    const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
    const green = result.status === 0 && result.error === undefined;
    // A red whose children nobody followed may be the end of a killed child, not a verdict: only a green of such a run is kept.
    const settled = judgedByItself(result) && (green || (reads !== undefined && 'marks' in reads));
    const message = `project check ${check.id} (${check.run}) failed (${exit}); it guards: ${check.why}${output === '' ? '' : `\n${output}`}`;
    if (keyed?.complete === true && settled) book?.put(recordId, keyed.key, { red: !green, message }, local, reads);
    else book?.forget(recordId);
    if (green) {
      lines.push(`  project check ${check.id} (${check.run}): green (exit 0)${output === '' ? '' : `: ${output.split('\n').at(-1) ?? ''}`}`);
      continue;
    }
    findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message });
    lines.push(`  project check ${check.id} (${check.run}): red (${exit})`);
  }
  book?.finish();
  children.end();
  if (session !== undefined) lines.push(...unfollowedLines('project checks', unfollowed), ...unkeptLines('project checks', unkept));
  return { findings, lines };
}
