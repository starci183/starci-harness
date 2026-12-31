// eslint-list.cts - ESLint over a list of files in ONE process, through the app's own install (the Node API of the ESLint the side's folder resolves).
//
// The CLI of ESLint takes its files as arguments, and a diff of hundreds of long paths outgrows the Windows command line (32,767 characters), which
// used to cut the list into chunks that each built the whole TypeScript program again. This runner reads the list from a JSON file named by its one
// argument ({ files, fix }), lints it once from its working directory (the side folder) and prints the results as the `--format json` of the CLI
// does (the list of result objects), so the launcher validates them the same way. Its exit code is the CLI's: 0 clean of errors, 1 at least one
// error, 2 the run could not complete (the message is on stderr). It stays CommonJS like bound-sys.cts, which may be preloaded in front of it.
//
// A job may name `texts` ({ file, text } each) instead of files: each text is linted as that file (ESLint's lintText with its filePath, so the side's typed
// config and its project judge it as the file it stands for) and the results come back one per text, in order. The lint ratchet lints the base and the
// current version of a touched file this way.
//
// The project graph the canon's graph rules read is built in this process, once per side. When the job names the canons (`graph.canons`, the entry file
// of each installed canon) and a file (`graph.out`), the runner asks each canon for the snapshot of the graph it built (`projectGraphSnapshot`) after
// the lint and writes `{ snapshots }` there, so the cache keeps the graph findings without building the graph a second time in the CLI. A canon that
// cannot answer leaves its snapshot out; the report and the exit code are never affected.
//
// A job may name `only`: groups of its files that owe a few rules alone (cache/lint-family.mts), each linted with these rules and no other. A group whose rules read
// neither types nor scopes (`untyped`) is parsed without the TypeScript program. Every other file of the job is linted with the whole config.
//
// A job may name `stop` ({ batch, bytes, out }): the files are linted `batch` at a time and, after a batch with files still to do, the runner stops when its
// answer has `bytes` or more, or when four full batches of files are done and its heap is still over half its limit after a collection. It then writes
// `{ "left": [files not judged, in order] }` to `out`, prints the results it has and exits as for a whole run. The launcher hands `left` to a fresh child. No
// `out` file says every file was judged.
//
// Unless the job fixes or names `texts`, each printed result holds only its path, its counts, its suppressed findings, its foreign notes and the fields of
// its messages the journal keeps: no source text.
//
// A rule that goes to code in another file through the door of its canon (`lib/foreign.ts`) notes there which file it was handed. The runner lays these notes beside the
// findings: `foreign`, by rule, the files relative to this folder, `*` for a walk of every source, `?` and its JSON for a walk that names its sources.
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const v8 = require('node:v8') as typeof import('node:v8');
const vm = require('node:vm') as typeof import('node:vm');
const { createRequire } = require('node:module') as typeof import('node:module');
const { pathToFileURL } = require('node:url') as typeof import('node:url');

interface GraphHandoff { out: string; canons: { name: string; entry: string }[] }
interface StreamJob { file: string; batch: number }
interface RuleGroup { rules: string[]; files: string[]; untyped: boolean }
interface StopJob { batch: number; bytes: number; out: string }
interface Job { exclude?: string[]; files: string[]; fix: boolean; only?: RuleGroup[]; texts?: { file: string; text: string }[]; graph?: GraphHandoff; stream?: StreamJob; stop?: StopJob }
interface Message { ruleId?: string | null; message: string; line?: number; column?: number; endLine?: number; severity?: number; fatal?: boolean; suppressions?: unknown }
interface Result { errorCount: number; fatalErrorCount: number; warningCount?: number; fixableErrorCount?: number; fixableWarningCount?: number; filePath?: string; messages?: Message[]; suppressedMessages?: Message[]; foreign?: Record<string, string[]> }
/** One ESLint instance and the files it lints. */
interface Segment { eslint: Eslint; files: string[] }
interface Eslint { lintFiles(files: string[]): Promise<Result[]>; lintText(code: string, options: { filePath: string }): Promise<Result[]> }
interface EslintApi { ESLint: { new (options: { cwd: string; fix: boolean; globInputPaths: false; ruleFilter?: (rule: { ruleId: string }) => boolean; overrideConfig?: object[] }): Eslint; outputFixes(results: Result[]): Promise<void> } }

/** A message with the fields the journal keeps. */
function slimMessage({ ruleId, message, line, column, endLine, severity, fatal }: Message): Message {
  return { ruleId, message, line, column, endLine, severity, ...(fatal === true ? { fatal } : {}) } as Message;
}

/** A result without the source text and without what only a fix needs. */
function slimResult({ filePath, errorCount, fatalErrorCount, warningCount, fixableErrorCount, fixableWarningCount, messages, suppressedMessages, foreign }: Result): Result {
  return {
    filePath, errorCount, fatalErrorCount, warningCount, fixableErrorCount, fixableWarningCount, foreign,
    messages: (messages ?? []).map(slimMessage),
    ...(suppressedMessages === undefined ? {} : { suppressedMessages: suppressedMessages.map((message) => ({ ...slimMessage(message), suppressions: message.suppressions })) }),
  } as Result;
}

/** True when the heap in use is over half its limit, also after a forced collection. */
function heapOverHalf(): boolean {
  const over = (): boolean => { const heap = v8.getHeapStatistics(); return heap.used_heap_size > heap.heap_size_limit / 2; };
  if (!over()) return false;
  v8.setFlagsFromString('--expose-gc');
  (vm.runInNewContext('gc') as () => void)();
  return over();
}

/**
 * Lints the segments in order, each with its one ESLint instance (the typed program and project graph are built once), `stop.batch` or `stream.batch` files at a
 * time, a segment whole when the job names neither. With a journal (never with `fix`), each batch appends one line per file, `{ key, foreign, messages }` (key:
 * the file relative to this folder, posix): a run killed part way leaves every finished batch there, and a line the kill cut short does not parse and is dropped
 * by the reader. With `stop`, `left` holds the files of this and of the later segments that a full heap or a full answer left unjudged.
 */
async function lintSegments(segments: Segment[], job: Job, cwd: string): Promise<{ results: Result[]; left?: string[] }> {
  const results: Result[] = [];
  const size = Math.max(1, Math.floor(job.stop?.batch ?? job.stream?.batch ?? Infinity));
  const journal = job.fix ? undefined : job.stream;
  let judged = 0, answer = 0;
  for (const [index, { eslint, files }] of segments.entries()) {
    for (let at = 0; at < files.length; at += size) {
      const linted = withNotes(await eslint.lintFiles(files.slice(at, at + size)), cwd);
      // Slimmed here, not at the end: the source texts of the finished batches must not stay in the heap.
      const batch = job.fix ? linted : linted.map(slimResult);
      results.push(...batch);
      if (journal !== undefined && batch.length > 0) {
        const lines = batch.map((result) => JSON.stringify({ key: path.relative(cwd, result.filePath ?? '').split(path.sep).join('/'), foreign: result.foreign, messages: result.messages }));
        fs.appendFileSync(journal.file, `${lines.join('\n')}\n`);
      }
      if (job.stop === undefined) continue;
      // Files, not batches: the batches of small groups are small, and a program that fills half the heap by itself must not be built again for a handful of files.
      judged += Math.min(size, files.length - at);
      answer += Buffer.byteLength(JSON.stringify(batch));
      const left = [...files.slice(at + size), ...segments.slice(index + 1).flatMap((segment) => segment.files)];
      if (left.length > 0 && (answer >= job.stop.bytes || (judged >= 4 * size && heapOverHalf()))) return { results, left };
    }
  }
  return { results };
}

/** Lays the notes the canons of this process made on each linted file beside its findings, and takes them out, so a second run over the file starts anew. */
function withNotes(results: Result[], cwd: string): Result[] {
  const reads = (globalThis as unknown as Record<symbol, Map<string, Map<string, Set<string>>> | undefined>)[Symbol.for('starci.foreign-reads')];
  for (const result of results) {
    const key = (result.filePath ?? '').split(path.sep).join('/'), notes = reads?.get(key);
    result.foreign = Object.fromEntries([...notes ?? []].map(([rule, files]) => [rule, [...files].map((file) => (file === '*' || file.startsWith('?') ? file : path.relative(cwd, file).split(path.sep).join('/'))).sort()]));
    reads?.delete(key);
  }
  return results;
}

/** Writes the snapshot of the graph each named canon built in this process; a canon that cannot answer is left out. */
async function handOutGraph(handoff: GraphHandoff, repoRoot: string): Promise<void> {
  const snapshots: Record<string, unknown> = {};
  for (const { name, entry } of handoff.canons) {
    try {
      const canon = await import(pathToFileURL(entry).href) as { projectGraphSnapshot?: (input: { repoRoot: string }) => unknown };
      if (typeof canon.projectGraphSnapshot === 'function') snapshots[name] = canon.projectGraphSnapshot({ repoRoot });
    } catch { /* the cache builds this canon's graph itself */ }
  }
  fs.writeFileSync(handoff.out, JSON.stringify({ snapshots }));
}

async function main(): Promise<number> {
  const job = JSON.parse(fs.readFileSync(String(process.argv[2]), 'utf8')) as Job;
  const cwd = process.cwd();
  const { ESLint } = createRequire(path.join(cwd, 'package.json'))('eslint') as EslintApi;
  const excluded = new Set(job.exclude);
  // This process lints once and exits: what a rule keeps of a file is looked at once, not held against the disk at every file (runtime/scripts/lib/file-cache.mts).
  (globalThis as unknown as Record<symbol, unknown>)[Symbol.for('starci.lint-run')] = process.pid;
  const eslint = new ESLint({ cwd, fix: job.fix, globInputPaths: false, ruleFilter: ({ ruleId }) => !excluded.has(ruleId) });
  let results: Result[] = [];
  let left: string[] | undefined;
  if (job.texts !== undefined) {
    for (const { file, text } of job.texts) results.push(...await eslint.lintText(text, { filePath: path.resolve(cwd, file) }));
  } else {
    const segments: Segment[] = [];
    const groups = job.fix ? [] : job.only ?? [];
    const grouped = new Set(groups.flatMap((group) => group.files));
    for (const { rules, files, untyped } of groups) {
      const asked = new Set(rules);
      const narrow = new ESLint({ cwd, fix: false, globInputPaths: false, ruleFilter: ({ ruleId }) => !excluded.has(ruleId) && asked.has(ruleId), ...(untyped ? { overrideConfig: [{ files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'], languageOptions: { parserOptions: { projectService: false, project: null } } }] } : {}) });
      segments.push({ eslint: narrow, files });
    }
    segments.push({ eslint, files: job.files.filter((file) => !grouped.has(file)) });
    ({ results, left } = await lintSegments(segments, job, cwd));
  }
  if (job.fix) await ESLint.outputFixes(results);
  if (job.graph !== undefined) await handOutGraph(job.graph, cwd);
  // Written last: a run that fails before this point leaves no `left` file.
  if (left !== undefined && job.stop !== undefined) fs.writeFileSync(job.stop.out, JSON.stringify({ left }));
  process.stdout.write(JSON.stringify(results));
  return results.some((result) => result.errorCount > 0 || result.fatalErrorCount > 0 || (result.warningCount ?? 0) > 0) ? 1 : 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (error: unknown) => {
    process.stderr.write(`${String((error as Error | undefined)?.stack ?? error)}\n`);
    process.exitCode = 2;
  },
);
