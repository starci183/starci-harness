#!/usr/bin/env node
// release-push-gate.mts - the body of the runtime repository's pre-push hook (scripts/guards/git-hooks.mjs). Git hands the hook one line
// per ref on stdin: <local ref> <local sha> <remote ref> <remote sha>. The push is light and CI is the critic, so a push of main
// or of a tag passes when the hook runs clean and the secret scan of the pushed range finds nothing:
//   refs/heads/main   not deleted, a fast-forward of the remote main, the pushed range passes the secret scan (scripts/guards/push-scan.mts), the pushed commit is on the `dev`
//                     the remote holds at that moment (BRANCH_MAIN_NOT_ON_DEV) and is the checked-out HEAD, the commit the `app check` of the hook judges under the full gate
//                     (BRANCH_MAIN_NOT_CHECKED_OUT); the hook runs that check with STARCI_JUDGED_BRANCH=main, so a dev checkout never lends main its branch profile
//   refs/heads/dev    not deleted, and `main` (local, origin and a main pushed with it) is an ancestor of the pushed dev (BRANCH_DEV_NOT_ON_MAIN)
//   refs/tags/v*      not deleted and annotated (its message is the release notes); the release definition is judged by `starci app check --release`, which makes the tag
//   any other ref     a lane or feature branch, refs/backup/*, a tag that is not a release tag
// Whatever the ref, every commit the remote does not hold yet passes the secret scan by itself: a secret that a later commit removes is published all the same.
// No release record and no L4 row is asked for. A refusal prints `RIGHTS_PUSH_NOT_RELEASE: <ref> is closed: <why>` per ref and exits 1 (the code keeps its name: the hfs rules and the
// failure-code catalogue cite it; its meaning is "the pre-push gate refused the push"). There is no switch that opens it and no --no-verify.
import { catFile } from '../api/git/cat-file.mjs';
import { fetch } from '../api/git/fetch.mjs';
import { isAncestor } from '../api/git/is-ancestor.mjs';
import { lsRemote } from '../api/git/ls-remote.mjs';
import { revParseQuery } from '../api/git/rev-parse-query.mjs';
import { gitResultOf } from '../lib/git.mjs';
import { isMain } from '../lib/is-main.mjs';
import { invocationDir } from '../lib/roots.mjs';
import { scanCommits, scanRange, type ScanRangeResult } from './push-scan.mjs';
import { hookErrorMessage, readInput, writeHookOutput, type HookInput, type HookOutput } from './hook-io.mjs';

/** One line of git's pre-push stdin. */
interface PushedRef { localRef: string; localSha: string; remoteRef: string; remoteSha: string }
/** The secret scan of a range (a spec injects its own). */
export type RangeScan = (range: { cwd: string; from: string; to: string }) => ScanRangeResult;
/** The secret scan of the commits a push brings (a spec injects its own). */
export type CommitScan = (range: { cwd: string; to: string; known: readonly string[] }) => ScanRangeResult;

export const REFUSAL_CODE = 'RIGHTS_PUSH_NOT_RELEASE';
/** contexts/lane/branch/app-branches.yaml: main moves only to a commit on dev, dev always contains main, and a main push is judged on the commit it moves. */
export const MAIN_NOT_ON_DEV = 'BRANCH_MAIN_NOT_ON_DEV';
export const DEV_NOT_ON_MAIN = 'BRANCH_DEV_NOT_ON_MAIN';
export const MAIN_NOT_CHECKED_OUT = 'BRANCH_MAIN_NOT_CHECKED_OUT';
const MAIN_REF = 'refs/heads/main';
const DEV_REF = 'refs/heads/dev';
const REMOTE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ZERO = /^0+$/;
const RELEASE_TAG_REF = /^refs\/tags\/v\d/;
/** git's empty tree: the range base of a first push, so the whole tree is scanned. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const LISTED = 8;
/** The longest one question to the remote may take. */
const REMOTE_TIMEOUT_MS = 120_000;

const parseLines = (text: unknown): PushedRef[] => String(text ?? '').split(/\r?\n/).map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length === 4)
  .map((parts) => ({ localRef: parts[0] ?? '', localSha: parts[1] ?? '', remoteRef: parts[2] ?? '', remoteSha: parts[3] ?? '' }));
const refuse = (ref: string, why: string, code: string = REFUSAL_CODE): string => `${code}: ${ref} is closed: ${why}`;
/** The commit `ref` names in the repository at `cwd`, or null when it does not resolve. */
const commitOf = (cwd: string, ref: string): string | null => {
  const run = revParseQuery(['--verify', '-q', `${ref}^{commit}`], { cwd });
  const sha = run.status === 0 ? String(run.stdout ?? '').trim() : '';
  return sha === '' ? null : sha;
};

/** What one push carries besides the ref being judged: the remote it goes to and every pushed ref's local commit. */
interface PushContext { remote: string; pushed: Map<string, string>; named: boolean }

/** The `dev` the remote holds at this moment, asked of the remote: its commit, brought here; null when it has no `dev`; an Error when it cannot be read. */
function remoteDev(cwd: string, remote: string): string | null | Error {
  const asked = gitResultOf(lsRemote(['--heads', remote, DEV_REF], { cwd, timeout: REMOTE_TIMEOUT_MS }));
  if (!asked.ok) return new Error(asked.error);
  if (asked.stdout.trim() === '') return null;
  const tracking = `refs/remotes/${remote}/dev`;
  const fetched = gitResultOf(fetch(['--quiet', '--no-tags', remote, `+${DEV_REF}:${tracking}`], { cwd, timeout: REMOTE_TIMEOUT_MS }));
  return fetched.ok ? commitOf(cwd, tracking) ?? new Error(`${tracking} names no commit`) : new Error(fetched.error);
}

/**
 * The branch `main` is promoted from: the pushed commit is on the `dev` pushed with it, else on the `dev` the remote holds now, and is the checked-out HEAD. The `dev` of the
 * checkout is not asked: it may lack what the remote one holds, or hold what nobody pushed.
 */
function mainBranchRefusal(cwd: string, { remoteRef, localSha, remoteSha }: PushedRef, context: PushContext): string | null {
  const pushedDev = context.pushed.get(DEV_REF);
  if (ZERO.test(remoteSha)) {
    if (pushedDev === undefined || ZERO.test(pushedDev) || pushedDev !== localSha) return refuse(remoteRef, 'the first push into an empty remote pushes main and dev together, both at the same commit (git push origin main dev); main alone is refused', MAIN_NOT_ON_DEV);
  } else {
    const name = pushedDev === undefined ? `${context.remote}/dev` : 'the dev pushed with it';
    const tip = pushedDev === undefined ? remoteDev(cwd, context.remote) : ZERO.test(pushedDev) ? null : pushedDev;
    if (tip instanceof Error) return refuse(remoteRef, `${name} could not be fetched, so nothing says the commit is on it (${tip.message})`, MAIN_NOT_ON_DEV);
    if (tip === null) return refuse(remoteRef, `${context.remote} has no dev branch: main moves only to a commit on dev (create dev from main and push it first)`, MAIN_NOT_ON_DEV);
    if (!isAncestor(cwd, localSha, tip)) return refuse(remoteRef, `the commit is not on ${name}: main moves only to a commit on the dev of the remote (merge the work into dev and push dev first, then fast-forward main to dev)`, MAIN_NOT_ON_DEV);
  }
  if (commitOf(cwd, 'HEAD') !== localSha) return refuse(remoteRef, 'it is not the checked-out commit: the app check of this hook judges the checked-out tree under the full gate, so check out the commit you push', MAIN_NOT_CHECKED_OUT);
  return null;
}

/** dev keeps main as an ancestor: never deleted, and it contains the local main, the remote-tracking main and a main pushed with it. */
function devRefusal(cwd: string, { remoteRef, localSha }: PushedRef, context: PushContext): string | null {
  if (ZERO.test(localSha)) return refuse(remoteRef, 'a push never deletes dev, the working branch', DEV_NOT_ON_MAIN);
  const pushedMain = context.pushed.get(MAIN_REF);
  const mains: (readonly [string, string | null])[] = [['main', commitOf(cwd, MAIN_REF)], [`${context.remote}/main`, commitOf(cwd, `refs/remotes/${context.remote}/main`)], ['the main pushed with it', pushedMain === undefined || ZERO.test(pushedMain) ? null : pushedMain]];
  const behind = mains.filter((tip): tip is readonly [string, string] => tip[1] !== null).filter(([, tip]) => !isAncestor(cwd, tip, localSha)).map(([name]) => name);
  return behind.length === 0 ? null : refuse(remoteRef, `dev does not contain ${behind.join(' and ')}: dev is always at or ahead of main and the two never diverge (merge main into dev, or fast-forward dev to it, then push)`, DEV_NOT_ON_MAIN);
}

/** What a scan of `subject` refuses, or null when it is clean. A finding names the file, line and pattern, never the value. */
function scanWords(result: ScanRangeResult, subject: string, remedy: string): string | null {
  if (result.ok) return null;
  if (result.error) return `the secret scan of ${subject} could not run (${result.error}), so it cannot be called clean`;
  const where = (f: { file: string | null; line: number | null; pattern: string }): string => [f.line ? `${f.file}:${f.line}` : f.file, f.pattern].join(' ');
  const found = result.findings.slice(0, LISTED).map(where).join('; ');
  const more = result.findings.length > LISTED ? '; ...' : '';
  return `the secret scan found ${result.findings.length} candidate(s) in ${subject}: ${found}${more} (${remedy})`;
}

const scanRefusal = (cwd: string, { localSha, remoteSha }: Pick<PushedRef, 'localSha' | 'remoteSha'>, scan: RangeScan): string | null =>
  scanWords(scan({ cwd, from: ZERO.test(remoteSha) ? EMPTY_TREE : remoteSha, to: localSha }), 'the pushed range', 'remove or encrypt them, then commit again');

/** The refusal of a ref whose new commits hold a secret: those no branch of the named remote holds, or, of a remote pushed to by its address, those after the commit it has. */
function commitsRefusal(cwd: string, { remoteRef, localSha, remoteSha }: PushedRef, scan: CommitScan, { remote, named }: PushContext): string | null {
  if (ZERO.test(localSha)) return null;
  const held = !ZERO.test(remoteSha) && commitOf(cwd, remoteSha) !== null ? [remoteSha] : [];
  const words = scanWords(scan({ cwd, to: localSha, known: [...(named ? [`--remotes=${remote}`] : []), ...held] }), 'the commits it brings',
    'take it out of the commit that adds it: a later commit that removes it leaves it in the history. A value that was pushed before counts as leaked: replace it');
  return words === null ? null : refuse(remoteRef, words);
}

function mainRefusal(cwd: string, pushedRef: PushedRef, scan: RangeScan, context: PushContext): string | null {
  const { remoteRef, localSha, remoteSha } = pushedRef;
  if (ZERO.test(localSha)) return refuse(remoteRef, 'a push never deletes the runtime main');
  if (!ZERO.test(remoteSha) && !isAncestor(cwd, remoteSha, localSha)) return refuse(remoteRef, 'it is not a fast-forward of the remote main (fetch it first; a force push rewrites main)');
  const scanned = scanRefusal(cwd, { localSha, remoteSha }, scan);
  return scanned ? refuse(remoteRef, scanned) : mainBranchRefusal(cwd, pushedRef, context);
}

function tagRefusal(cwd: string, { remoteRef, localSha }: PushedRef): string | null {
  if (ZERO.test(localSha)) return refuse(remoteRef, 'a push never deletes a release tag');
  const kind = catFile(['-t', localSha], { cwd, timeout: 60_000 }).stdout?.trim();
  return kind === 'tag' ? null : refuse(remoteRef, 'a release tag is annotated: its message is the release notes');
}

/** The refusal lines for the pushed refs `text` (git's pre-push stdin) of the repository at `cwd`: [] when every ref may move. `scan` and `commits` are the secret scans (seams). */
export function pushRefusals({ text, cwd, scan = scanRange, commits = scanCommits, remote }: { text: unknown; cwd: string; scan?: RangeScan; commits?: CommitScan; remote?: string | undefined }): string[] {
  const refs = parseLines(text);
  const named = remote !== undefined && REMOTE_NAME.test(remote);
  const context: PushContext = { named, remote: named ? remote : 'origin', pushed: new Map(refs.map((ref) => [ref.remoteRef, ref.localSha])) };
  return refs.flatMap((ref) => {
    let line: string | null = null;
    if (ref.remoteRef === MAIN_REF) line = mainRefusal(cwd, ref, scan, context);
    else if (ref.remoteRef === DEV_REF) line = devRefusal(cwd, ref, context);
    else if (RELEASE_TAG_REF.test(ref.remoteRef)) line = tagRefusal(cwd, ref);
    line ??= commitsRefusal(cwd, ref, commits, context);
    return line ? [line] : [];
  });
}

/** Read a bounded Git ref list; unavailable input cannot authorize a push of main. */
export async function main({ stdin = process.stdin, stderr = process.stderr, cwd = invocationDir() }: { stdin?: HookInput; stderr?: HookOutput; cwd?: string } = {}): Promise<number> {
  try {
    const refusals = pushRefusals({ text: await readInput(stdin), cwd, remote: process.env.STARCI_PUSH_REMOTE });
    if (refusals.length) await writeHookOutput(stderr, `${refusals.join('\n')}\n`);
    return refusals.length ? 1 : 0;
  } catch (error) {
    await writeHookOutput(stderr, `starci guard: push input error (${hookErrorMessage(error)}); refusing the push\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exit(await main());
