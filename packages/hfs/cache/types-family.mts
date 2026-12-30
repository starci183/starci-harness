// types-family.mts - the `--types` family of the app check cache (contexts/lane/cache/what-is-reused.yaml): each workspace's `tsc --noEmit` through the
// app's own TypeScript, one program at a time. A program's key covers each tracked path, its content when the compiler may read it, staged entries and the
// untracked files its TypeScript reads (generated code). Its record adds every other file `tsc` listed it read
// (`--listFiles`): each installed package by its content digest (package-content.mts), else its lockfile digest (the TypeScript lib files, the `@types` and every package whose declarations the program loads) and
// each app file outside those folders by its hash (package-closure.mts), so a package bump re-runs the programs that read the package and no other. An unchanged
// key reuses the program's recorded diagnostics; a changed one runs that program's `tsc` in full. The program's effective settings (build-info.mts) are in its key, so a raised shared config that changes no setting keeps it.
// TypeScript's `.tsbuildinfo` speeds that run but is host state, not a result: it lives in the untracked tool cache and is never written into the app, so never
// committed; it is kept only while TypeScript may be trusted with it, and another checkout of the same content takes it over (build-info.mts). The workspace packages a program resolves through a build output are built before the first program runs (built-packages.mts), and
// the key of a program holds the tracked files of the built packages it depends on.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type * as TypeScript from 'typescript';
import { buildArtifacts } from '../runtime/scripts/hfs/program-artifacts.mjs';
import { allChildren, completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { CACHE_DIR } from './types.mjs';
import { isGeneratedOutput } from './codegen.mjs';
import { combineHashes, hashBytes, hashFile, hashText } from './hash.mjs';
import { recordLine, sortFindings } from './jsonl.mjs';
import { compareFindings } from './report.mjs';
import { checkedKey, indexToolReads, readsContext, readsJson, readsOfPaths } from './package-closure.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding } from './types.mjs';
import { adoptBuildInfo, configTokens, prepareBuildInfo, programSettings, sealBuildInfo, shareBuildInfo, type ProgramSettings } from './build-info.mjs';
import { git } from './git.mjs';
import { lockEntries, platformOwners } from './fingerprint.mjs';
import { withPackedFiles } from './package-content.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { installElsewhere } from './install-record.mjs';
import { slash } from '../runtime/scripts/lib/path-key.mjs';
import { blobId } from '../runtime/scripts/hfs/rules/data-adapter.mjs';
import { resolutionMatches, type Resolution } from './tsc-resolution.mjs';
import type { Selection } from './exported-types.mjs';

/** The code of this package that decides a program's verdict: this family and the launcher it spawns by its path. */
export const TYPES_JUDGE: readonly URL[] = [new URL('./types-family.mjs', import.meta.url), new URL('./tsc-launch.mjs', import.meta.url), new URL('./source-program.mjs', import.meta.url)];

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
  /** The digest of its effective settings (build-info.mts), so a shared config that changes a setting changes the key whatever file it lies in. */
  readonly settings?: string;
  /** The program's own tsconfig without comments, when the compiler could read it. */
  readonly configDigest?: string;
  /** The resolved compiler's source and configuration inputs. If unknown, key all tracked contents. */
  readonly needsContent?: (file: string, generated?: boolean) => boolean;
}

/** What one `tsc` run came to. */
export interface TscOutcome {
  readonly status: number;
  /** tsc's output, `--pretty false`, without the files it listed. */
  readonly output: string;
  /** The absolute paths of every file the program read (`--listFiles`). */
  readonly files: readonly string[];
  /** Missing candidates and package entry digests observed during resolution. */
  readonly resolution?: Resolution;
  /** The dependants a selected diagnostic judged besides the named files (absolute paths). */
  readonly added?: readonly string[];
}

export interface TypesFamilyOptions {
  /** The digest of the code that judges, when not read from this package (a spec says it). */
  readonly judge?: () => string | null;
  readonly session: CheckSession;
  readonly programs: readonly TypesProgram[];
  /** Generated files found before starting the compilers, including possible imports outside declared workspaces. */
  readonly generatedOutputs?: readonly string[];
  /** Runs one program's `tsc`; `buildInfo` is where its `.tsbuildinfo` goes (the untracked tool cache). */
  readonly run: (program: TypesProgram, buildInfo: string, full?: boolean) => TscOutcome | Promise<TscOutcome>;
  /** The untracked tool cache of slot `app.tool-cache` (`<STARCI_CACHE_HOME>/<repo>/app-check`). */
  readonly toolCacheDir: string;
  readonly inputsOf?: (program: TypesProgram) => ProgramInputs;
  /** Programs that must not run now, because a package they read through its build output failed to build (built-packages.mts): reported incomplete, nothing of theirs stored. */
  readonly blocked?: ReadonlySet<string>;
  /** Where build infos are offered to other checkouts; defaults to `tsbuildinfo-shared` beside the tool caches. */
  readonly sharedDir?: string;
  /** Seam for specs: the effective settings of a program. */
  readonly settingsOf?: (program: TypesProgram) => ProgramSettings | null;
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

/** Keep dependency names and resolution metadata in order. The installed files determine the effect of a new pin. */
function consumerManifest(root: string, file: string, expected: string): { digest: string; blob: string } | undefined {
  try {
    const bytes = fs.readFileSync(path.join(root, file));
    if (hashBytes(bytes) !== expected) return undefined;
    const data = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
    let hasPins = false;
    for (const key of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const group = data[key];
      if (group === undefined) continue;
      if (!group || typeof group !== 'object' || Array.isArray(group) || Object.values(group).some((value) => typeof value !== 'string')) return undefined;
      data[key] = Object.keys(group).sort();
      if (Object.keys(group).length > 0) hasPins = true;
    }
    if (!hasPins) return undefined;
    return { digest: hashText(JSON.stringify(data)), blob: blobId(bytes) };
  } catch { return undefined; }
}

/**
 * Keep every path and its presence, and every staged conflict. Only a file outside the compiler's source and config inputs can omit its content.
 * Remember its original hash in case the compiler lists it anyway. This includes generated sources outside the roots.
 */
export function programKey(program: TypesProgram, session: CheckSession, inputs: ProgramInputs = {}, omitted?: Map<string, string>): string {
  const parts: Record<string, string> = {};
  const reads = readsOf(program);
  const manifests = new Map<string, string>();
  const presenceOnly = (file: string, generated = false): boolean =>
    file !== program.tsconfig && inputs.needsContent?.(file, generated) === false;
  const addInput = (kind: 'tracked' | 'untracked', file: string, hash: string | undefined): void => {
    const eligible = kind === 'tracked' || isGeneratedOutput(file);
    const skipContent = hash !== undefined && eligible && presenceOnly(file, kind === 'untracked');
    if (skipContent) omitted?.set(file, hash);
    const manifest = path.posix.basename(file) === 'package.json';
    const projected = manifest && skipContent && kind === 'tracked' ? consumerManifest(session.root, file, hash) : undefined;
    if (projected) manifests.set(file, projected.blob);
    parts[`${kind}:${file}`] = projected?.digest ?? (skipContent && !manifest ? 'present' : hash ?? 'absent');
  };
  for (const file of session.index.paths) {
    if (file === program.tsconfig && inputs.configDigest !== undefined) parts[`config:${file}`] = inputs.configDigest;
    else if (file === program.tsconfig || reads.some((prefix) => within(file, prefix))) {
      addInput('tracked', file, session.index.hashOf(file));
    }
  }
  for (const entry of inputs.staged ?? []) {
    const file = /^(.+):[a-f0-9]+:0$/u.exec(entry)?.[1];
    if (file !== undefined && path.posix.basename(file) === 'package.json') {
      if (entry !== `${file}:${manifests.get(file) ?? ''}:0`) parts[`staged:${entry}`] = '1';
      else parts[`staged-manifest:${file}`] = '1';
    } else if (file !== undefined && presenceOnly(file)) parts[`staged-asset:${file}`] = '1';
    else parts[`staged:${entry}`] = '1';
  }
  for (const file of inputs.untracked ?? []) {
    addInput('untracked', file, hashFile(path.join(session.root, file)));
  }
  if (inputs.settings !== undefined) parts['#settings'] = inputs.settings;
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

/**
 * Runs the type check of every program against the cache. A program whose key is unchanged takes its recorded diagnostics; a changed one runs in full (all of them
 * under `--fresh`). A run that produced no diagnostics and failed (tsc itself could not complete) stores nothing, and so does a program whose files changed while it ran.
 */
export async function runTypesFamily(options: TypesFamilyOptions): Promise<TypesFamilyResult> {
  const { session, programs, run, toolCacheDir } = options;
  const decision = session.decide('types');
  const previous = indexToolReads(session.records(TYPES_FOLDER), TSC_STEP);
  const inspected = new Map<string, string | undefined>();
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
  // A relative import can cross workspace boundaries. Snapshot the outputs once before tsc. Only an actual
  // read depends on its bytes and the names beside it (an added index.ts can take priority over index.d.ts).
  const captured = new Map<string, string>();
  const siblings = new Map<string, Record<string, string>>();
  for (const file of options.generatedOutputs ?? []) {
    captured.set(file, hashFile(path.join(session.root, file)) ?? 'absent');
    const folder = path.posix.dirname(file);
    const names = siblings.get(folder) ?? {};
    names[file] = 'present';
    siblings.set(folder, names);
  }
  const shape = new Map([...siblings].map(([folder, names]) => [folder, combineHashes(names)]));
  const importContext = (snapshot: boolean): ReturnType<typeof withPackedFiles> => {
    const source = readsContext(session.root, (file) => snapshot ? session.index.hashOf(file) ?? captured.get(file) : undefined);
    return withPackedFiles(session.root, {
      packageDigest: (install) => source.packageDigest(install),
      hashOf: (file) => {
        const content = source.hashOf(file);
        const names = shape.get(path.posix.dirname(file));
        return names === undefined ? content : combineHashes({ content, names });
      },
    });
  };
  const context = importContext(true);
  const onDisk = importContext(false);
  const owners = platformOwners(lockEntries(session.root));
  const settingsOf = options.settingsOf ?? ((program: TypesProgram) => programSettings(session.root, path.resolve(session.root, program.tsconfig), (file) => session.index.hashOf(file) !== undefined));
  const sharedDir = options.sharedDir ?? path.resolve(toolCacheDir, '..', '..', 'tsbuildinfo-shared');
  // A run that never reads the cache (`--fresh`, a bypass) starts from no build info either; a raise only voids records, and TypeScript itself judges what moved.
  const fresh = decision.reason === '--fresh' || decision.reason.startsWith('a bypass run');
  // The code of hfs that judges stands in every key; a judge nobody can read keeps no record. On another tree's install nothing is taken over or handed on.
  const judge = options.judge === undefined ? judgeDigest(session.root, TYPES_JUDGE) : options.judge();
  const elsewhere = installElsewhere(session.root) !== null;
  const settingsDigest = (digest: string | undefined): string => (digest === undefined || judge === null ? 'unread' : combineHashes({ judge, settings: digest }));
  // Every program whose key changed is handed to the runner at once, each tsc a child of its own: the CLI's pool decides how many run together. A program that
  // waits holds its key and its arguments, never a compiled program. The answers are folded in program order, whatever order the children ended in.
  const judged = await allChildren(programs.map((program) => async () => {
    const settings = settingsOf(program);
    // A program whose settings nobody could read is judged every run.
    const given = options.inputsOf?.(program);
    // Only a stage-zero config with the same tokens is covered by the working config. Preserve conflicts and different staged content.
    const staged = given?.staged?.filter((entry) => {
      if (settings?.configDigest === undefined || !entry.startsWith(`${program.tsconfig}:`)) return true;
      const blob = /^([0-9a-f]+):0$/u.exec(entry.slice(program.tsconfig.length + 1))?.[1];
      if (blob === undefined) return true;
      const indexed = git(session.root, ['cat-file', 'blob', blob]);
      return !indexed.ok || settings.typescript.parseConfigFileTextToJson(program.tsconfig, indexed.stdout).error !== undefined
        || configTokens(settings.typescript, indexed.stdout) !== settings.configDigest;
    });
    const extra = staged === undefined ? given : { ...given, staged };
    const inputsOf = (resolved: ProgramSettings | null): ProgramInputs => ({
      ...extra, settings: settingsDigest(resolved?.digest),
      ...(resolved?.configDigest === undefined ? {} : { configDigest: resolved.configDigest }),
      ...(resolved?.needsContent === undefined ? {} : { needsContent: resolved.needsContent }),
    });
    const inputs = inputsOf(settings);
    const omitted = new Map<string, string>();
    const key = programKey(program, session, inputs, omitted);
    if (options.blocked?.has(program.name) === true) return { program, before: undefined, current: [] as Finding[], record: undefined, state: 'incomplete' as const };
    const stored = previous.get(program.name);
    const before = stored?.record;
    const probes = (before?.data as { resolution?: unknown } | undefined)?.resolution;
    const resolved = resolutionMatches(session.root, probes, inspected);
    const withProbes = (resolution: Resolution): string => combineHashes({ key, probes: combineHashes(resolution) });
    if (decision.mode === 'diff' && settings !== null && judge !== null && before !== undefined && stored !== undefined && resolved && before.hash === checkedKey(withProbes(probes), stored.reads, context)) return { program, before, current: before.findings, record: before as CacheRecord | undefined, state: 'reused' as const };
    const buildInfo = tsBuildInfoPath(toolCacheDir, session.root, program);
    const shared = { folder: sharedDir, program: program.name, key, buildInfo, appRoot: session.root };
    if (!fresh && !elsewhere && settings !== null) adoptBuildInfo(shared);
    const trusted = prepareBuildInfo(buildInfo, settings, fresh || (before !== undefined && !resolved));
    const outcome = await run(program, buildInfo, trusted === 'none');
    const current = parseTscOutput(outcome.output, session.root, program.tsconfig);
    // A config imported as JSON or named by a diagnostic also matters as a source, including its exact text and line numbers.
    const sources = [...outcome.files];
    if (current.some((finding) => finding.path === program.tsconfig)) sources.push(program.tsconfig);
    for (const finding of current) if (path.posix.basename(finding.path) === 'package.json') sources.push(finding.path);
    // A diagnostic with no file list gives no evidence that an excluded generated input was unused.
    if (outcome.files.length === 0) sources.push(...omitted.keys());
    // A nonstandard source the compiler actually listed must still be recorded and stable across this run.
    const folders = readsOf(program);
    const covered = (file: string): boolean => file !== program.tsconfig && !omitted.has(file) && folders.some((prefix) => within(file, prefix));
    // Only the tracked content index covers a file. Keep every untracked declaration tsc listed, including a dependency's build outputs.
    const reads = readsOfPaths(session.root, sources, (file) => covered(file) && session.index.hashOf(file) !== undefined, true, owners);
    let record: CacheRecord | undefined;
    // A verdict is what tsc ends with: clean and with the files it listed, or with diagnostics (exit 1 or 2). A tsc that died or listed nothing gave none.
    const verdict = outcome.status === 0 ? outcome.files.length > 0 : (outcome.status === 1 || outcome.status === 2) && current.length > 0;
    // The index is a snapshot. Flush checks the program name, so compare its tracked inputs to disk before journaling or sealing a build info.
    const unmoved = programKey(program, session, settings === null ? inputs : inputsOf(settingsOf(program))) === key
      && reads?.files.every((file) => !omitted.has(file) || omitted.get(file) === (session.index.hashOf(file) ?? hashFile(path.join(session.root, file)))) === true
      && session.unchanged(session.index.paths.filter((file) => file === program.tsconfig || covered(file)));
    const resolution = outcome.resolution ?? {};
    const base = withProbes(resolution);
    const hash = reads === null ? null : checkedKey(base, reads, context);
    if (judge !== null && reads !== null && verdict && unmoved && hash !== null && resolutionMatches(session.root, resolution) && checkedKey(base, reads, onDisk) === hash) {
      sealBuildInfo(buildInfo, settings);
      record = { path: program.name, step: TSC_STEP, hash, findings: current, data: { reads: readsJson(reads), resolution } };
      journal?.append([recordLine(record)]);
      if (current.length === 0 && settings !== null && !elsewhere) shareBuildInfo(shared);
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
    const delta = compareFindings(before?.findings ?? [], current);
    added += delta.newFindings;
    known += delta.knownFindings;
    fixed += delta.fixedFindings;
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
    const read = ts.readConfigFile(slash(tsconfig), ts.sys.readFile);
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
export function createTscRunner({ appRoot, typescriptFrom, execute, diagnosticsOnly, selection }: { appRoot: string; typescriptFrom?: string; execute?: HeavyNodeRun | undefined; diagnosticsOnly?: boolean; selection?: Selection }): TypesFamilyOptions['run'] {
  return async (program, buildInfo, full = false) => {
    const folder = path.resolve(appRoot, path.posix.dirname(program.tsconfig));
    const require = createRequire(typescriptFrom ?? path.join(folder, 'package.json'));
    fs.mkdirSync(path.dirname(buildInfo), { recursive: true });
    const typescriptModule = require.resolve('typescript');
    const hidden = programArtifacts(typescriptModule, path.resolve(appRoot, program.tsconfig));
    const exchange = fs.mkdtempSync(path.join(path.dirname(buildInfo), 'tsc-'));
    try {
      const file = path.join(exchange, 'paths.json');
      fs.writeFileSync(file, JSON.stringify(hidden));
      if (diagnosticsOnly && selection) fs.writeFileSync(path.join(exchange, 'selected.json'), JSON.stringify(selection));
      const result = completedNode(await runHeavyNode(execute, {
        kind: 'tsc', cacheMode: !full && fs.existsSync(buildInfo) ? 'cache' : 'no-cache', label: `app check types tsc ${program.name}`, args: [TSC_LAUNCH, typescriptModule, file, ...(diagnosticsOnly ? ['--diagnostics-only'] : []), '-p', posix(path.relative(appRoot, path.resolve(appRoot, program.tsconfig))), '--noEmit', ...(diagnosticsOnly ? [] : ['--incremental']), '--tsBuildInfoFile', buildInfo, '--pretty', 'false', '--listFiles'],
        cwd: appRoot, workloadDir: folder, maxBuffer: 256 * 1024 * 1024,
      }), 'tsc');
      const report = { status: result.status ?? 1, ...splitListedFiles(`${result.stdout}${result.stderr}`) };
      const judged = path.join(exchange, 'judged.json');
      if (diagnosticsOnly) return fs.existsSync(judged) ? { ...report, added: JSON.parse(fs.readFileSync(judged, 'utf8')) as string[] } : report;
      const resolution = JSON.parse(fs.readFileSync(file, 'utf8')) as Resolution;
      if (!resolution || typeof resolution !== 'object' || Array.isArray(resolution)) throw new Error('tsc did not report its resolution inputs');
      return { ...report, resolution };
    } finally { fs.rmSync(exchange, { recursive: true, force: true }); }
  };
}
