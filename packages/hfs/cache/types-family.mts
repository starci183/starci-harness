// types-family.mts - the `--types` family of the app check cache (contexts/project/check-cache.md, "Which step reuses what"): each workspace's `tsc --noEmit` through the
// app's own TypeScript, one program at a time. A program's key is the sha256 of everything the program reads: the hash of each tracked path it covers (`absent` for one the
// work tree lost), the entries staged for it and the untracked files its TypeScript reads (generated code); its record adds every other file `tsc` listed it read
// (`--listFiles`): each installed package by its lockfile digest (the TypeScript lib files, the `@types` and every package whose declarations the program loads) and
// each app file outside those folders by its hash (package-closure.mts), so a package bump re-runs the programs that read the package and no other. An unchanged
// key reuses the program's recorded diagnostics; a changed one runs that program's `tsc` in full. TypeScript's `.tsbuildinfo` speeds that run but is host state, not a result: it lives in the untracked tool cache and is
// never written into the app, so never committed. The workspace packages a program resolves through a build output are built before the first program runs (built-packages.mts), and
// the key of a program holds the tracked files of the built packages it depends on.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type * as TypeScript from 'typescript';
import { buildArtifacts } from '../runtime/scripts/hfs/program-artifacts.mjs';
import { completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { CACHE_DIR } from './types.mjs';
import { combineHashes, hashFile } from './hash.mjs';
import { recordLine, sortFindings } from './jsonl.mjs';
import { keyWithReads, readsContext, readsJson, readsOfData, readsOfPaths, sessionReadsContext } from './package-closure.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding } from './types.mjs';

/** The folder of the session that holds the records of this family. */
export const TYPES_FOLDER = 'check/types';
/** The step of a program's record. */
export const TSC_STEP = 'tsc';

/** One workspace program: `tsc -p <tsconfig> --noEmit`. Paths are app-relative posix. */
export interface TypesProgram {
  /** The record key, unique in the app (`be`, `fe/apps/web`). */
  readonly name: string;
  /** The tsconfig the program is built from. */
  readonly tsconfig: string;
  /** The folders (or files) the program reads, whose tracked paths make its key; defaults to the tsconfig's folder. */
  readonly reads?: readonly string[];
}

/** What the program reads that the content index does not hold. */
export interface ProgramInputs {
  /** Staged entries for the program's paths, as `path:blob` pairs (the machine reads the index). */
  readonly staged?: readonly string[];
  /** Untracked files its TypeScript program reads (what its tsconfig includes or an import resolves to that git does not track), app-relative. */
  readonly untracked?: readonly string[];
}

/** What one `tsc` run came to. */
export interface TscOutcome {
  readonly status: number;
  /** tsc's output, `--pretty false`, without the files it listed. */
  readonly output: string;
  /** The absolute paths of every file the program read (`--listFiles`). */
  readonly files: readonly string[];
}

/** The heap cap of one `tsc` child, MB, which the CLI hands over from the governor's `caps.tsc` (`hfsLimitsEnv`): the room at the start of the types step holds floor(room / cap) of them together. */
export const TSC_HEAP_ENV = 'STARCI_TSC_HEAP_MB';

export interface TypesFamilyOptions {
  readonly session: CheckSession;
  readonly programs: readonly TypesProgram[];
  /** Runs one program's `tsc`; `buildInfo` is where its `.tsbuildinfo` goes (the untracked tool cache). */
  readonly run: (program: TypesProgram, buildInfo: string, full?: boolean) => TscOutcome | Promise<TscOutcome>;
  /** The untracked tool cache of slot `app.tool-cache` (`<STARCI_CACHE_HOME>/<repo>/app-check`). */
  readonly toolCacheDir: string;
  readonly inputsOf?: (program: TypesProgram) => ProgramInputs;
  /** How many programs run `tsc` together, asked once when the family starts, from the room then (given the programs to run); absent, every program at once. */
  readonly concurrency?: (programs: number) => number;
  /** Programs that must not run now, because a package they read through its build output failed to build (built-packages.mts): reported incomplete, nothing of theirs stored. */
  readonly blocked?: ReadonlySet<string>;
}

export interface TypesFamilyResult {
  readonly ok: boolean;
  readonly ran: readonly string[];
  readonly reused: readonly string[];
  /** Programs whose `tsc` did not complete (no diagnostics and a failing status): nothing of theirs is stored. */
  readonly incomplete: readonly string[];
  readonly findings: readonly Finding[];
  readonly report: FamilyReport;
}

const posix = (file: string): string => file.split(path.sep).join('/');
const within = (file: string, prefix: string): boolean => prefix === '.' || prefix === '' || file === prefix || file.startsWith(`${prefix}/`);

/** The folders a program reads, app-relative: its `reads`, else the folder of its tsconfig. */
export function readsOf(program: TypesProgram): readonly string[] {
  return program.reads ?? [path.posix.dirname(program.tsconfig)];
}

/**
 * The key of a program: its tsconfig and every tracked path under what it reads by content hash (`absent` for a tracked path the work tree no longer holds), the staged
 * entries and the untracked inputs. Equal on every host for one commit; a program that reads nothing that changed keeps its key.
 */
export function programKey(program: TypesProgram, session: CheckSession, inputs: ProgramInputs = {}): string {
  const parts: Record<string, string> = {};
  const reads = readsOf(program);
  for (const file of session.index.paths) if (reads.some((prefix) => within(file, prefix)) || file === program.tsconfig) parts[`tracked:${file}`] = session.index.hashOf(file) ?? 'absent';
  for (const entry of inputs.staged ?? []) parts[`staged:${entry}`] = '1';
  for (const file of inputs.untracked ?? []) parts[`untracked:${file}`] = hashFile(path.join(session.root, file)) ?? 'absent';
  return combineHashes(parts);
}

/**
 * Where a program's `.tsbuildinfo` goes. It must be outside the app's committed cache, so a tool-cache folder configured inside `.starcistacks/cache` is refused: a
 * `.tsbuildinfo` holds versions and signatures, not results, and is never committed.
 */
export function tsBuildInfoPath(toolCacheDir: string, appRoot: string, program: TypesProgram): string {
  const file = path.join(path.resolve(toolCacheDir), 'tsbuildinfo', `${program.name.replaceAll('/', '__')}.tsbuildinfo`);
  const committed = path.resolve(appRoot, CACHE_DIR);
  if (file === committed || file.startsWith(`${committed}${path.sep}`)) throw new Error(`the tool cache ${toolCacheDir} is inside ${CACHE_DIR}: a .tsbuildinfo is host state and is never committed`);
  return file;
}

/** `text` with every occurrence of the app's absolute path removed, so a message carries app-relative posix paths only. */
export function relativise(text: string, appRoot: string): string {
  const root = path.resolve(appRoot);
  let out = text;
  for (const variant of new Set([root, root.split(path.sep).join('/')])) out = out.split(`${variant}/`).join('').split(`${variant}${path.sep}`).join('').split(variant).join('.');
  return out;
}

const DIAGNOSTIC = /^(.+?)\((\d+),(\d+)\): (?:error|warning) (TS\d+): (.*)$/u;
const GLOBAL_DIAGNOSTIC = /^(?:error|warning) (TS\d+): (.*)$/u;

/** The findings in tsc's `--pretty false` output: `file(line,col): error TS1234: message`, continuation lines joined to their message. Run from the app root. */
export function parseTscOutput(output: string, appRoot: string, fallbackPath: string): Finding[] {
  const findings: Finding[] = [];
  let last: { -readonly [K in keyof Finding]: Finding[K] } | undefined;
  for (const raw of output.split(/\r?\n/u)) {
    const line = relativise(raw, appRoot);
    const match = DIAGNOSTIC.exec(line);
    const global = match ? null : GLOBAL_DIAGNOSTIC.exec(line);
    if (match) {
      last = { path: (match[1] ?? '').replaceAll('\\', '/').replace(/^\.\//u, ''), line: Number(match[2]), column: Number(match[3]), rule: match[4] ?? '', message: match[5] ?? '' };
      findings.push(last);
    } else if (global) {
      last = { path: fallbackPath, line: 1, column: 1, rule: global[1] ?? '', message: global[2] ?? '' };
      findings.push(last);
    } else if (last !== undefined && /^\s+\S/u.test(line)) {
      last.message += `\n${line.trim()}`;
    }
  }
  return sortFindings(findings);
}

const identity = (finding: Finding): string => `${finding.path}\0${finding.rule}\0${finding.message}`;

/** A gate that lets `size` tasks run at once and the rest wait their turn, in order. */
function limiter(size: number): <T>(task: () => Promise<T> | T) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (active < size) active += 1;
    else await new Promise<void>((resolve) => { waiting.push(resolve); });
    try { return await task(); } finally {
      const next = waiting.shift();
      if (next === undefined) active -= 1; else next();
    }
  };
}

/**
 * Runs the type check of every program against the cache. A program whose key is unchanged takes its recorded diagnostics; a changed one runs in full (all of them
 * under `--full`). A run that produced no diagnostics and failed (tsc itself could not complete) stores nothing, and so does a program whose files changed while it ran.
 */
export async function runTypesFamily(options: TypesFamilyOptions): Promise<TypesFamilyResult> {
  const { session, programs, run, toolCacheDir } = options;
  const decision = session.decide('types');
  const previous = new Map(session.records(TYPES_FOLDER).filter((record) => record.step === TSC_STEP).map((record) => [record.path, record]));
  const progress = session.progress.step('types', 'tsc', programs.length);
  const records: CacheRecord[] = [];
  // Each program is journaled the moment it is judged (journal.mts): a run killed in the next program keeps this one.
  const journal = session.journal?.(TYPES_FOLDER, 'rec');
  const ran: string[] = [];
  const reused: string[] = [];
  const incomplete: string[] = [];
  const findings: Finding[] = [];
  let known = 0;
  let added = 0;
  let fixed = 0;
  let finished = 0;
  const context = sessionReadsContext(session);
  const onDisk = readsContext(session.root, () => undefined);
  // Every program whose key changed runs, as many together as `concurrency` gives at this start, each tsc a child the governor admits on its own; the answers are folded in program order.
  const together = Math.max(1, Math.floor(options.concurrency?.(programs.length) ?? programs.length));
  const gate = limiter(together);
  const judged = await Promise.all(programs.map(async (program) => {
    const inputs = options.inputsOf?.(program) ?? {};
    const key = programKey(program, session, inputs);
    if (options.blocked?.has(program.name) === true) return { program, before: undefined, current: [] as Finding[], record: undefined, state: 'incomplete' as const };
    const before = previous.get(program.name);
    const held = before === undefined ? null : readsOfData(before.data);
    if (decision.mode === 'diff' && before !== undefined && held !== null && before.hash === keyWithReads(key, held, context)) return { program, before, current: before.findings, record: before as CacheRecord | undefined, state: 'reused' as const };
    const outcome = await gate(() => run(program, tsBuildInfoPath(toolCacheDir, session.root, program), decision.mode === 'full'));
    const current = parseTscOutput(outcome.output, session.root, program.tsconfig);
    const reads = readsOfPaths(session.root, outcome.files, (file) => file === program.tsconfig || readsOf(program).some((prefix) => within(file, prefix)));
    let record: CacheRecord | undefined;
    if (!(current.length === 0 && outcome.status !== 0) && programKey(program, session, inputs) === key && keyWithReads(key, reads, onDisk) === keyWithReads(key, reads, context)) {
      record = { path: program.name, step: TSC_STEP, hash: keyWithReads(key, reads, context), findings: current, data: { reads: readsJson(reads) } };
      journal?.append([recordLine(record)]);
    }
    finished += 1;
    progress.tick(finished, 0, finished);
    return { program, before, current, record, state: record === undefined ? 'incomplete' as const : 'ran' as const };
  }));
  for (const { program, before, current, record, state } of judged) {
    if (state === 'reused') reused.push(program.name);
    else if (options.blocked?.has(program.name) !== true) ran.push(program.name);
    if (state === 'incomplete') incomplete.push(program.name);
    if (record !== undefined) records.push(record);
    const had = new Set((before?.findings ?? []).map(identity));
    const now = new Set(current.map(identity));
    for (const finding of current) if (had.has(identity(finding))) known += 1; else added += 1;
    for (const id of had) if (!now.has(id)) fixed += 1;
    findings.push(...current);
  }
  progress.tick(programs.length, reused.length, ran.length);
  progress.end();
  session.replace(TYPES_FOLDER, records);
  const report: FamilyReport = { family: 'types', mode: decision.mode, reason: decision.reason, checked: ran.length, reused: reused.length, newFindings: added, knownFindings: known, fixedFindings: fixed };
  session.report(report);
  return { ok: findings.length === 0 && incomplete.length === 0, ran, reused, incomplete, findings: sortFindings(findings), report };
}

/** The output of `tsc --listFiles --pretty false` split into the files it listed (absolute paths, one a line) and the rest, the diagnostics. */
export function splitListedFiles(output: string): { output: string; files: string[] } {
  const files: string[] = [];
  const rest: string[] = [];
  for (const line of output.split(/\r?\n/u)) {
    if (path.isAbsolute(line) && !DIAGNOSTIC.test(line)) files.push(line);
    else rest.push(line);
  }
  return { output: rest.join('\n'), files };
}

/** The launcher that runs tsc with the build artifacts hidden (tsc-launch.mts). */
const TSC_LAUNCH = fileURLToPath(new URL('./tsc-launch.mjs', import.meta.url));

/**
 * The build artifacts the program of `tsconfig` (absolute) would take as roots under `typescriptModule` (runtime/scripts/hfs/program-artifacts.mts): files its include globs reach
 * that git ignores and that are no generated code. None when the tsconfig cannot be read (tsc then reports it itself).
 */
export function programArtifacts(typescriptModule: string, tsconfig: string): string[] {
  try {
    const ts = createRequire(import.meta.url)(typescriptModule) as typeof TypeScript;
    const read = ts.readConfigFile(tsconfig, ts.sys.readFile);
    if (read.error !== undefined) return [];
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(tsconfig), undefined, tsconfig);
    return [...buildArtifacts(path.dirname(tsconfig), parsed.fileNames)].sort();
  } catch {
    return [];
  }
}

/**
 * The real `tsc` of an app: the program's own TypeScript (resolved from its folder, so the version the lockfile pins), `--noEmit` with an incremental build info in the
 * tool cache and `--listFiles`, run from the app root so paths in the diagnostics are app-relative. A program whose include globs reach build artifacts (a framework's
 * generated environment declaration and build-folder types, which a clean checkout lacks) runs through tsc-launch.mts with them hidden, so every checkout of one commit
 * type-checks the same program and records the same result.
 */
export function createTscRunner({ appRoot, typescriptFrom, execute }: { appRoot: string; typescriptFrom?: string; execute?: HeavyNodeRun | undefined }): TypesFamilyOptions['run'] {
  return async (program, buildInfo, full = false) => {
    const folder = path.resolve(appRoot, path.posix.dirname(program.tsconfig));
    const require = createRequire(typescriptFrom ?? path.join(folder, 'package.json'));
    const tsc = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
    fs.mkdirSync(path.dirname(buildInfo), { recursive: true });
    const typescriptModule = require.resolve('typescript');
    const hidden = programArtifacts(typescriptModule, path.resolve(appRoot, program.tsconfig));
    const hiddenFile = `${buildInfo}.hidden.json`;
    if (hidden.length > 0) fs.writeFileSync(hiddenFile, `${JSON.stringify(hidden)}
`);
    const launch = hidden.length > 0 ? [TSC_LAUNCH, typescriptModule, hiddenFile] : [tsc];
    const result = completedNode(await runHeavyNode(execute, {
      kind: 'tsc', cacheMode: !full && fs.existsSync(buildInfo) ? 'cache' : 'no-cache', label: `app check types tsc ${program.name}`, args: [...launch, '-p', posix(path.relative(appRoot, path.resolve(appRoot, program.tsconfig))), '--noEmit', '--incremental', '--tsBuildInfoFile', buildInfo, '--pretty', 'false', '--listFiles'],
      cwd: appRoot, maxBuffer: 256 * 1024 * 1024,
    }), 'tsc');
    return { status: result.status ?? 1, ...splitListedFiles(`${result.stdout}${result.stderr}`) };
  };
}
