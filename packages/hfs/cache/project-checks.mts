// project-checks.mts - the `checks` step of `starci app check` (`project-check-failed`, contexts/work/lane.md): the project checks the project's extension manifest declares
// (`ext/manifest.json` `checks`, each { id, run, why } with `run` the program path), which the step runs with the Node that runs the
// check, from the app root, through the heavy governor (a `build` child of the step's parity port), one after another in declaration order. A check
// is green when it exits 0 and red otherwise: its finding HFS_PROJECT_CHECK_FAILED names the check, its file, its exit and the last lines it
// printed. A check reads what it reads (the tree, a generated file, the network), so by default no cache key could hold its verdict: it runs on every run that
// selects hfs, never reused. A check that DECLARES what it reads (`reads`: tracked files or folders; `refs`: git revisions `<ref>:<path>` whose object it compares the tree with) is scoped: its verdict
// is a record of check/build (cache/check-verdicts.mts) keyed on the content of those tracked paths, the objects the refs name, its own file, the Node major and what its run read besides (the
// packages it loaded, its helpers: cache/recorded-reads.mts; the harness version and the whole lockfile besides when the run could not be followed), and an unchanged key reuses it. A declaration only
// adds to the key: whatever the run was seen to read beyond it is keyed too, and so are the files git neither tracks nor ignores under `reads` (such a verdict is machine-local). Nothing is kept of a run
// during which the list of those files moved anywhere in the app (also by what the check itself writes; ignored files are in no such list), that wrote no recording, or in which Node itself opened a
// connection, asked a name or sent a datagram. What another program asks of the network (curl, gh, psql, a shell) is not seen: a check that needs it leaves out `reads`, as does one whose verdict hangs
// on the clock or the environment. The shape of the declaration is judged with the rest of the manifest (scripts/lib/project-ext.mts, `ext-invalid`).
import fs from 'node:fs';
import path from 'node:path';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { hashFile, hashText } from './hash.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { isGeneratedOutput } from './codegen.mjs';
import { judgeChecks, PROJECT_EXT_API, PROJECT_EXT_MANIFEST, PROJECT_EXT_SCHEMA, type ExtCheck } from '../runtime/scripts/lib/project-ext.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { newFilesOf } from '../runtime/scripts/hfs/architecture/required-files.mjs';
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

/** The files of `listed` (git neither tracks nor ignores them) at or below `reads`, each with the hash of its content, as parts of a key. */
const newUnder = (repoRoot: string, listed: readonly string[], reads: readonly string[]): Record<string, string> =>
  Object.fromEntries(listed.filter((file) => reads.some((prefix) => under(file, prefix))).sort().map((file) => [`new:${file}`, hashFile(path.join(repoRoot, file)) ?? 'absent']));

/**
 * The folders under `reads` whose names the key of a check already holds, so its run needs no mark for them: each folder of a path in the key. A folder of generated code is not
 * one of them: its listing also names files git ignores, which no path of the key is.
 */
function keyedFolders(files: readonly string[], reads: readonly string[]): ReadonlySet<string> {
  const folders = new Set<string>();
  for (const file of files) {
    for (let at = path.posix.dirname(file); reads.some((prefix) => under(at, prefix)); at = path.posix.dirname(at)) {
      if (!isGeneratedOutput(`${at}/`)) folders.add(at);
      if (at === '.') break;
    }
  }
  return folders;
}

/** The key of a check that declares what it reads. */
interface CheckKey {
  readonly key: VerdictKey;
  /** Whether its verdict may be stored: every ref it names resolved. */
  readonly complete: boolean;
  /** The files under `reads` that git does not track yet, as the key took them. */
  readonly added: Readonly<Record<string, string>>;
}

/** The key of a check that declares what it reads; undefined for a check that declares no reads. `listed` are the files of the app git neither tracks nor ignores. */
function keyOfCheck(session: CheckSession, repoRoot: string, check: ProjectCheck, packagesKey: string, listed: () => readonly string[]): CheckKey | undefined {
  if (check.reads === undefined) return undefined;
  const added = newUnder(repoRoot, listed(), check.reads);
  const extra: Record<string, string> = { '#program': check.run, '#why': check.why, '#packagesLint': packagesKey, '#judge': codeOf(runProjectChecks, runChecks, tailOf, newUnder, keyedFolders), ...added };
  let complete = true;
  for (const revision of check.refs ?? []) {
    const sha = revisionSha(repoRoot, revision);
    if (sha === null) complete = false;
    extra[`ref:${revision}`] = sha ?? 'unresolved';
  }
  const key = verdictKey(session, [...check.reads, check.run], extra);
  if (!key.inputs.includes(check.run) || !check.reads.every((prefix) => key.inputs.some((file) => under(file, prefix)))) return undefined;
  return { key, complete, added };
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
  // Asked of git once until a check runs: a run may have written a file.
  let found: readonly string[] | undefined;
  const listed = (): readonly string[] => (found ??= newFilesOf(repoRoot));
  for (const check of checks) {
    if (!fs.statSync(path.join(repoRoot, check.run), { throwIfNoEntry: false })?.isFile()) {
      findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message: `project check ${check.id} runs ${check.run}, which the app does not hold: restore the file or remove the check from ext/manifest.json checks` });
      lines.push(`  project check ${check.id} (${check.run}): red, the file is missing`);
      continue;
    }
    const keyed = session === undefined ? undefined : keyOfCheck(session, repoRoot, check, packagesKey, listed);
    const recordId = `${PROJECT_CHECK_STEP}/${check.id}`;
    // A check that names refs is keyed on what this checkout fetched, and one with a new file under its reads on what no commit carries yet: that verdict is machine-local (CheckSession.localRecords).
    const named = (check.refs ?? []).length > 0;
    const local = named || Object.keys(keyed?.added ?? {}).length > 0;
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
    const folders = keyedFolders([...covered, ...Object.keys(keyed?.added ?? {}).map((part) => part.slice('new:'.length))], check.reads ?? []);
    // Every file of the app git does not track yet, as the list stands before the run.
    const before = keyed?.complete === true ? listed() : [];
    const { result: ran, reads } = session === undefined || keyed?.complete !== true ? { result: await launch(env), reads: undefined } : await withRecording(async (recording) => ({
      result: await launch(recording.env(env, path.join(repoRoot, check.run))),
      // A check that names refs compares the tree with them through git: what it asks git is the commit its key holds.
      reads: recording.reads(session, { file: (file) => covered.has(file), names: (at) => folders.has(at), git: () => named, strict: true }),
    }));
    found = undefined;
    if (ran === undefined) continue;
    const { result, seconds } = ran;
    // The list is asked again, and the new files under its reads are hashed again. A file that came or left anywhere may be in a folder the run listed, whose names are digested only now.
    const moved = keyed?.complete === true && JSON.stringify([listed(), newUnder(repoRoot, listed(), check.reads ?? [])]) !== JSON.stringify([before, keyed.added]);
    const why = keyed?.complete !== true ? (check.reads === undefined ? 'it declares no reads' : keyed === undefined ? 'a path it declares holds no tracked file' : 'a git revision it names is not fetched')
      : moved ? 'a file git does not track appeared, left or changed during the run'
        : reads !== undefined && 'unstable' in reads ? (reads.untraced.includes('the network') ? 'it opened a connection' : reads.untraced) : undefined;
    if (why !== undefined) unkept.push({ name: check.id, why, seconds });
    else if (reads !== undefined && 'untraced' in reads) unfollowed.push({ name: check.id, why: reads.untraced, seconds });
    const output = tailOf(`${result.stdout}\n${result.stderr}`);
    const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
    const green = result.status === 0 && result.error === undefined;
    // A red whose children nobody followed may be the end of a killed child, not a verdict: only a green of such a run is kept.
    const settled = judgedByItself(result) && (green || (reads !== undefined && 'marks' in reads));
    const message = `project check ${check.id} (${check.run}) failed (${exit}); it guards: ${check.why}${output === '' ? '' : `\n${output}`}`;
    if (keyed?.complete === true && settled && !moved) book?.put(recordId, keyed.key, { red: !green, message }, local, reads);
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
