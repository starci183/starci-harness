// format.mts - HFS_FORMAT (`format`): Prettier is the only formatter, and every tracked file it formats is formatted.
// The check is `prettier --check` over the tracked files through the repository's OWN prettier (resolved from the repository,
// with the repository's prettier config and .prettierignore), so it judges what the repository's gate and CI judge. A
// repository with no installed prettier is a refusal (HFS_FORMAT_TOOL_MISSING), never a pass. A long list is cut into
// node child (format-worker.mts), one run of the host's pool, that splits it over several threads; a short one is judged here. Every run judges every file it is given:
// no verdict is kept. Configuration is resolved once per directory, not once per file.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ManagedError } from './index.mjs';

export const FORMAT = 'HFS_FORMAT';
const IGNORE_FILE = '.prettierignore';

/** The slice of the repository's own prettier module this check calls. */
export interface Prettier {
  getFileInfo(file: string, options: { ignorePath: string | undefined; resolveConfig: boolean }): Promise<{ ignored: boolean; inferredParser: string | null }> | { ignored: boolean; inferredParser: string | null };
  resolveConfig(file: string, options?: { editorconfig?: boolean; useCache?: boolean }): Promise<Record<string, unknown> | null> | Record<string, unknown> | null;
  check(text: string, options: Record<string, unknown>): Promise<boolean> | boolean;
  format(text: string, options: Record<string, unknown>): Promise<string> | string;
}

/** One HFS_FORMAT finding. */
export type FormatFinding = { code: string; level: 'error'; path: string; message: string };
/** Lockfiles are written by npm, not by people: they are never formatted. */
const LOCKFILES = new Set(['package-lock.json']);

/** The repository's own prettier, or a ManagedError when it is not installed. */
export function loadPrettier(repoRoot: string): Prettier {
  const require = createRequire(path.join(repoRoot, 'package.json'));
  try {
    return require('prettier') as Prettier;
  } catch {
    throw new ManagedError('HFS_FORMAT_TOOL_MISSING', `prettier is not installed under ${repoRoot}; install the version knowledge/hfs/canon-pins.yaml pins, so the format check judges what the repository's own gates judge`);
  }
}

/** Files per progress step of a list judged in this process. */
export const FORMAT_BATCH = 64;
/** A list up to this long is judged in this process: starting a child would cost more than it saves. */
export const FORMAT_HERE_FILES = 256;
/** The most threads the child splits a list over: more gain little and take memory other steps need. */
export const FORMAT_MAX_THREADS = 4;
/** The memory a thread of the check is planned at, in MB (about 1 GB measured over four). */
export const FORMAT_THREAD_MB = 256;

/** The threads for `files` files on a machine of `cores` with `freeMb` free: one core stays for the parent, and no thread for fewer files than a short list. */
export const formatThreads = (files: number, cores: number = os.availableParallelism(), freeMb: number = os.freemem() / 1048576): number =>
  Math.max(1, Math.min(FORMAT_MAX_THREADS, cores - 1, Math.ceil(files / FORMAT_HERE_FILES), Math.floor(freeMb / FORMAT_THREAD_MB)));

/** The formattable files of `files`: lockfiles are written by npm and never formatted. */
export const formattable = (files: readonly string[]): string[] => files.filter((f) => !LOCKFILES.has(path.posix.basename(f)));

/**
 * The HFS_FORMAT findings of one batch of `files`, in this thread. The ignore file is read by prettier once per call and the configuration is
 * resolved with prettier's own cache, so a batch costs one lookup per directory.
 */
export async function checkBatch({ repoRoot, files, prettier, onCheck }: { repoRoot: string; files: readonly string[]; prettier: Prettier; onCheck?: (file: string) => void }): Promise<FormatFinding[]> {
  const ignorePath = path.join(repoRoot, IGNORE_FILE);
  const ignoreFile = fs.existsSync(ignorePath) ? ignorePath : undefined;
  const findings: FormatFinding[] = [];
  for (const file of formattable(files)) {
    const absolute = path.join(repoRoot, file);
    let text: string;
    try { text = fs.readFileSync(absolute, 'utf8'); } catch { continue; }
    const info = await prettier.getFileInfo(absolute, { ignorePath: ignoreFile, resolveConfig: true });
    if (info.ignored || !info.inferredParser) continue;
    onCheck?.(file)
    const options = (await prettier.resolveConfig(absolute, { editorconfig: true, useCache: true })) ?? {};
    try {
      if (!(await prettier.check(text, { ...options, filepath: absolute }))) findings.push({ code: FORMAT, level: 'error', path: file, message: `${file} is not formatted by prettier; run \`npm run format\`` });
    } catch (error) {
      findings.push({ code: FORMAT, level: 'error', path: file, message: `${file} cannot be formatted: ${String((error as Error | undefined)?.message ?? error).split('\n')[0]}` });
    }
  }
  return findings;
}

/**
 * Writes `files` (repository-relative) as the repository's own prettier prints them, with the same ignore file and config the check reads,
 * and answers the ones it changed: a generator's output then passes the HFS_FORMAT check it ships with, whatever the lengths of the names it
 * filled in. A file prettier ignores, cannot parse or does not know is left as it is.
 */
export async function formatFiles({ repoRoot, files, prettier }: { repoRoot: string; files: readonly string[]; prettier: Prettier }): Promise<string[]> {
  const ignorePath = path.join(repoRoot, IGNORE_FILE);
  const ignoreFile = fs.existsSync(ignorePath) ? ignorePath : undefined;
  const changed: string[] = [];
  for (const file of formattable(files)) {
    const absolute = path.join(repoRoot, file);
    let text: string;
    try { text = fs.readFileSync(absolute, 'utf8'); } catch { continue; }
    const info = await prettier.getFileInfo(absolute, { ignorePath: ignoreFile, resolveConfig: true });
    if (info.ignored || !info.inferredParser) continue;
    const options = (await prettier.resolveConfig(absolute, { editorconfig: true, useCache: true })) ?? {};
    let formatted: string;
    try { formatted = await prettier.format(text, { ...options, filepath: absolute }); } catch { continue; }
    if (formatted === text) continue;
    fs.writeFileSync(absolute, formatted);
    changed.push(file);
  }
  return changed;
}

/** Cuts `files` into batches of `size`. */
export function batches<T>(files: readonly T[], size = FORMAT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < files.length; i += size) out.push(files.slice(i, i + size));
  return out;
}

/** What a child is handed on disk: the files it judges, and the file its answer goes to. */
export interface FormatJob { readonly repoRoot: string; readonly files: readonly string[]; readonly answer: string; readonly threads: number }
/** What a child answers: its findings, or the error that kept it from judging. */
export type FormatAnswer = { readonly findings: FormatFinding[] } | { readonly error: string; readonly code?: string | undefined };

const WORKER = fileURLToPath(new URL('./format-worker.mjs', import.meta.url));

async function inChild(execute: HeavyNodeRun | undefined, repoRoot: string, files: readonly string[], label: string): Promise<FormatFinding[]> {
  const folder = makeTempDir('hfs-format-');
  try {
    const job = path.join(folder, 'job.json');
    const answer = path.join(folder, 'answer.json');
    fs.writeFileSync(job, JSON.stringify({ repoRoot, files, answer, threads: formatThreads(files.length) } satisfies FormatJob));
    const ran = completedNode(await runHeavyNode(execute, { kind: 'eslint', cacheMode: 'no-cache', label, args: [WORKER, job], cwd: repoRoot, maxBuffer: 1024 * 1024 }), label);
    if (ran.status !== 0) throw Object.assign(new Error(`${label} did not complete (exit ${String(ran.status)}): ${ran.stderr.trim().split('\n').slice(-5).join(' | ')}`), { code: 'HFS_NODE_INCOMPLETE' });
    const judged = JSON.parse(fs.readFileSync(answer, 'utf8')) as FormatAnswer;
    if ('findings' in judged) return judged.findings;
    throw judged.code === 'HFS_FORMAT_TOOL_MISSING' ? new ManagedError('HFS_FORMAT_TOOL_MISSING', judged.error) : new Error(judged.error);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

/**
 * The HFS_FORMAT findings over the tracked `files` of `repoRoot`: one per file prettier would change, or cannot parse, sorted by path.
 * `prettier` is a seam for specs (and keeps the run in this process); the default is the repository's own, in children that `execute` runs for a long list.
 */
export async function formatFindings({ repoRoot, files, prettier, execute, onProgress }: { repoRoot: string; files: readonly string[]; prettier?: Prettier | undefined; execute?: HeavyNodeRun | undefined; onProgress?: ((done: number) => void) | undefined }): Promise<FormatFinding[]> {
  const list = formattable(files);
  let findings: FormatFinding[];
  let done = 0;
  if (prettier === undefined && list.length > FORMAT_HERE_FILES) {
    findings = await inChild(execute, repoRoot, list, 'app check format');
    onProgress?.(list.length);
  } else {
    const mine = prettier ?? loadPrettier(repoRoot);
    findings = [];
    for (const batch of batches(list)) {
      findings.push(...await checkBatch({ repoRoot, files: batch, prettier: mine }));
      done += batch.length;
      onProgress?.(done);
    }
  }
  return findings.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
