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
// A rule that goes to code in another file through the door of its canon (`lib/foreign.ts`) notes there which file it was handed. The runner lays these notes beside the
// findings: `foreign`, by rule, the files relative to this folder, `*` for a walk of every source, `?` and its JSON for a walk that names its sources.
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const { createRequire } = require('node:module') as typeof import('node:module');
const { pathToFileURL } = require('node:url') as typeof import('node:url');

interface GraphHandoff { out: string; canons: { name: string; entry: string }[] }
interface StreamJob { file: string; batch: number }
interface RuleGroup { rules: string[]; files: string[]; untyped: boolean }
interface Job { exclude?: string[]; files: string[]; fix: boolean; only?: RuleGroup[]; texts?: { file: string; text: string }[]; graph?: GraphHandoff; stream?: StreamJob }
interface Message { ruleId?: string | null; message: string; line?: number; column?: number; endLine?: number; severity?: number; fatal?: boolean }
interface Result { errorCount: number; fatalErrorCount: number; warningCount?: number; filePath?: string; messages?: Message[]; foreign?: Record<string, string[]> }
interface Eslint { lintFiles(files: string[]): Promise<Result[]>; lintText(code: string, options: { filePath: string }): Promise<Result[]> }
interface EslintApi { ESLint: { new (options: { cwd: string; fix: boolean; globInputPaths: false; ruleFilter?: (rule: { ruleId: string }) => boolean; overrideConfig?: object[] }): Eslint; outputFixes(results: Result[]): Promise<void> } }

/**
 * Lints `files` `stream.batch` at a time with the one ESLint instance (its typed program and project graph are built once), and after each batch appends one line per
 * file, `{ key, messages }` (key: the file relative to this folder, posix), to the journal file `stream.file`: a run killed part way leaves every finished batch
 * there, and a line the kill cut short does not parse and is dropped by the reader. The report on stdout is the whole list, as without a stream.
 */
async function lintStreamed(eslint: Eslint, files: string[], stream: StreamJob, cwd: string): Promise<Result[]> {
  const results: Result[] = [];
  const size = Math.max(1, Math.floor(stream.batch));
  for (let at = 0; at < files.length; at += size) {
    const batch = withNotes(await eslint.lintFiles(files.slice(at, at + size)), cwd);
    results.push(...batch);
    const lines = batch.map((result) => JSON.stringify({
      key: path.relative(cwd, result.filePath ?? '').split(path.sep).join('/'),
      foreign: result.foreign,
      messages: (result.messages ?? []).map(({ ruleId, message, line, column, endLine, severity, fatal }) => ({ ruleId, message, line, column, endLine, severity, ...(fatal === true ? { fatal } : {}) })),
    }));
    if (lines.length > 0) fs.appendFileSync(stream.file, `${lines.join('\n')}\n`);
  }
  return results;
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
  const results: Result[] = [];
  const groups = job.fix || job.texts !== undefined ? [] : job.only ?? [];
  if (groups.length > 0) {
    const grouped = new Set(groups.flatMap((group) => group.files));
    job.files = job.files.filter((file) => !grouped.has(file));
    for (const { rules, files, untyped } of groups) {
      const asked = new Set(rules);
      const narrow = new ESLint({ cwd, fix: false, globInputPaths: false, ruleFilter: ({ ruleId }) => !excluded.has(ruleId) && asked.has(ruleId), ...(untyped ? { overrideConfig: [{ files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'], languageOptions: { parserOptions: { projectService: false, project: null } } }] } : {}) });
      results.push(...(job.stream === undefined ? withNotes(await narrow.lintFiles(files), cwd) : await lintStreamed(narrow, files, job.stream, cwd)));
    }
  }
  if (groups.length > 0 && job.files.length === 0) { /* every file owed some rules only */ }
  else if (job.texts === undefined && job.stream !== undefined && !job.fix) results.push(...await lintStreamed(eslint, job.files, job.stream, cwd));
  else if (job.texts === undefined) results.push(...withNotes(await eslint.lintFiles(job.files), cwd));
  else for (const { file, text } of job.texts) results.push(...await eslint.lintText(text, { filePath: path.resolve(cwd, file) }));
  if (job.fix) await ESLint.outputFixes(results);
  if (job.graph !== undefined) await handOutGraph(job.graph, cwd);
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
