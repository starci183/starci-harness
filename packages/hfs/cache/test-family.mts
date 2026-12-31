// test-family.mts - the `test` family of the app check (contexts/work/lane.md). Each unit spec has a closure key: the sha256 of
// the spec, every module Jest's own resolver reaches from it (with the project's moduleNameMapper, jest.mock targets and setup files), its snapshot file and its
// project's configuration. An import of a barrel leads to the files that define the names, as it does when the preset runs the spec (its straight imports), and the key
// holds where such imports lead, not the barrels. Its record adds what the spec's run loaded (the preset's runtime records it): each installed package by its lockfile digest and
// each app file outside the closure by its hash (package-closure.mts). A run on this computer runs only the specs no kept record answers for (spec-store.mts), so a
// package bump runs the specs that loaded the package and no other; CI has no store and runs them all. The coverage of each spec is kept per source as covered or not
// covered items (never hit counts), a failed spec keeps nothing, and the per-file threshold is judged on the merged total of every spec, never on the partial run Jest
// itself saw. Each spec's coverage file is turned into its record once, while Jest still runs, and removed. The lcov written is the merged total, folded one record at a
// time, the one Codecov and Sonar read. Integration, e2e and contract specs are not this family's: they always run in full (ALWAYS_FULL_PROJECTS).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { childrenInTurn, completedNode, isMeasured, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { combineHashes, hashFile, hashText } from './hash.mjs';
import { canonicalJson } from './jsonl.mjs';
import { checkedKey, installOf, readsContext, readsOfPaths, type ToolReads } from './package-closure.mjs';
import { sourcesOf, specRecord, type Probe, type SourceItems, type SpecRecord, type SpecStore } from './spec-store.mjs';
import type { CheckSession, FamilyReport } from './types.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { typescriptFrom } from './app-typescript.mjs';
import { lockEntries, lockPackageName, manifestShape, packageDigests, platformOwners } from './lockfile.mjs';
import { withPackedFiles, contentDigestOf } from './package-content.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { createHash, randomUUID } from 'node:crypto';

/** How often the spec coverage a running Jest has written is turned into records and kept, in ms. */
export const DRAIN_MS = 10_000;
/** The Jest projects a warm run never skips: they reach services, data and time a key cannot hold. */
export const ALWAYS_FULL_PROJECTS = ['integration', 'e2e', 'contract'] as const;

/** What the reporter of @starci/jest-preset wrote for one spec (`SpecCoverageFile`), with source paths relative to the Jest root. */
export interface SpecCoverageOutput {
  /** The name of the file the reporter wrote it to, when the environment tells (what a drain of a running Jest skips the next time). */
  readonly file?: string;
  readonly spec: string;
  readonly passed: boolean;
  readonly sources: Readonly<Record<string, SourceItems>>;
  /** What the spec's run loaded (paths relative to the Jest root: each installed package's root folder, every other file), or null when nothing was recorded. */
  readonly loaded: readonly string[] | null;
}

/** What a Jest run of some specs came to. */
export interface RunOutcome {
  /** The process exit status (non-zero when any spec failed; the records, not the status, say which). */
  readonly status: number;
  /** Jest's own output, for the diagnosis of a failed spec. */
  readonly output: string;
}

/** What the family needs of Jest: the specs, each spec's closure, the project's configuration, and a way to run specs. All paths are app-relative posix. */
export interface JestEnvironment {
  /** Every unit spec. */
  readonly specs: readonly string[];
  /** Every local module the spec loads, transitively, the setup files of the project included. Never a path under `node_modules`. */
  closureOf(spec: string): readonly string[];
  /** The digest of where the straight imports of the spec and its closure lead, from what was read of the files since the last `reread`. */
  importsOf?(spec: string): string;
  /** The files may have changed: `importsOf` reads them again. */
  reread?(): void;
  /** The digest of the unit project's configuration, free of host paths. */
  readonly configHash: string;
  readonly configUnchanged?: () => boolean;
  /** Runs `specs` (all of them when `specs` is every spec) writing the per-spec coverage into `coverageDir`. */
  run(specs: readonly string[], coverageDir: string): RunOutcome | Promise<RunOutcome>;
  /**
   * Reads what the reporter wrote into `coverageDir`. With `skip` (the names of files already read) it is a drain of a Jest still running: it reads only the
   * other files and leaves a file the reporter has not finished writing for the next drain. The family removes each file it has turned into a record.
   */
  readCoverage(coverageDir: string, skip?: ReadonlySet<string>): readonly SpecCoverageOutput[];
}

/** The union of the stored records, written as the lcov and coverage-final.json of the Jest root (`<root>/coverage`). */
export type MergeSpecRecords = (records: Iterable<Readonly<Record<string, SourceItems>>>, args: { outDir: string; reportRoot: string; recordRoot: string }) => void;
/** The per-file threshold (`coverage-below`) judged on a report; `starci app check --coverage-from` is this judgement. */
export type JudgeCoverage = (lcov: string) => { readonly ok: boolean; readonly findings: ReadonlyArray<{ readonly code?: string; readonly path?: string; readonly message?: string }> };

export interface TestFamilyOptions {
  readonly session: CheckSession;
  readonly jest: JestEnvironment;
  /** The Jest root, app-relative posix (`be`). Source paths in the records are app-relative, so they carry it. */
  readonly side: string;
  readonly merge: MergeSpecRecords;
  readonly judge: JudgeCoverage;
  /** The records of this computer, or why the run has none: every spec runs then and nothing is kept. */
  readonly store: SpecStore | string;
  /** Every spec runs; what is kept is written anew and a kept record this run speaks against goes (`--fresh`). */
  readonly fresh?: boolean;
  /** The file that tells which records the merged coverage of this checkout was made of; none, and every run merges. */
  readonly mergeNote?: string | undefined;
  /** Where the temporary per-spec coverage goes; defaults to a fresh folder of the OS temp dir. */
  readonly scratch?: string;
  /** How often the coverage a running Jest wrote is turned into records, in ms (DRAIN_MS). */
  readonly drainMs?: number;
}

/** The outcome of the family. `ok` is false when a spec failed or the merged total is below the threshold. */
export interface TestFamilyResult {
  readonly ok: boolean;
  readonly ran: readonly string[];
  readonly reused: readonly string[];
  /** Specs that failed, did not report, or whose inputs changed: nothing of theirs is stored. A run whose runner died leaves its unreported specs out. */
  readonly failed: readonly string[];
  /** The part of `failed` whose closure changed on disk during the run (a merge or a codegen mid-run): not a failure of the spec itself. */
  readonly changed: readonly string[];
  /**
   * The runner's death (runnerDeath): its fatal line (a V8 heap limit) or its exit, when Jest ended before every spec it ran reported. Its specs that
   * never reported are counted in `unreported`, never in `failed`: one runner failure, not one per spec.
   */
  readonly died: { readonly line: string; readonly unreported: number } | undefined;
  /** The merged lcov, or undefined when no spec has a record. */
  readonly lcov: string | undefined;
  readonly threshold: ReturnType<JudgeCoverage> | undefined;
  readonly report: FamilyReport;
  /** Jest's output of the specs that ran, kept for the diagnosis of failures. */
  readonly output: string;
}

const posix = (file: string): string => file.split(path.sep).join('/');

/** The snapshot file Jest keeps beside a spec. */
export function snapshotOf(spec: string): string {
  return `${path.posix.dirname(spec)}/__snapshots__/${path.posix.basename(spec)}.snap`;
}

/**
 * The closure key of a spec: the spec, each module of its closure and its snapshot by content hash (`absent` for one the work tree lacks, so a deleted dependency
 * changes the key), where their straight imports lead, and the project configuration. The same files give the same key on every host.
 */
export function specKey({ spec, closure, configHash, imports = '', hashOf }: { spec: string; closure: readonly string[]; configHash: string; imports?: string | undefined; hashOf: (file: string) => string | undefined }): string {
  const parts: Record<string, string> = { '#config': configHash, '#imports': imports };
  for (const file of [spec, snapshotOf(spec), ...closure]) parts[file] = hashOf(file) ?? 'absent';
  return combineHashes(parts);
}

function recordOf({ spec, key, file, side, reads, probes }: { spec: string; key: string; file: SpecCoverageOutput; side: string; reads: ToolReads; probes: Record<string, Probe> }): SpecRecord {
  const prefixed: Record<string, SourceItems> = {};
  // A source is relative to the Jest root; a root package's (`../packages/<name>/...`) is outside it, so the joined path is normalised to the app root.
  for (const [source, items] of Object.entries(file.sources)) prefixed[side === '' || side === '.' ? source : path.posix.normalize(`${side}/${source}`)] = items;
  // `!alone:<n>` of the preset's runtime: the spec passed only in an environment of its own, a library keeps what an earlier spec did.
  return specRecord({ spec, key, reads, probes, alone: file.loaded?.some((entry) => entry.startsWith('!alone:')) === true }, prefixed);
}

/**
 * What the preset's runtime says of a spec's run beside the files it read: `!noted` (it sees what the spec reads through `fs`), `!list:<folder>` (the spec listed
 * one), `!child:<kind>` (it started a process or a worker, or globbed: what that reads cannot be seen). Unkept: a verdict that no record may stand for.
 */
export function specReads(loaded: readonly string[], appRoot: string, side: string): { paths: string[]; unkept: boolean } {
  const paths: string[] = [];
  let unkept = !loaded.includes('!noted');
  for (const entry of loaded) {
    if (entry.startsWith('!child:')) unkept = true;
    else if (entry.startsWith('!list:')) {
      const folder = path.resolve(appRoot, side, entry.slice('!list:'.length));
      const relative = posix(path.relative(appRoot, folder));
      if (relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) continue;
      // A listing inside an installed package is that package, held by its content; any other folder of the app can gain a file that no record names.
      if (/(?:^|\/)node_modules\/(?:@[^/]+\/)?[^@/.][^/]*/u.test(relative)) paths.push(path.resolve(appRoot, installOf(relative) ?? relative));
      else unkept = true;
    } else if (!entry.startsWith('!')) paths.push(path.resolve(appRoot, side, entry));
  }
  return { paths, unkept };
}

/** What stands at a path: a record holds it for every file it read, since a folder and nothing hash alike. */
function kindOf(file: string): 'file' | 'dir' | 'none' {
  try { return fs.statSync(file).isDirectory() ? 'dir' : 'file'; } catch { return 'none'; }
}

/** Of the files a spec read, those that are no file: the folders it looked at and what it did not find. */
function probesOf(appRoot: string, files: readonly string[]): Record<string, Probe> {
  return Object.fromEntries(files.flatMap((file) => {
    const kind = kindOf(path.join(appRoot, file));
    return kind === 'file' ? [] : [[file, kind] as const];
  }));
}

/** Whether everything a record's spec looked at still is what it was: a file, a folder, or nothing. */
function probesHold(files: readonly string[], probes: Readonly<Record<string, string>>, kindAt: (file: string) => string): boolean {
  return files.every((file) => kindAt(file) === (probes[file] ?? 'file'));
}

/** `read` asked once per file: many specs read the same ones, and one pass over the specs takes the tree as it is at that pass. */
function once<T>(read: (file: string) => T): (file: string) => T {
  const known = new Map<string, T>();
  return (file) => {
    if (!known.has(file)) known.set(file, read(file));
    return known.get(file) as T;
  };
}

/** The line a V8 heap exhaustion prints (`FATAL ERROR: Reached heap limit ...`, `JavaScript heap out of memory`, the last Mark-Compact). */
const HEAP_LINE = /^.*(?:FATAL ERROR:.*heap|JavaScript heap out of memory|Reached heap limit).*$/mu;

/**
 * Whether the runner itself died rather than a spec failing: its output carries a V8 heap exhaustion, or it exited non-zero with specs that
 * never reported. Returns the line that says so, or undefined when every spec ran to its own verdict.
 */
export function runnerDeath(outcome: RunOutcome, unreported: number): string | undefined {
  const heap = HEAP_LINE.exec(outcome.output)?.[0]?.trim();
  if (heap !== undefined && unreported > 0) return heap;
  if (outcome.status !== 0 && unreported > 0 && /\b(?:SIGABRT|SIGKILL|SIGSEGV|exit(?:ed)? (?:with )?code 13[47])\b|Aborted|Segmentation fault/u.test(outcome.output)) {
    return outcome.output.split(/\r?\n/u).find((line) => /SIGABRT|SIGKILL|SIGSEGV|13[47]|Aborted|Segmentation fault/u.test(line))?.trim();
  }
  return undefined;
}

/** What a merge writes that is read after it. */
const MERGED_FILES = ['coverage-final.json', 'lcov.info'] as const;

/** The digest of the merged coverage in `outDir`, or null while a file of it is missing. */
function mergedDigest(outDir: string): string | null {
  const parts: Record<string, string> = {};
  for (const name of MERGED_FILES) {
    const hash = hashFile(path.join(outDir, name));
    if (hash === undefined) return null;
    parts[name] = hash;
  }
  return combineHashes(parts);
}

/** The records a merge was made of and what it wrote (`TestFamilyOptions.mergeNote`). */
interface MergeNote { readonly key: string; readonly wrote: string }

/** The note in `file`, or undefined when there is none that reads. */
function noteIn(file: string | undefined): MergeNote | undefined {
  if (file === undefined) return undefined;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as MergeNote; } catch { return undefined; }
}

/**
 * Merges the records into `<side>/coverage`, unless the files there are the ones a merge of the very same records wrote. That is known by a note of this checkout alone (the
 * files are no part of a commit): what went in (every record whole, in order, the settings that hold the judge and the preset, the lockfile that holds the libraries it merges
 * and writes with, Node, and the folder, since coverage-final.json names absolute paths) and the digest of what came out, which is read again from the files each time.
 */
function mergeOnce({ root, records, side, configHash, merge, note }: { root: string; records: readonly SpecRecord[]; side: string; configHash: string; merge: MergeSpecRecords; note: string | undefined }): string {
  const rootDir = path.join(root, side);
  const outDir = path.join(rootDir, 'coverage');
  const key = combineHashes({ '#settings': configHash, '#lock': hashFile(path.join(root, 'package-lock.json')) ?? 'absent', '#node': process.version, '#root': path.resolve(rootDir),
    '#records': combineHashes(Object.fromEntries(records.map(({ spec, bytes }) => [spec, createHash('sha256').update(bytes).digest('hex')]))) });
  const last = noteIn(note);
  if (last?.key !== key || last.wrote !== mergedDigest(outDir)) {
    merge((function* sources() { for (const record of records) yield sourcesOf(record); })(), { outDir, reportRoot: rootDir, recordRoot: root });
    const wrote = mergedDigest(outDir);
    if (note !== undefined && wrote !== null) {
      try {
        fs.mkdirSync(path.dirname(note), { recursive: true });
        fs.writeFileSync(note, `${JSON.stringify({ key, wrote } satisfies MergeNote)}\n`);
      } catch { /* the next run merges again */ }
    }
  }
  return path.join(outDir, 'lcov.info');
}

/** A reader of file hashes that takes each file as it is now: a file whose time and size stayed is not read again. */
function hashesNow(root: string): (file: string) => string | undefined {
  const known = new Map<string, { readonly stamp: string; readonly hash: string | undefined }>();
  return (file) => {
    const absolute = path.join(root, file);
    let stamp = 'none';
    try { const stat = fs.statSync(absolute); stamp = `${String(stat.mtimeMs)} ${String(stat.ctimeMs)} ${String(stat.size)}`; } catch { /* nothing there */ }
    const hit = known.get(file);
    if (hit?.stamp === stamp) return hit.hash;
    const hash = hashFile(absolute);
    known.set(file, { stamp, hash });
    return hash;
  };
}

/**
 * Runs the unit specs a kept record does not answer for, all of them with `fresh` or without a store. A passing spec's record is written while Jest still runs, once the files
 * it stands on are the ones the run began with; a failing spec leaves none. The merged total is written to `<side>/coverage/lcov.info` and judged.
 */
export async function runTestFamily(options: TestFamilyOptions): Promise<TestFamilyResult> {
  const { session, jest, side, merge, judge, fresh: anew = false } = options;
  const store = typeof options.store === 'string' ? undefined : options.store;
  const { root } = session;
  const fromDisk = once((file) => hashFile(path.join(root, file)));
  const hashOf = (file: string): string | undefined => session.index.hashOf(file) ?? fromDisk(file);
  const kindAt = once((file) => kindOf(path.join(root, file)));
  const context = withPackedFiles(root, readsContext(root, hashOf)), owners = platformOwners(lockEntries(root));
  const keys = new Map(jest.specs.map((spec) => [spec, specKey({ spec, closure: jest.closureOf(spec), configHash: jest.configHash, imports: jest.importsOf?.(spec), hashOf })]));
  const localOf = (spec: string): string => keys.get(spec) as string;
  /** The kept record that answers for each spec now. */
  const held = new Map(jest.specs.flatMap((spec) => {
    const found = store?.candidates(localOf(spec)).find((record) => record.spec === spec && record.key === checkedKey(localOf(spec), record.reads, context) && probesHold(record.reads.files, record.probes, kindAt));
    return found === undefined ? [] : [[spec, found] as const];
  }));
  const kept = anew ? [] : [...held.values()];
  const toRun = anew ? jest.specs : jest.specs.filter((spec) => !held.has(spec));

  const progress = session.progress.step('test', 'unit specs', jest.specs.length);
  progress.tick(kept.length, kept.length, 0);
  const fresh: SpecRecord[] = [];
  const failed: string[] = [];
  /** Specs whose verdict and coverage count in this run and that leave no record: what they rest on cannot be named. */
  const unkept = new Set<string>();
  // Count reasons once per spec. A suite can both glob and launch a child. Never echo a marker supplied by the reporter.
  const reasons = new Map<string, number>();
  const changed: string[] = [];
  let unwritten = 0;
  let output = '';
  let died: TestFamilyResult['died'];
  if (toRun.length > 0) {
    const scratch = options.scratch ?? fs.mkdtempSync(path.join(os.tmpdir(), 'starci-spec-coverage-'));
    try {
      fs.rmSync(scratch, { recursive: true, force: true });
      fs.mkdirSync(scratch, { recursive: true });
      // Each spec's coverage file becomes its record as soon as it is read, is kept at once (a Jest killed after most of its specs keeps theirs) and is removed.
      const drained = new Set<string>();
      const outcomes = new Map<string, SpecRecord | null>();
      const hashNow = hashesNow(root);
      const bySideRelative = new Map(toRun.map((spec) => [posix(path.relative(path.join(root, side), path.join(root, spec))), spec] as const));
      const collect = (skip: ReadonlySet<string> | undefined): void => {
        const stable = jest.configUnchanged?.() !== false;
        for (const file of jest.readCoverage(scratch, skip)) {
          if (file.file !== undefined) drained.add(file.file);
          const spec = bySideRelative.get(file.spec);
          if (spec !== undefined && !outcomes.has(spec)) {
            const local = localOf(spec);
            const covered = new Set([spec, snapshotOf(spec), ...jest.closureOf(spec)]);
            const said = file.passed && file.loaded !== null ? specReads(file.loaded, root, side) : null;
            const observed = said === null || said.unkept ? null : readsOfPaths(root, said.paths, (entry) => covered.has(entry), true, owners);
            const key = observed === null ? null : checkedKey(local, observed, context);
            if (said === null) outcomes.set(spec, null);
            else {
              const reads = key === null || observed === null ? { packages: [], files: [] } : observed;
              // Held as its bytes from here on (memory plan, streaming): the coverage of every spec, unpacked, is hundreds of MB in a large app.
              const record = recordOf({ spec, key: key ?? local, file, side, reads, probes: probesOf(root, reads.files) });
              outcomes.set(spec, record);
              if (key === null) {
                unkept.add(spec);
                const loaded = file.loaded ?? [];
                const kinds = ['cluster', 'glob', 'process', 'worker'].filter((kind) => loaded.includes(`!child:${kind}`));
                if (!kinds.length) kinds.push(loaded.some((entry) => entry.startsWith('!child:')) ? 'hidden reads'
                  : !loaded.includes('!noted') ? 'unobserved reads' : said.unkept ? 'directory listing' : 'unresolved dependencies');
                for (const kind of kinds) reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
              }
              // The run began with other files than the spec may have read: what it proved is not known, and the last look below says so.
              else if (stable && store !== undefined && [...covered, ...reads.files].every((entry) => hashNow(entry) === hashOf(entry)) && !store.write(local, record)) unwritten += 1;
            }
          }
          if (file.file !== undefined) fs.rmSync(path.join(scratch, file.file), { force: true });
        }
      };
      const drain = (): void => {
        try { collect(drained); } catch { /* a drain that cannot read now is tried again; the family reads everything when Jest ends */ }
      };
      const timer = setInterval(drain, options.drainMs ?? DRAIN_MS);
      timer.unref();
      let outcome: RunOutcome;
      try {
        outcome = await jest.run(toRun, scratch);
      } catch (error) {
        // A run that was only measured leaves no record, so what it had kept goes too.
        if (isMeasured(error)) for (const [spec, record] of outcomes) if (record !== null) store?.drop(localOf(spec), record);
        throw error;
      } finally {
        clearInterval(timer);
      }
      collect(undefined);
      output = outcome.output;
      const silent = toRun.filter((spec) => !outcomes.has(spec));
      const line = runnerDeath(outcome, silent.length);
      if (line !== undefined) died = { line, unreported: silent.length };
      for (const spec of toRun) {
        const record = outcomes.get(spec);
        if (record !== undefined && record !== null) fresh.push(record);
        else if (record === null || died === undefined) failed.push(spec);
      }
    } finally {
      if (options.scratch === undefined) fs.rmSync(scratch, { recursive: true, force: true });
    }
  }
  // Recheck every candidate against disk, including a reused spec whose inputs another running spec could change.
  const nowOnDisk = once((file) => hashFile(path.join(root, file)));
  const onDisk = withPackedFiles(root, readsContext(root, nowOnDisk));
  const configStable = jest.configUnchanged?.() !== false;
  if (toRun.length > 0) jest.reread?.();
  const freshSpecs = new Set(fresh.map(({ spec }) => spec));
  const records = [...kept, ...fresh].filter((record) => {
    const { spec, reads } = record;
    const local = specKey({ spec, closure: jest.closureOf(spec), configHash: jest.configHash, imports: jest.importsOf?.(spec), hashOf: nowOnDisk });
    if (configStable && local === localOf(spec) && (unkept.has(spec) || checkedKey(local, reads, onDisk) === record.key)) return true;
    // What this run wrote of it may stand on either state of the files. A record it only read still tells the truth of the files it names.
    if (freshSpecs.has(spec)) store?.drop(localOf(spec), record);
    failed.push(spec);
    changed.push(spec);
    return false;
  });
  const settled = new Map(records.map((record) => [record.spec, record]));
  const reused = kept.filter(({ spec }) => settled.has(spec));
  progress.tick(jest.specs.length, reused.length, toRun.length);
  progress.end();

  // A kept record that a fresh run does not come to again was not to be trusted.
  const refuted = anew ? [...held.values()].filter(({ spec, key }) => failed.includes(spec) || settled.get(spec)?.key !== key) : [];
  for (const record of refuted) store?.drop(localOf(record.spec), record);
  for (const record of reused) store?.used(localOf(record.spec), record);
  if (toRun.length > 0) store?.sweep();

  let lcov: string | undefined;
  let threshold: TestFamilyResult['threshold'];
  if (records.length > 0) {
    // In the order of the specs, whichever ran now: istanbul's merge depends on it where two specs split a range differently.
    lcov = mergeOnce({ root, records: records.sort((a, b) => byCodeUnit(a.spec, b.spec)), side, configHash: jest.configHash, merge, note: options.mergeNote });
    // A failed spec leaves its sources short in the total, so the threshold is judged only when every spec reported.
    if (failed.length === 0 && died === undefined) threshold = judge(lcov);
  }
  const thresholdFindings = threshold?.findings.length ?? 0;
  const alone = records.filter((record) => record.alone).map(({ spec }) => spec);
  const notes = [
    ...(unkept.size === 0 ? [] : [`${String(unkept.size)} ${unkept.size === 1 ? 'spec leaves' : 'specs leave'} no record: ${[...reasons.keys()].sort().map((kind) => `${kind}: ${String(reasons.get(kind))}`).join(', ')}`]),
    ...(unwritten === 0 ? [] : [`${String(unwritten)} ${unwritten === 1 ? 'record' : 'records'} could not be written to ${store?.folder ?? ''}`]),
    ...(refuted.length === 0 ? [] : [`the kept ${refuted.length === 1 ? 'record' : 'records'} of ${refuted.map(({ spec }) => spec).sort().join(', ')} said otherwise and ${refuted.length === 1 ? 'is' : 'are'} removed`]),
    ...(alone.length === 0 ? [] : [`${String(alone.length)} ${alone.length === 1 ? 'spec passes' : 'specs pass'} only in an environment of ${alone.length === 1 ? 'its' : 'their'} own, a library keeps what an earlier spec did: ${alone.sort().join(', ')}`]),
  ];
  const reason = anew ? '--fresh' : typeof options.store === 'string' ? options.store : 'against the records of this computer';
  const report: FamilyReport = {
    family: 'test',
    mode: anew || store === undefined ? 'full' : 'diff',
    reason: notes.length === 0 ? reason : `${reason} (${notes.join('; ')})`,
    checked: toRun.length,
    reused: reused.length,
    newFindings: failed.length + (died === undefined ? 0 : 1) + thresholdFindings,
    knownFindings: 0,
    fixedFindings: 0,
  };
  session.report(report);
  return { ok: failed.length === 0 && died === undefined && (threshold?.ok ?? records.length === 0), ran: toRun, reused: reused.map(({ spec }) => spec), failed, changed, died, lcov, threshold, report, output };
}

// ---- the real Jest of an app ------------------------------------------------------------------------------------------------------------------------------

/** The part of a Jest project config the closure needs. A project's `roots` are where its haste map finds its files. */
interface ProjectConfigLike {
  readonly rootDir: string;
  readonly displayName?: { readonly name?: string };
  readonly setupFiles?: readonly string[];
  readonly setupFilesAfterEnv?: readonly string[];
  readonly [key: string]: unknown;
}
interface JestContextLike {
  readonly hasteFS: { matchFiles(pattern: RegExp | string): string[]; exists(file: string): boolean };
  readonly resolver: unknown;
}
interface RuntimeLike { createContext(config: ProjectConfigLike, options: Record<string, unknown>): Promise<JestContextLike> }
/** What `straightImportsOf` of the preset answers for a file: its straight imports as written, the files these load and the ones it names and does not load. */
interface Straightened { readonly imports: string; readonly targets: readonly string[]; readonly passed: readonly string[] }
interface StraightModule { straightImportsOf(ts: typeof import('typescript'), config: ProjectConfigLike): (file: string) => Straightened }
interface DependencyResolverLike { resolve(file: string, options?: unknown): string[] }
interface ReadConfigsResult { readonly configs: readonly ProjectConfigLike[]; readonly globalConfig: Readonly<Record<string, unknown>> }

/**
 * The digest of a project config with host paths turned into `<root>` (the Jest root) and `<app>` (the app root, where the install the preset,
 * transform and setup files resolve into sits), and the keys that differ per host dropped: one commit hashes alike in every checkout and on CI.
 */
export function projectConfigHash(config: ProjectConfigLike, appRoot: string = path.dirname(config.rootDir)): string {
  const forms = (folder: string): string[] => [folder, folder.split(path.sep).join('/')].filter((value, index, all) => value !== '' && all.indexOf(value) === index);
  const variants: Array<[string, string]> = [...forms(config.rootDir).map((form): [string, string] => [form, '<root>']), ...forms(path.resolve(appRoot)).map((form): [string, string] => [form, '<app>'])];
  const strip = (value: unknown): unknown => {
    if (typeof value === 'string') return variants.reduce((text, [variant, name]) => text.split(variant).join(name), value).split('\\').join('/');
    if (Array.isArray(value)) return value.map(strip);
    if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).filter(([key]) => !['cacheDirectory', 'id', 'cwd'].includes(key)).map(([key, item]) => [key, strip(item)]));
    return value;
  };
  return combineHashes({ config: canonicalJson(strip(config)) });
}

/** The code of this package that decides how a spec is run and what its record holds. */
export const TEST_JUDGE: readonly URL[] = [new URL('./test-family.mjs', import.meta.url)];

/** The packages whose code runs a spec or builds its config and that no record of the spec's own run names (the runner, the reporter, the resolver). */
export const TEST_HARNESS = ['@starci/jest-preset', '@starci/test-world'] as const;

/** The packages the runner is made of (Jest, its transform and the compiler the transform runs), by name: no run of a spec names them. */
const RUNNER = /^(?:jest|jest-.+|@jest\/.+|babel-jest|babel-plugin-istanbul|babel-preset-jest|ts-jest|typescript|@swc\/jest|@swc\/core|expect|pretty-format|v8-to-istanbul|@bcoe\/v8-coverage|collect-v8-coverage|istanbul-lib-.+|istanbul-reports)$/u;

/** The settings of the whole Jest run that can change what a spec does or what its record holds; the rest says how a run is shown or how wide it goes. */
const RUN_SETTINGS = ['collectCoverageFrom', 'coverageProvider', 'coveragePathIgnorePatterns', 'errorOnDeprecated', 'forceExit', 'globalSetup', 'globalTeardown', 'testTimeout', 'testSequencer', 'workerIdleMemoryLimit'] as const;

/** Every string a config holds. */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsOf(item, out);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) stringsOf(item, out);
  return out;
}

/** The files of the app (never of an installed package) that a config names: a transformer, a resolver, a global setup written in the repository. */
export function configFiles(config: unknown, appRoot: string): string[] {
  const root = path.resolve(appRoot);
  const found = new Set<string>();
  for (const value of stringsOf(config)) {
    if (!path.isAbsolute(value)) continue;
    const relative = path.relative(root, value);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('node_modules')) continue;
    try { if (fs.statSync(value).isFile()) found.add(path.resolve(value)); } catch { /* a pattern or a folder, not a file */ }
  }
  return [...found].sort();
}

/** The Jest config files of the folder a run starts from. */
export function jestConfigFiles(root: string): string[] {
  return fs.readdirSync(root).filter((name) => /^jest\.config\.[cm]?(?:js|ts|json)$/u.test(name)).sort().map((name) => path.join(root, name));
}

/** A literal CommonJS export, optionally via the pinned preset, has no app code to execute.
 * Keep the original bytes for pragmas, dynamic settings and side effects. */
function declarativeConfig(file: string): string | null {
  if (!/\.c?js$/u.test(file)) return null;
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (/(?:\/\/|\/\*|\n\s*\*)[^\n]*[!#@]/u.test(text)) return null;
    const ts = typescriptFrom(path.dirname(file));
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const [statement] = source.statements;
    if (source.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement)) return null;
    const assignment = statement.expression;
    if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken || assignment.left.getText(source) !== 'module.exports') return null;
    const value = assignment.right;
    const data = ts.isCallExpression(value) && value.arguments.length === 1 && /^require\((?:"@starci\/jest-preset"|'@starci\/jest-preset')\)\.starciJestConfig$/u.test(value.expression.getText(source))
      ? value.arguments[0] : value;
    const literal = (node: import('typescript').Expression): boolean => {
      if (ts.isArrayLiteralExpression(node)) return node.elements.every(literal);
      if (ts.isObjectLiteralExpression(node)) return node.properties.every((item) => ts.isPropertyAssignment(item) && (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) && literal(item.initializer));
      return ts.isStringLiteral(node) || ts.isNumericLiteral(node) || [ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(node.kind);
    };
    if (!data || !ts.isObjectLiteralExpression(data) || !literal(data)) return null;
    return hashText(ts.createPrinter({ removeComments: true }).printFile(source));
  } catch { return null; }
}

/**
 * The resolved compiler options `ts-jest` transpiles a project with: those of the tsconfig a transform names (else the project's own `tsconfig.json`), whatever
 * file of its `extends` chain sets them. A transform's inline options are part of the project config already.
 */
function compilerSettings(config: ProjectConfigLike): unknown {
  const named = ((config['transform'] ?? []) as readonly unknown[]).flatMap((entry) => {
    const options = Array.isArray(entry) ? (entry[2] as { tsconfig?: unknown } | undefined) : undefined;
    return typeof options?.tsconfig === 'string' ? [options.tsconfig] : [];
  });
  return [...new Set([path.join(config.rootDir, 'tsconfig.json'), ...named])].sort().map((file) => {
    if (!fs.existsSync(file)) return null;
    const ts = typescriptFrom(config.rootDir);
    const read = ts.readConfigFile(file.split(path.sep).join('/'), ts.sys.readFile);
    if (read.error !== undefined) return { unreadable: hashFile(file) };
    const parsed = ts.parseJsonConfigFileContent(read.config, { ...ts.sys, readDirectory: () => [] }, path.dirname(file), undefined, file);
    const { configFilePath: _own, ...options } = parsed.options;
    // `include`, `files` and `exclude`, inherited ones too, choose the global declarations a spec is typed with.
    const { include, files, exclude } = (parsed.raw ?? {}) as { include?: unknown; files?: unknown; exclude?: unknown };
    return { options, include: include ?? null, files: files ?? null, exclude: exclude ?? null };
  });
}

/**
 * What runs the specs, by content: the test harness (what it ships, else what the lockfile says of it), the packages of the runner as the lockfile resolves them, and
 * the shape of the app's own manifests (`type`, `exports`, the names they depend on), which decides what an import leads to.
 */
export function harnessDigests(appRoot: string): Record<string, string> {
  const lock = lockEntries(appRoot);
  const digests = packageDigests(lock, appRoot);
  return Object.fromEntries([
    ...TEST_HARNESS.filter((name) => digests.has(name)).map((name) => [name, contentDigestOf(appRoot, name) ?? digests.get(name) ?? 'absent'] as const),
    ...[...digests].filter(([name]) => RUNNER.test(name)),
    ...Object.keys(lock).filter((key) => lockPackageName(key) === null).map((key) => [`shape:${key}`, manifestShape(path.join(appRoot, key, 'package.json'))] as const),
  ]);
}

/**
 * The digest of everything besides a spec's own files that decides what its run does: each project's resolved config and the compiler options it transpiles with,
 * the run-wide settings, the files of the app the config names, the test harness and its runner by content, and the Node and the platform it runs on.
 */
export function jestSettingsHash(configs: readonly ProjectConfigLike[], run: Readonly<Record<string, unknown>>, appRoot: string, judge: () => string | null = () => judgeDigest(appRoot, TEST_JUDGE)): string {
  // A judge nobody can read: a digest of this run alone, so no record holds it.
  const parts: Record<string, string> = { '#judge': judge() ?? `untraced ${randomUUID()}`, '#harness': canonicalJson(harnessDigests(appRoot)), '#host': `${process.version} ${process.platform} ${process.arch}` };
  for (const [index, config] of configs.entries()) {
    parts[`project:${String(index)}`] = projectConfigHash(config, appRoot);
    parts[`compiler:${String(index)}`] = projectConfigHash({ rootDir: config.rootDir, options: compilerSettings(config) }, appRoot);
  }
  const rootDir = configs[0]?.rootDir ?? appRoot;
  parts['#run'] = projectConfigHash({ rootDir, ...Object.fromEntries(RUN_SETTINGS.map((name) => [name, run[name] ?? null])) }, appRoot);
  // A config can act while loaded. A file named by an option is also an independent raw input.
  const key = (file: string): string => 'file:' + path.relative(appRoot, file).split(path.sep).join('/');
  for (const file of jestConfigFiles(rootDir)) parts[key(file)] = declarativeConfig(file) ?? hashFile(file) ?? 'absent';
  for (const file of configFiles([...configs, ...RUN_SETTINGS.map((name) => run[name])], appRoot)) parts[key(file)] = hashFile(file) ?? 'absent';
  return combineHashes(parts);
}

/**
 * The app's own Jest, resolved from `jestFrom` (a package.json or folder inside the app's install): its unit project's configuration, its haste map and resolver
 * (so `moduleNameMapper`, `jest.mock` targets and setup files count as Jest sees them), and its binary to run specs. `side` is the Jest root, app-relative.
 */
export async function createJestEnvironment({ appRoot, side, jestFrom, project = 'unit', execute, diagnosticsOnly }: { appRoot: string; side: string; jestFrom?: string; project?: string; execute?: HeavyNodeRun | undefined; diagnosticsOnly?: boolean }): Promise<JestEnvironment> {
  const root = path.resolve(appRoot, side);
  // Compare raw inputs within a run even when a settings key ignores comments across runs.
  const snapshot = (): string => combineHashes(Object.fromEntries(jestConfigFiles(root).map((file) => [file, hashFile(file) ?? 'absent'])));
  const initial = snapshot();
  let moved = false;
  const configUnchanged = (): boolean => {
    moved ||= initial !== snapshot();
    return !moved;
  };
  const fromApp = createRequire(jestFrom ?? path.join(root, 'package.json'));
  const jestPackage = fromApp.resolve('jest/package.json');
  const fromJest = createRequire(jestPackage);
  const fromCore = createRequire(fromJest.resolve('@jest/core'));
  const { readConfigs } = fromCore('jest-config') as { readConfigs(argv: Record<string, unknown>, paths: string[]): Promise<ReadConfigsResult> };
  const runtimeModule = fromCore('jest-runtime') as { default: RuntimeLike };
  const Runtime = runtimeModule.default;
  const { DependencyResolver } = fromCore('jest-resolve-dependencies') as { DependencyResolver: new (resolver: unknown, hasteFS: unknown, snapshotResolver: unknown) => DependencyResolverLike };
  const jestBin = path.join(path.dirname(jestPackage), 'bin', 'jest.js');
  // For a local file selection Jest has already built the project's search index in this process.
  const discovered: string[] = [];
  const Search = diagnosticsOnly ? (fromJest('@jest/core') as {
    SearchSource: new (context: JestContextLike) => { findMatchingTests(pattern: string): { tests: { path: string }[] } }
  }).SearchSource : undefined;

  // The preset's config reads the working directory (the back end it describes), so it is read from the Jest root. Several projects may carry the name
  // (the back end's unit project and the one of the app's root packages, rooted at the app root): each keeps its own haste map and resolver.
  const previous = process.cwd();
  const projects: { config: ProjectConfigLike; resolver: DependencyResolverLike; hasteFS: JestContextLike['hasteFS'] }[] = [];
  let straight: StraightModule;
  try {
    straight = fromApp('@starci/jest-preset/straight-imports') as StraightModule;
  } catch (error) {
    throw new Error(`@starci/jest-preset/straight-imports is not installed under ${root} (${(error as { code?: string }).code ?? (error as Error).message}); install the canon @starci/jest-preset`, { cause: error });
  }
  const ts = typescriptFrom(root);
  let run: Readonly<Record<string, unknown>> = {};
  try {
    process.chdir(root);
    const { configs, globalConfig } = await readConfigs({ $0: 'jest', _: [], selectProjects: [project] }, [root]);
    for (const config of configs.filter((entry) => entry.displayName?.name === project)) {
      const context = await Runtime.createContext(config, { maxWorkers: 1, watchman: false, console: { log: () => undefined, warn: () => undefined, error: () => undefined } });
      if (Search) for (const test of new Search(context).findMatchingTests('').tests) discovered.push(test.path);
      projects.push({ config, resolver: new DependencyResolver(context.resolver, context.hasteFS, undefined), hasteFS: context.hasteFS });
    }
    run = globalConfig;
    if (projects.length === 0) throw new Error(`the Jest config under ${side} has no project named ${project}`);
  } finally {
    process.chdir(previous);
  }
  const tracked = (file: string): boolean => !file.split(/[\\/]/u).includes('node_modules');
  /** The project whose haste map holds `file`: a module is resolved the way the project that runs its spec resolves it. */
  const projectOf = (file: string): (typeof projects)[number] => projects.find((entry) => entry.hasteFS.exists(file)) ?? (projects[0] as (typeof projects)[number]);
  const readStraight = (): Map<ProjectConfigLike, (file: string) => Straightened> => new Map(projects.map(({ config }) => [config, once(straight.straightImportsOf(ts, config))]));
  const straightOf = readStraight();
  let imports = straightOf;
  /** A spec that puts a mock on a module loads what the source of each file says (the preset's runtime): a mock of a barrel must stand for whoever imports it. */
  const mocks = (spec: string): boolean => {
    try { return /\bjest\s*\.\s*(?:mock|doMock|setMock|unstable_mockModule|enableAutomock|autoMockOn)\b/u.test(fs.readFileSync(spec, 'utf8')); } catch { return false; }
  };
  // The specs reach the same modules again and again: what a module imports is resolved once a run, against its project's haste map, which is as old as the run.
  const written = new Map(projects.map((entry) => [entry, once((file: string) => [...entry.resolver.resolve(file)].filter(tracked))]));
  const followed = new Map(projects.map((entry) => [entry, once((file: string): readonly string[] => {
    const named = written.get(entry)?.(file) ?? [];
    const straightened = straightOf.get(entry.config)?.(file);
    if (straightened === undefined || straightened.passed.length === 0) return named;
    return [...new Set([...named.filter((target) => !straightened.passed.includes(target)), ...straightened.targets])];
  })]));
  const closureFrom = (roots: readonly string[], owner: (typeof projects)[number], asWritten = false): string[] => {
    const dependencies = (asWritten ? written : followed).get(owner) ?? (() => []);
    const seen = new Set<string>();
    const queue = roots.filter(tracked);
    while (queue.length > 0) {
      const file = queue.pop();
      if (file === undefined || seen.has(file)) continue;
      seen.add(file);
      for (const next of dependencies(file)) if (!seen.has(next)) queue.push(next);
    }
    return [...seen];
  };
  const relative = (file: string): string => posix(path.relative(appRoot, file));
  // Every file of the app the config names (setup files, a global setup, a transformer of its own) is part of every spec's closure, with what it imports.
  // Remove only synthetic roots covered by the settings key. Ordinary imports of the config still read its bytes.
  const scripts = jestConfigFiles(root).filter((file) => projects[0]?.config.rootDir !== root || declarativeConfig(file) === null);
  const setupClosures = new Map(projects.map((entry) => [entry, closureFrom([...(entry.config.setupFiles ?? []), ...(entry.config.setupFilesAfterEnv ?? []), ...scripts, ...configFiles([entry.config, ...RUN_SETTINGS.map((name) => run[name])], appRoot)], entry).map(relative)]));

  if (!Search) {
    const listed = completedNode(await runHeavyNode(execute, { kind: 'test', label: `app check test jest ${project} discovery`, workers: 1, args: [jestBin, '--selectProjects', project, '--listTests'], cwd: root, maxBuffer: 64 * 1024 * 1024 }), 'jest discovery');
    if (listed.status !== 0) throw new Error(`jest --listTests failed under ${side}: ${(listed.stderr || listed.stdout).split('\n')[0]}`);
    discovered.push(...listed.stdout.split(/\r?\n/u).map((line) => line.trim()).filter((line) => path.isAbsolute(line)));
  }
  const specs = discovered.map((line) => relative(path.resolve(line))).sort();
  const closures = new Map<string, readonly string[]>();
  const closureOf = (spec: string): readonly string[] => {
    const cached = closures.get(spec);
    if (cached !== undefined) return cached;
    const file = path.resolve(appRoot, spec);
    const owner = projectOf(file);
    const own = closureFrom([file], owner, mocks(file)).map(relative).filter((entry) => entry !== spec);
    const closure = [...new Set([...own, ...(setupClosures.get(owner) ?? [])])].sort();
    closures.set(spec, closure);
    return closure;
  };

  return {
    specs,
    configHash: diagnosticsOnly ? '' : jestSettingsHash(projects.map((entry) => entry.config), run, appRoot),
    configUnchanged: diagnosticsOnly ? () => false : configUnchanged,
    closureOf,
    importsOf(spec) {
      const own = imports.get(projectOf(path.resolve(appRoot, spec)).config);
      return combineHashes(Object.fromEntries([spec, ...closureOf(spec)].flatMap((file) => {
        const read = own?.(path.resolve(appRoot, file));
        return read === undefined || read.passed.length === 0 ? [] : [[file, read.imports] as const];
      })));
    },
    reread() {
      imports = readStraight();
    },
    async run(toRun, coverageDir) {
      const base = [jestBin, '--selectProjects', project, '--coverage', '--ci'];
      const everything = toRun.length === specs.length;
      const sideRelative = toRun.map((spec) => posix(path.relative(root, path.resolve(appRoot, spec))));
      // One process for all of them; a command line that would not fit (Windows) goes in several.
      const chunks: string[][] = everything ? [[]] : [];
      for (const spec of everything ? [] : sideRelative) {
        const last = chunks[chunks.length - 1];
        if (last !== undefined && last.join(' ').length + spec.length < 24000) last.push(spec);
        else chunks.push([spec]);
      }
      let status = 0;
      let output = '';
      const children = childrenInTurn();
      for (const chunk of chunks) {
        const args = chunk.length > 0 ? [...base, '--runTestsByPath', ...chunk] : base;
        const ran = await children.of(() => runHeavyNode(execute, { kind: 'test', cacheMode: everything ? 'no-cache' : 'cache', label: `app check test jest ${project} coverage`, args, cwd: root, env: { ...process.env, STARCI_SPEC_COVERAGE_DIR: coverageDir }, maxBuffer: 256 * 1024 * 1024 }));
        if (ran === undefined) continue;
        const result = completedNode(ran, 'jest coverage');
        status = status || (result.status ?? 1);
        output += `${result.stdout}${result.stderr}`;
      }
      children.end();
      return { status, output };
    },
    readCoverage(coverageDir, skip) {
      // Each file's sources are read again when asked for and never kept here (memory plan, streaming): the files of a full run are the size of the
      // whole coverage, and only the spec, its verdict and what it loaded are needed to sort them.
      const out: SpecCoverageOutput[] = [];
      for (const name of fs.readdirSync(coverageDir).filter((entry) => entry.endsWith('.json') && skip?.has(entry) !== true)) {
        const file = path.join(coverageDir, name);
        const read = (): SpecCoverageOutput => JSON.parse(fs.readFileSync(file, 'utf8')) as SpecCoverageOutput;
        let head: SpecCoverageOutput;
        try {
          head = read();
        } catch (error) {
          // A drain meets the file the reporter is still writing; the end-of-run read never skips one.
          if (skip === undefined) throw error;
          continue;
        }
        if ((head as { loaded?: unknown }).loaded === undefined) throw new Error('the installed @starci/jest-preset records no loaded files for a spec; install the preset the canon pins name (npm ci)');
        const { spec, passed, loaded } = head;
        out.push({ file: name, spec, passed, loaded, get sources() { return read().sources; } });
      }
      return out;
    },
  };
}

/** The istanbul file coverage the preset's `mergeSourceCoverage` returns per source (`CoverageMap.fileCoverageFor(file).toJSON()`). */
interface IstanbulRange { readonly start: { readonly line: number; readonly column: number }; readonly end: { readonly line: number; readonly column: number } }
interface IstanbulFile {
  readonly statementMap: Readonly<Record<string, IstanbulRange>>;
  readonly fnMap: Readonly<Record<string, { readonly name: string; readonly decl: IstanbulRange; readonly loc: IstanbulRange }>>;
  readonly branchMap: Readonly<Record<string, { readonly type: string; readonly loc: IstanbulRange; readonly locations: readonly IstanbulRange[] }>>;
  readonly s: Readonly<Record<string, number>>;
  readonly f: Readonly<Record<string, number>>;
  readonly b: Readonly<Record<string, readonly number[]>>;
}
interface IstanbulMap { files(): string[]; fileCoverageFor(file: string): { toJSON(): IstanbulFile } }
interface SpecCoverageModule {
  mergeSpecCoverage(args: { records: Iterable<unknown>; outDir: string; projectRoot: string; recordRoot: string }): { files: number };
  mergeSourceCoverage?: (records: Iterable<Readonly<Record<string, SourceItems>>>) => IstanbulMap;
}

const rangeOf = (loc: IstanbulRange): [number, number, number, number] => [loc.start.line, loc.start.column, loc.end.line, loc.end.column];

/**
 * The union of the per-spec records as ONE record, folded one record at a time through the preset's own `mergeSourceCoverage` (istanbul's merge,
 * so the total is the one the preset computes), with each item's merged count in place of a flag (memory plan, streaming): the merge then holds
 * the union, never every record at once. The preset's `fileCoverageOf` reads the record back with the same item order and counts, so the lcov and
 * coverage-final.json are the bytes the merge of every record writes.
 */
export function unionOfRecords(records: Iterable<Readonly<Record<string, SourceItems>>>, mergeSourceCoverage: NonNullable<SpecCoverageModule['mergeSourceCoverage']>): Readonly<Record<string, SourceItems>> {
  const map = mergeSourceCoverage(records);
  const union: Record<string, SourceItems> = {};
  for (const source of map.files()) {
    const data = map.fileCoverageFor(source).toJSON();
    union[source] = {
      s: Object.entries(data.statementMap).map(([id, loc]) => [...rangeOf(loc), data.s[id] ?? 0]),
      f: Object.entries(data.fnMap).map(([id, meta]) => [meta.name, rangeOf(meta.decl), rangeOf(meta.loc), data.f[id] ?? 0]),
      b: Object.entries(data.branchMap).map(([id, meta]) => [meta.type, rangeOf(meta.loc), meta.locations.map((loc, index) => [rangeOf(loc), data.b[id]?.[index] ?? 0])]),
    };
  }
  return union;
}

/** The installed preset's union merge (resolved like the shard merge of `app coverage`): the records in, the lcov and coverage-final.json out. */
export function installedSpecMerge(appRoot: string, from?: string): MergeSpecRecords {
  return (records, { outDir, reportRoot, recordRoot }) => {
    let load: SpecCoverageModule;
    try {
      load = createRequire(from ?? path.join(appRoot, 'package.json'))('@starci/jest-preset/spec-coverage') as typeof load;
    } catch (error) {
      throw new Error(`@starci/jest-preset/spec-coverage is not installed under ${appRoot} (${(error as { code?: string }).code ?? (error as Error).message}); install the canon @starci/jest-preset`, { cause: error });
    }
    // A preset without `mergeSourceCoverage` takes the records as they come (it holds them all).
    const merged = load.mergeSourceCoverage === undefined ? records : [unionOfRecords(records, load.mergeSourceCoverage)];
    load.mergeSpecCoverage({ records: merged, outDir, projectRoot: reportRoot, recordRoot });
  };
}

/**
 * The sharded full run of CI (`--gate test --shard i/n`): the shard's Jest run in the shape the shard merge reads, `coverage-final.json` of the files it loads,
 * and nothing recorded. The merge job joins the shards (`starci app coverage merge`) and judges the merged report with `--coverage-from`.
 */
export function shardArgs(index: number, total: number): { args: string[]; env: Record<string, string> } {
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < index) throw new Error(`--shard needs <i>/<n> with 1 <= i <= n, got ${index}/${total}`);
  return { args: [`--shard=${index}/${total}`, '--coverage', '--ci', '--selectProjects', 'unit'], env: { STARCI_COVERAGE_SHARD: '1' } };
}
