// The `--test` family of the app check cache: a spec re-runs when its closure or a package it loaded changes and only then, the merged total equals a full run's, a
// failed spec is never stored, the per-file threshold is judged on the merged total, each spec's coverage file becomes its record and is removed, and the closure key
// comes from Jest's own resolver (the e2e tests at the end run a real Jest with the preset's runtime).
import test from 'node:test';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createFakeSession } from './fake-session.mjs';
import { createDiskSession } from './session.mjs';
import { silentProgress } from './progress.mjs';
import { readCacheDir } from './trust.mjs';
import { hashText } from './hash.mjs';
import { serializeRecords, parseRecords } from './jsonl.mjs';
import { ALWAYS_FULL_PROJECTS, TEST_FOLDER, SPEC_STEP, createJestEnvironment, installedSpecMerge, runTestFamily, runnerDeath, shardArgs, snapshotOf, sourcesOf, specKey } from './test-family.mjs';
import type { JestEnvironment, JudgeCoverage, MergeSpecRecords, SourceItems, SpecCoverageOutput, TestFamilyResult } from './test-family.mjs';
import type { CacheRecord, JsonValue } from './types.mjs';

/** A source of `lines` statements; `covered` of them covered by the spec that reports it. */
const source = (lines: number, covered: readonly number[]): SourceItems => ({
  s: Array.from({ length: lines }, (_, index) => [index + 1, 0, index + 1, 10, covered.includes(index + 1) ? 1 : 0]),
  f: [],
  b: [],
});

interface World {
  files: Record<string, string>;
  /** spec -> the closure Jest's resolver would answer. */
  closures: Record<string, string[]>;
  /** spec -> what the spec covers (source relative to the Jest root -> covered lines of `lines`); a spec in `failing` fails. */
  covers: Record<string, Record<string, { lines: number; covered: number[] }>>;
  failing: Set<string>;
  /** True for a preset that does not say what a spec read through `fs`. */
  unnoted?: boolean;
  /** spec -> what its run loaded, relative to the Jest root (an installed package's folder, a file); none when absent. */
  loads?: Record<string, string[]>;
  /** The app's lockfile installs: install path -> version. */
  lock?: Record<string, string>;
  /** The runner dies (a V8 heap limit) after this many specs reported. */
  diesAfter?: number;
  ran: string[][];
  /** Runs while the specs run (an edit made during the run). */
  duringRun?: (session: ReturnType<typeof createFakeSession>) => void;
}

const world = (): World => ({
  files: {
    'be/src/a.service.ts': 'export const a = 1;\n',
    'be/src/b.service.ts': 'export const b = 1;\n',
    'be/src/a.service.spec.ts': 'test("a", () => {});\n',
    'be/src/b.service.spec.ts': 'test("b", () => {});\n',
    'be/jest.config.js': 'module.exports = {};\n',
  },
  closures: { 'be/src/a.service.spec.ts': ['be/src/a.service.ts'], 'be/src/b.service.spec.ts': ['be/src/b.service.ts', 'be/src/a.service.ts'] },
  covers: {
    'be/src/a.service.spec.ts': { 'src/a.service.ts': { lines: 4, covered: [1, 2] } },
    'be/src/b.service.spec.ts': { 'src/a.service.ts': { lines: 4, covered: [3, 4] }, 'src/b.service.ts': { lines: 2, covered: [1, 2] } },
  },
  failing: new Set(),
  ran: [],
});

/** A Jest double over a world: the closures it is told, a run that reports each spec's coverage, and the config digest. */
function fakeJest(w: World, configHash = 'config-1', onRun: () => void = () => undefined): JestEnvironment & { outputs: Map<string, SpecCoverageOutput> } {
  const outputs = new Map<string, SpecCoverageOutput>();
  return {
    specs: Object.keys(w.closures).sort(),
    closureOf: (spec) => w.closures[spec] ?? [],
    configHash,
    outputs,
    run(specs, dir) {
      w.ran.push([...specs]);
      onRun();
      fs.mkdirSync(dir, { recursive: true });
      const reporting = w.diesAfter === undefined ? specs : specs.slice(0, w.diesAfter);
      for (const spec of reporting) {
        const rel = spec.replace(/^be\//u, '');
        const passed = !w.failing.has(spec);
        const sources = passed ? Object.fromEntries(Object.entries(w.covers[spec] ?? {}).map(([name, { lines, covered }]) => [name, source(lines, covered)])) : {};
        fs.writeFileSync(path.join(dir, `${hashText(rel).slice(0, 12)}.json`), JSON.stringify({ spec: rel, passed, sources, loaded: w.unnoted === true ? (w.loads?.[spec] ?? []) : ['!noted', ...(w.loads?.[spec] ?? [])] }));
      }
      const lines = reporting.map((spec) => (w.failing.has(spec) ? `FAIL ${spec}` : `PASS ${spec}`)).join('\n');
      if (w.diesAfter !== undefined) return { status: 134, output: `${lines}\n<--- Last few GCs --->\n[1234:0x1] 912345 ms: Mark-Compact 4090.1 (4129.5) -> 4087.9 (4131.0) MB\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n` };
      return { status: reporting.some((spec) => w.failing.has(spec)) ? 1 : 0, output: lines };
    },
    readCoverage(dir) {
      return fs.readdirSync(dir).map((name) => ({ ...(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as SpecCoverageOutput), file: name }));
    },
  };
}

/** A merge that unions the flags per statement and writes an lcov (LF/LH per source) the judge below reads; it keeps what it was given. */
function fakeMerge(): MergeSpecRecords & { merged: Array<Record<string, SourceItems>> } {
  const merge = ((given, { outDir }) => {
    const records = [...given];
    merge.merged = records.map((record) => ({ ...record }));
    const covered = new Map<string, Map<string, number>>();
    for (const record of records) {
      for (const [name, items] of Object.entries(record)) {
        const lines = covered.get(name) ?? new Map<string, number>();
        for (const item of items.s as number[][]) {
          const key = `${item[0]}`;
          lines.set(key, Math.max(lines.get(key) ?? 0, item[4] ?? 0));
        }
        covered.set(name, lines);
      }
    }
    fs.mkdirSync(outDir, { recursive: true });
    const text = [...covered].map(([name, lines]) => `SF:${name}\nLF:${lines.size}\nLH:${[...lines.values()].filter((flag) => flag === 1).length}\nend_of_record\n`).join('');
    fs.writeFileSync(path.join(outDir, 'lcov.info'), text);
  }) as MergeSpecRecords & { merged: Array<Record<string, SourceItems>> };
  merge.merged = [];
  return merge;
}

/** The per-file threshold of `coverage-below` over the fake lcov: every source at 100 lines. */
const judge: JudgeCoverage & { seen: string[] } = Object.assign((lcov: string) => {
  judge.seen.push(lcov);
  const findings = fs.readFileSync(lcov, 'utf8').split('end_of_record\n').filter(Boolean).flatMap((block) => {
    const name = /SF:(.*)/u.exec(block)?.[1] ?? '';
    const lf = Number(/LF:(\d+)/u.exec(block)?.[1]);
    const lh = Number(/LH:(\d+)/u.exec(block)?.[1]);
    return lh < lf ? [{ code: 'BE_COVERAGE_BELOW', path: name, message: `lines ${lh}/${lf}` }] : [];
  });
  return { ok: findings.length === 0, findings };
}, { seen: [] as string[] });

interface Run { session: ReturnType<typeof createFakeSession>; result: TestFamilyResult; merge: ReturnType<typeof fakeMerge>; scratch: string }

async function runOnce(w: World, stored: readonly CacheRecord[], options: { mode?: 'full' | 'diff'; configHash?: string; root?: string } = {}): Promise<Run> {
  const root = options.root ?? fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-test-'));
  writeFiles(root, w.files);
  writeLock(root, w.lock ?? {});
  const session = createFakeSession({ files: w.files, records: { [TEST_FOLDER]: stored }, mode: options.mode ?? 'diff' });
  const merge = fakeMerge();
  const jest = fakeJest(w, options.configHash, () => w.duringRun?.({ ...session, setFile: (file, text) => {
    session.setFile(file, text);
    if (text === undefined) fs.rmSync(path.join(root, file), { force: true });
    else writeFiles(root, { [file]: text });
  } }));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-scratch-'));
  const result = await runTestFamily({ session: { ...session, root }, jest, side: 'be', merge, judge, scratch });
  return { session, result, merge, scratch };
}

/** The app's `package-lock.json` with `versions` (install path -> version). */
function writeLock(root: string, versions: Readonly<Record<string, string>>): void {
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'demo' }, ...Object.fromEntries(Object.entries(versions).map(([key, version]) => [key, { version, integrity: `sha512-${version}` }])) } }));
}

const stored = (run: Run): CacheRecord[] => [...(run.session.replaced.get(TEST_FOLDER) ?? [])];

function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

async function runDisk(w: World, root: string, options: { tracked?: readonly string[]; duringRun?: () => void } = {}) {
  const session = createDiskSession({ root, tracked: options.tracked ?? Object.keys(w.files), env: {}, progress: silentProgress, journalRoot: false, fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] } });
  const merge = fakeMerge();
  const result = await runTestFamily({ session, jest: fakeJest(w, 'config-1', options.duringRun), side: 'be', merge, judge });
  return { session, result, merge, flush: session.flush() };
}

test('a cold disk session persists composite spec records, a warm run writes identical bytes, and a changed dependency reruns its spec', async (t) => {
  const w = world();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-disk-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFiles(root, w.files);
  const first = await runDisk(w, root);
  assert.equal(first.result.ok, true);
  assert.deepEqual(first.result.ran, Object.keys(w.closures));
  assert.ok(first.flush.written.some((file) => file.startsWith('.starcistacks/cache/test-coverage/')));
  assert.deepEqual(first.flush.warnings, []);
  const bytes = readCacheDir(root);
  w.ran = [];
  const warm = await runDisk(w, root);
  assert.deepEqual(w.ran, []);
  assert.deepEqual(warm.result.reused, Object.keys(w.closures));
  assert.equal(warm.result.ok, true);
  assert.deepEqual(warm.flush, { written: [], removed: [], warnings: [] });
  assert.deepEqual(readCacheDir(root), bytes);
  assert.deepEqual(warm.session.records(TEST_FOLDER), first.session.records(TEST_FOLDER));

  fs.appendFileSync(path.join(root, 'be/src/b.service.ts'), '// changed dependency\n');
  const changed = await runDisk(w, root);
  assert.deepEqual(changed.result.ran, ['be/src/b.service.spec.ts']);
  assert.deepEqual(changed.result.reused, ['be/src/a.service.spec.ts']);
  assert.equal(changed.result.ok, true);
  assert.notEqual(changed.session.records(TEST_FOLDER).find((record) => record.path === 'be/src/b.service.spec.ts')?.hash, first.session.records(TEST_FOLDER).find((record) => record.path === 'be/src/b.service.spec.ts')?.hash);
});

test('fresh disk records refuse tracked source, spec, snapshot and untracked resolved dependency drift', async (t) => {
  const spec = 'be/src/a.service.spec.ts';
  const cases = [
    { name: 'tracked source edit', file: 'be/src/a.service.ts', action: 'edit' },
    { name: 'spec edit', file: spec, action: 'edit' },
    { name: 'snapshot edit', file: snapshotOf(spec), action: 'edit' },
    { name: 'snapshot deletion', file: snapshotOf(spec), action: 'delete' },
    { name: 'untracked dependency edit', file: 'be/generated/value.ts', action: 'edit' },
  ] as const;
  for (const entry of cases) {
    await t.test(entry.name, async (child) => {
      const w = world();
      w.files[snapshotOf(spec)] = 'exports[`a`] = 1;\n';
      w.files['be/generated/value.ts'] = 'export const value = 1;\n';
      w.closures[spec] = ['be/src/a.service.ts', 'be/generated/value.ts'];
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-drift-'));
      child.after(() => fs.rmSync(root, { recursive: true, force: true }));
      writeFiles(root, w.files);
      const before = judge.seen.length;
      const run = await runDisk(w, root, {
        tracked: Object.keys(w.files).filter((file) => file !== 'be/generated/value.ts'),
        duringRun: () => {
          if (entry.action === 'delete') fs.rmSync(path.join(root, entry.file));
          else fs.appendFileSync(path.join(root, entry.file), '// changed during the run\n');
        },
      });
      const affected = entry.file === 'be/src/a.service.ts' ? Object.keys(w.closures) : [spec];
      assert.equal(run.result.ok, false);
      assert.deepEqual([...run.result.failed].sort(), affected);
      assert.equal(run.result.threshold, undefined);
      assert.equal(judge.seen.length, before);
      assert.ok(run.session.records(TEST_FOLDER).every((record) => !affected.includes(record.path)));
      const persisted = [...readCacheDir(root)].filter(([file]) => file.startsWith('test-coverage/')).flatMap(([, text]) => parseRecords(text).records);
      assert.ok(persisted.every((record) => !affected.includes(record.path)));
      assert.deepEqual(run.flush.warnings, []);
    });
  }
});

test('a reused disk record whose closure changes while another spec runs is refused and the partial total cannot pass', async (t) => {
  const w = world();
  w.closures['be/src/b.service.spec.ts'] = ['be/src/b.service.ts'];
  w.covers['be/src/a.service.spec.ts'] = { 'src/a.service.ts': { lines: 4, covered: [1, 2, 3, 4] } };
  w.covers['be/src/b.service.spec.ts'] = { 'src/b.service.ts': { lines: 2, covered: [1, 2] } };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-reused-drift-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFiles(root, w.files);
  assert.equal((await runDisk(w, root)).result.ok, true);
  fs.appendFileSync(path.join(root, 'be/src/b.service.ts'), '// b needs a rerun\n');
  const before = judge.seen.length;
  const run = await runDisk(w, root, { duringRun: () => fs.appendFileSync(path.join(root, 'be/src/a.service.ts'), '// a changed while b ran\n') });
  assert.deepEqual(run.result.ran, ['be/src/b.service.spec.ts']);
  assert.deepEqual(run.result.reused, []);
  assert.deepEqual(run.result.failed, ['be/src/a.service.spec.ts']);
  assert.equal(run.result.ok, false);
  assert.equal(run.result.threshold, undefined);
  assert.equal(judge.seen.length, before);
  assert.equal(run.result.report.reused, 0);
  assert.equal(run.result.report.newFindings, 1);
  assert.deepEqual(run.session.records(TEST_FOLDER).map((record) => record.path), ['be/src/b.service.spec.ts']);
  const persisted = [...readCacheDir(root)].filter(([file]) => file.startsWith('test-coverage/')).flatMap(([, text]) => parseRecords(text).records);
  assert.deepEqual(persisted.map((record) => record.path), ['be/src/b.service.spec.ts']);
});

test('the first run runs every spec and stores one record per spec under its closure key; the total is judged once', async () => {
  const w = world();
  const run = await runOnce(w, []);
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
  assert.deepEqual(stored(run).map((record) => [record.path, record.step]), [['be/src/a.service.spec.ts', SPEC_STEP], ['be/src/b.service.spec.ts', SPEC_STEP]]);
  assert.deepEqual(Object.keys(sourcesOf(stored(run)[1] as CacheRecord)), ['be/src/a.service.ts', 'be/src/b.service.ts']);
  assert.equal(run.result.ok, true, JSON.stringify(run.result.threshold));
  assert.deepEqual(run.result.threshold?.findings, []);
  assert.equal(run.session.reports[0]?.checked, 2);
  assert.equal(run.session.reports[0]?.reused, 0);
});

test('a warm run with nothing changed runs no spec and reuses every record; the bytes it writes are the first run\'s', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  const warm = await runOnce(w, stored(first));
  assert.deepEqual(w.ran, []);
  assert.equal(warm.session.reports[0]?.reused, 2);
  assert.equal(warm.session.reports[0]?.checked, 0);
  assert.equal(serializeRecords(stored(warm)), serializeRecords(stored(first)));
  assert.deepEqual(parseRecords(serializeRecords(stored(first))).records, stored(first));
  assert.equal(warm.result.ok, true);
});

test('a spec re-runs when a file of its closure changes, and only the specs whose closure holds it', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  w.files['be/src/b.service.ts'] = 'export const b = 2;\n';
  const second = await runOnce(w, stored(first));
  assert.deepEqual(w.ran, [['be/src/b.service.spec.ts']]);
  assert.deepEqual(second.result.reused, ['be/src/a.service.spec.ts']);
  w.ran = [];
  w.files['be/src/a.service.ts'] = 'export const a = 2;\n';
  await runOnce(w, stored(second));
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']], 'a.service is in both closures');
});

test('the snapshot file, the project configuration and a deleted dependency all change the key', async () => {
  const w = world();
  const hashOf = (file: string): string | undefined => (w.files[file] === undefined ? undefined : hashText(w.files[file]));
  const keyOf = (configHash = 'config-1'): string => specKey({ spec: 'be/src/a.service.spec.ts', closure: w.closures['be/src/a.service.spec.ts'] ?? [], configHash, hashOf });
  const base = keyOf();
  assert.equal(keyOf(), base);
  assert.notEqual(keyOf('config-2'), base);
  w.files[snapshotOf('be/src/a.service.spec.ts')] = 'exports[`a`] = 1;\n';
  const withSnapshot = keyOf();
  assert.notEqual(withSnapshot, base);
  delete w.files['be/src/a.service.ts'];
  assert.notEqual(keyOf(), withSnapshot);
  assert.equal(snapshotOf('be/src/a.service.spec.ts'), 'be/src/__snapshots__/a.service.spec.ts.snap');
});

test('a CRLF checkout and an LF checkout give one key', async () => {
  const w = world();
  const lf = specKey({ spec: 'be/src/a.service.spec.ts', closure: ['be/src/a.service.ts'], configHash: 'c', hashOf: (file) => (w.files[file] === undefined ? undefined : hashText(w.files[file])) });
  const crlf = specKey({ spec: 'be/src/a.service.spec.ts', closure: ['be/src/a.service.ts'], configHash: 'c', hashOf: (file) => (w.files[file] === undefined ? undefined : hashText(w.files[file].replace(/\n/gu, '\r\n'))) });
  assert.equal(crlf, lf);
});

test('a configuration change re-runs every spec', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  await runOnce(w, stored(first), { configHash: 'config-2' });
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
});

test('the merged total equals the full run\'s, whichever specs were run now and whichever were kept', async () => {
  const w = world();
  const full = await runOnce(w, []);
  const fullMerged = full.merge.merged;
  w.ran = [];
  w.files['be/src/b.service.ts'] = 'export const b = 3;\n';
  const warm = await runOnce(w, stored(full));
  assert.deepEqual(w.ran, [['be/src/b.service.spec.ts']]);
  const normalise = (merged: Array<Record<string, SourceItems>>): unknown => JSON.stringify(merged.map((record) => Object.keys(record).sort()).sort());
  assert.equal(normalise(warm.merge.merged), normalise(fullMerged));
  assert.equal(fs.readFileSync(warm.result.lcov as string, 'utf8'), fs.readFileSync(full.result.lcov as string, 'utf8'));
});

test('the coverage is merged once: again only when a record, a setting, the lockfile or a merged file is another', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-merge-once-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const w = world();
  writeFiles(root, w.files);
  writeLock(root, {});
  const both = (): ReturnType<typeof fakeMerge> => {
    const plain = fakeMerge();
    const merge = Object.assign(((given, at) => { plain(given, at); merge.merged = plain.merged; fs.writeFileSync(path.join(at.outDir, 'coverage-final.json'), JSON.stringify(plain.merged)); }) as MergeSpecRecords, { merged: [] as Array<Record<string, SourceItems>> });
    return merge;
  };
  /** One check of the app, and what its merge was given: nothing when it did not merge. */
  const check = async (configHash = 'config-1'): Promise<{ merged: string[][]; total: string; ran: number; ok: boolean }> => {
    w.ran = [];
    const session = createDiskSession({ root, tracked: Object.keys(w.files), env: {}, progress: silentProgress, journalRoot: false, fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] } });
    const merge = both();
    const result = await runTestFamily({ session, jest: fakeJest(w, configHash), side: 'be', merge, judge });
    session.flush();
    return { merged: merge.merged.map((record) => Object.keys(record)), total: fs.readFileSync(result.lcov as string, 'utf8'), ran: w.ran.flat().length, ok: result.ok };
  };
  const inOrder = [['be/src/a.service.ts'], ['be/src/a.service.ts', 'be/src/b.service.ts']], NONE: string[][] = [];
  const first = await check();
  assert.deepEqual([first.merged, first.ran, first.ok], [inOrder, 2, true]);
  const second = await check();
  assert.deepEqual([second.merged, second.ran, second.ok, second.total], [NONE, 0, true, first.total], 'the records now carry the stamp of the session that wrote them, and say the same');

  const out = path.join(root, 'be', 'coverage');
  for (const name of ['lcov.info', 'coverage-final.json']) {
    fs.appendFileSync(path.join(out, name), 'edited');
    assert.deepEqual((await check()).merged, inOrder, `${name} was edited`);
    fs.rmSync(path.join(out, name));
    assert.deepEqual((await check()).merged, inOrder, `${name} is gone`);
    assert.deepEqual((await check()).merged, NONE);
  }
  writeLock(root, { 'node_modules/istanbul-lib-coverage': '9.0.0' });
  const raised = await check();
  assert.deepEqual([raised.merged, raised.ran], [inOrder, 0], 'the lockfile names the libraries of the merge');

  (w.covers['be/src/a.service.spec.ts'] as Record<string, unknown>)['src/a.service.ts'] = { lines: 4, covered: [1] };
  w.files['be/src/a.service.spec.ts'] = 'test("a", () => { /* less */ });\n';
  writeFiles(root, w.files);
  const less = await check();
  assert.deepEqual([less.merged, less.ran, less.ok], [inOrder, 1, false], 'the spec that ran now stands in its place among the kept ones');
  assert.notEqual(less.total, first.total);
  const again = await check();
  assert.deepEqual([again.merged, again.ok, again.total], [NONE, false, less.total], 'the threshold is judged each time');
  assert.deepEqual((await check('config-2')).merged, inOrder);
});

test('the threshold is judged on the merged total: a file no single spec covers in full passes when the specs together do', async () => {
  const w = world();
  const run = await runOnce(w, []);
  const lcov = fs.readFileSync(run.result.lcov as string, 'utf8');
  assert.match(lcov, /SF:be\/src\/a\.service\.ts\nLF:4\nLH:4/u, 'a.service is covered 2+2 lines by two specs, 4 of 4 together');
  assert.equal(run.result.threshold?.ok, true);
  // The same file with a line neither spec reaches is below the threshold, and the finding names it.
  const w2 = world();
  w2.covers['be/src/b.service.spec.ts'] = { 'src/a.service.ts': { lines: 4, covered: [3] }, 'src/b.service.ts': { lines: 2, covered: [1, 2] } };
  const below = await runOnce(w2, []);
  assert.equal(below.result.ok, false);
  assert.deepEqual(below.result.threshold?.findings.map((finding) => [finding.code, finding.path]), [['BE_COVERAGE_BELOW', 'be/src/a.service.ts']]);
  assert.equal(below.session.reports[0]?.newFindings, 1);
});

test('a failed spec is never stored; the others are, and the threshold waits for a total with every spec', async () => {
  const w = world();
  w.failing.add('be/src/b.service.spec.ts');
  judge.seen.length = 0;
  const run = await runOnce(w, []);
  assert.deepEqual(run.result.failed, ['be/src/b.service.spec.ts']);
  assert.deepEqual(stored(run).map((record) => record.path), ['be/src/a.service.spec.ts']);
  assert.equal(run.result.ok, false);
  assert.equal(run.result.threshold, undefined);
  assert.deepEqual(judge.seen, []);
  assert.match(run.result.output, /FAIL be\/src\/b\.service\.spec\.ts/u);
  // Fixed, it runs again on the next run (it has no record) and the other keeps its own.
  w.failing.clear();
  w.ran = [];
  const next = await runOnce(w, stored(run));
  assert.deepEqual(w.ran, [['be/src/b.service.spec.ts']]);
  assert.equal(next.result.ok, true);
});

test('a spec that fails after it once passed loses its record', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.files['be/src/a.service.ts'] = 'export const a = "broken";\n';
  w.failing.add('be/src/a.service.spec.ts');
  const second = await runOnce(w, stored(first));
  // a.service.ts is in both closures: both specs ran, b passed and is stored under its new key, a failed and has no record at all.
  assert.deepEqual(stored(second).map((record) => record.path), ['be/src/b.service.spec.ts']);
  assert.deepEqual(second.result.failed, ['be/src/a.service.spec.ts']);
});

test('a spec that did not report, and a file edited while the specs ran, are not stored', async () => {
  const w = world();
  w.duringRun = (session) => { session.setFile('be/src/a.service.ts', 'export const a = "edited during the run";\n'); };
  const run = await runOnce(w, []);
  // `a.service.ts` is in both closures, so neither spec's key survived the edit.
  assert.deepEqual(stored(run), []);
  assert.deepEqual([...run.result.failed].sort(), ['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']);
});

test('--fresh runs every spec and ignores the records; a deleted spec drops its record', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  const full = await runOnce(w, stored(first), { mode: 'full' });
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
  assert.equal(full.session.reports[0]?.mode, 'full');
  w.closures = { 'be/src/a.service.spec.ts': ['be/src/a.service.ts'] };
  w.ran = [];
  const shrunk = await runOnce(w, stored(full));
  assert.deepEqual(stored(shrunk).map((record) => record.path), ['be/src/a.service.spec.ts']);
  assert.deepEqual(w.ran, []);
});

test('a spec record keys on the packages its run loaded: an hfs bump keeps every record, a package bump re-runs only the specs that loaded it', async () => {
  const w = world();
  w.lock = { 'node_modules/@nestjs/common': '11.0.0', 'node_modules/typeorm': '0.3.27', 'node_modules/@starci/hfs': '6.1.1', 'node_modules/@starci/grammar': '0.25.1', 'be/node_modules/zod': '4.0.0' };
  w.loads = {
    'be/src/a.service.spec.ts': ['../node_modules/@nestjs/common', 'src/a.service.ts'],
    'be/src/b.service.spec.ts': ['../node_modules/@nestjs/common', '../node_modules/typeorm', 'node_modules/zod', 'src/b.service.ts', 'src/a.service.ts'],
  };
  const first = await runOnce(w, []);
  assert.deepEqual(stored(first).map((record) => (record.data as { reads: { packages: string[]; files: string[] } }).reads), [
    { packages: ['node_modules/@nestjs/common'], files: [], entries: {} },
    { packages: ['be/node_modules/zod', 'node_modules/@nestjs/common', 'node_modules/typeorm'], files: [], entries: {} },
  ], 'each spec carries the installs it loaded; the files of its closure are in its key already');
  const rerun = async (bump: Record<string, string>): Promise<string[][]> => {
    w.ran = [];
    await runOnce({ ...w, lock: { ...w.lock, ...bump } }, stored(first));
    return w.ran;
  };
  assert.deepEqual(await rerun({ 'node_modules/@starci/hfs': '6.2.0' }), [], 'an hfs bump re-runs no spec');
  assert.deepEqual(await rerun({ 'node_modules/@starci/grammar': '0.27.0' }), [], 'a Grammar bump re-runs no spec that does not load it');
  assert.deepEqual(await rerun({ 'node_modules/typeorm': '0.3.28' }), [['be/src/b.service.spec.ts']], 'a package bump re-runs the specs that loaded it');
  assert.deepEqual(await rerun({ 'be/node_modules/zod': '4.1.0' }), [['be/src/b.service.spec.ts']], 'a nested install counts by its own path');
  assert.deepEqual(await rerun({ 'node_modules/@nestjs/common': '11.1.0' }), [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
});

test('an app file a spec loaded outside its closure is in its key, and the coverage files are the records\' one copy', async () => {
  const w = world();
  w.files['be/src/data.json'] = '{"a":1}\n';
  w.loads = { 'be/src/a.service.spec.ts': ['src/data.json'] };
  const first = await runOnce(w, []);
  assert.deepEqual(fs.readdirSync(first.scratch), [], 'every coverage file was turned into its record and removed');
  assert.deepEqual((stored(first)[0]?.data as { reads: { files: string[] } }).reads.files, ['be/src/data.json']);
  w.ran = [];
  w.files['be/src/data.json'] = '{"a":2}\n';
  await runOnce(w, stored(first));
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts']]);
});

test('a spec that read a manifest runs again when its scripts change, and no other spec does', async () => {
  const w = world();
  w.files['be/package.json'] = '{"name":"be","scripts":{"test":"jest"}}\n';
  w.loads = { 'be/src/a.service.spec.ts': ['package.json'] };
  const first = await runOnce(w, []);
  w.ran = [];
  w.files['be/package.json'] = '{"name":"be","scripts":{"test":"jest --ci"}}\n';
  await runOnce(w, stored(first));
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts']]);
});

test('one mismatched reads schema makes the entire unit gate cold', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  const mixed = stored(first).map((record, i) => i === 0 ? { ...record, data: { reads: { packages: [], files: [] } } } : record);
  await runOnce(w, mixed);
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
});

test('a record that carries no reads is run again', async () => {
  const w = world();
  const first = await runOnce(w, []);
  w.ran = [];
  const bare = stored(first).map((record) => ({ ...record, data: { sources: (record.data as { sources: JsonValue }).sources } }));
  await runOnce(w, bare);
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts', 'be/src/b.service.spec.ts']]);
});

test('the integration, e2e and contract projects are never the cache\'s, and a shard records nothing', async () => {
  assert.deepEqual([...ALWAYS_FULL_PROJECTS], ['integration', 'e2e', 'contract']);
  assert.deepEqual(shardArgs(2, 5), { args: ['--shard=2/5', '--coverage', '--ci', '--selectProjects', 'unit'], env: { STARCI_COVERAGE_SHARD: '1' } });
  assert.throws(() => shardArgs(0, 3), /--shard needs/u);
  assert.throws(() => shardArgs(4, 3), /--shard needs/u);
});

// ---- the real Jest ---------------------------------------------------------------------------------------------------------------------------------------

const presetRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'jest-preset');
const presetBuilt = fs.existsSync(path.join(presetRoot, 'dist', 'spec-coverage.js')) && fs.existsSync(path.join(presetRoot, 'node_modules', 'jest'));

const SOURCES: Record<string, string> = {
  'be/src/modules/domain/alpha/alpha.service.ts': 'export class AlphaService {\n  pick(value: number): string {\n    if (value > 0) return "positive";\n    return value < 0 ? "negative" : "zero";\n  }\n}\n',
  'be/src/modules/domain/alpha/alpha.service.spec.ts': 'import { AlphaService } from "./alpha.service";\ntest("pick", () => {\n  const alpha = new AlphaService();\n  expect([alpha.pick(1), alpha.pick(-1), alpha.pick(0)]).toEqual(["positive", "negative", "zero"]);\n});\n',
  'be/src/modules/domain/beta/beta.service.ts': 'import { AlphaService } from "@modules/domain/alpha/alpha.service";\nexport class BetaService {\n  private readonly alpha = new AlphaService();\n  run(flag: boolean): string {\n    return flag ? this.alpha.pick(1) : "off";\n  }\n}\n',
  'be/src/modules/domain/beta/beta.service.spec.ts': 'import { BetaService } from "./beta.service";\ntest("run", () => {\n  const beta = new BetaService();\n  expect([beta.run(true), beta.run(false)]).toEqual(["positive", "off"]);\n});\n',
  'be/src/modules/domain/gamma/gamma.service.ts': 'export class GammaService {\n  id(): string {\n    return "gamma";\n  }\n}\n',
  'be/src/modules/domain/gamma/gamma.service.spec.ts': 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("gamma"));\n',
  'be/src/tests/tsconfig.json': JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }),
  'hfs.json': JSON.stringify({}),
};
const SCOPE = { coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 50, branches: 50, functions: 50, statements: 50 } } };

function realApp(scope: object = SCOPE, extra: Record<string, string> = {}): string {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-real-'));
  for (const [file, text] of Object.entries({ ...SOURCES, ...extra })) {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), text);
  }
  fs.mkdirSync(path.join(app, 'be', 'apps'), { recursive: true });
  // the app's own copy of Jest and of the preset, as `npm ci` leaves one: a package of another tree is followed by nothing, so its specs would run every time.
  // The preset's build sits outside node_modules, so that its setup files stay in each spec's closure.
  fs.cpSync(path.join(presetRoot, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
  fs.cpSync(path.join(presetRoot, 'dist'), path.join(app, 'preset', 'dist'), { recursive: true });
  fs.copyFileSync(path.join(presetRoot, 'package.json'), path.join(app, 'preset', 'package.json'));
  // `@starci/jest-preset/straight-imports`, which the family asks the app for, leads to that build.
  fs.mkdirSync(path.join(app, 'node_modules/@starci/jest-preset'), { recursive: true });
  fs.writeFileSync(path.join(app, 'node_modules/@starci/jest-preset/straight-imports.js'), 'module.exports = require("../../../preset/dist/straight-imports.js")\n');
  fs.writeFileSync(path.join(app, 'package.json'), '{}');
  fs.writeFileSync(path.join(app, 'be', 'jest.config.js'), `const config = require(${JSON.stringify(path.join(app, 'preset', 'dist', 'index.js'))}).starciJestConfig(${JSON.stringify(scope)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0], { paths: [${JSON.stringify(path.join(app, 'node_modules'))}] })
}
module.exports = config
`);
  return app;
}

/** The unsharded unit run of the same app, for its lcov. */
function fullRunLcov(app: string): string {
  const jestBin = path.join(app, 'node_modules', 'jest', 'bin', 'jest.js');
  const result = spawnSync(process.execPath, [jestBin, '--selectProjects', 'unit', '--coverage', '--ci', '--runInBand', '--coverageThreshold={}', '--coverageDirectory', path.join(app, 'be', 'coverage-whole')], { cwd: path.join(app, 'be'), encoding: 'utf8', env: { ...process.env, NODE_PATH: path.join(app, 'node_modules') } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return fs.readFileSync(path.join(app, 'be', 'coverage-whole', 'lcov.info'), 'utf8');
}

function totalsOf(lcov: string): Record<string, string> {
  return Object.fromEntries(lcov.split('end_of_record').filter((block) => block.includes('SF:')).map((block) => {
    const name = /SF:(.*)/u.exec(block)?.[1]?.trim().replaceAll('\\', '/') ?? '';
    return [name, ['LF', 'LH', 'FNF', 'FNH', 'BRF', 'BRH'].map((tag) => `${tag}=${new RegExp(`^${tag}:(\\d+)`, 'mu').exec(block)?.[1]}`).join(' ')];
  }));
}

/**
 * Whether `file`, a closure entry (a path relative to the app root, posix), is a file of the domain module `name` of the app: `name` is a whole path segment
 * under `be/src/modules/domain`. An entry that leaves the app (`../..`, the jest-preset's own setup file) is not the app's module whatever the folders above
 * the app are called: a lane worktree named `h-lane-cli-alpha-275` once failed this spec because its path held the text `alpha`.
 */
function inModule(file: string, name: string): boolean {
  const segments = file.split('/');
  return segments[0] !== '..' && !path.isAbsolute(file) && segments.slice(0, 5).join('/') === `be/src/modules/domain/${name}`;
}

test('inModule matches the module folder of the app by path segment, never text of a folder above the app', () => {
  const lane = '../../../h-lane-cli-alpha-275/packages/jest-preset/dist/matchers.js';
  assert.equal(inModule(lane, 'alpha'), false, 'a lane folder named alpha is not the alpha module');
  assert.equal(inModule('../../alpha/node_modules/x/index.js', 'alpha'), false);
  assert.equal(inModule('C:/lanes/alpha/matchers.js', 'alpha'), false);
  assert.equal(inModule('be/src/modules/domain/alpha/alpha.service.ts', 'alpha'), true, 'the real case: a file of the alpha module');
  assert.equal(inModule('be/src/modules/domain/alpha/inner/deep.ts', 'alpha'), true);
  assert.equal(inModule('be/src/modules/domain/alphabet/alpha.service.ts', 'alpha'), false, 'a folder whose name only starts with alpha');
  assert.equal(inModule('be/src/shared/alpha.ts', 'alpha'), false);
  // gamma's closure with a lane folder named alpha passes; the same closure with the alpha module in it fails.
  assert.equal(['be/src/modules/domain/gamma/gamma.service.ts', lane].some((file) => inModule(file, 'alpha')), false);
  assert.equal(['be/src/modules/domain/gamma/gamma.service.ts', lane, 'be/src/modules/domain/alpha/alpha.service.ts'].some((file) => inModule(file, 'alpha')), true);
});

test('with a real Jest: closures come from its resolver and mapper, warm runs re-run only the changed closure, and the merged total equals the full run', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp();
  try {
    const requests: HeavyNodeRequest[] = [];
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: async request => { requests.push(request); return nativeTestNode(request); } });
    assert.equal(requests[0]?.kind, 'test');
    assert.ok(requests[0]?.args.includes('--listTests'));
    assert.deepEqual(env.specs, ['alpha', 'beta', 'gamma'].map((name) => `be/src/modules/domain/${name}/${name}.service.spec.ts`));
    // beta imports alpha through the @modules alias of the project's moduleNameMapper: alpha is in beta's closure.
    assert.ok(env.closureOf(env.specs[1] as string).includes('be/src/modules/domain/alpha/alpha.service.ts'));
    assert.ok(!env.closureOf(env.specs[2] as string).some((file) => inModule(file, 'alpha')));
    assert.ok(env.closureOf(env.specs[0] as string).includes('be/src/modules/domain/alpha/alpha.service.spec.ts') === false);
    assert.ok(env.closureOf(env.specs[0] as string).some((file) => file.endsWith('matchers.js')), 'the setup file of the unit project is in every closure');
    assert.ok(env.closureOf(env.specs[0] as string).every((file) => !file.includes('node_modules')));
    assert.match(env.configHash, /^[0-9a-f]{64}$/u);

    const files = (): Record<string, string> => Object.fromEntries(Object.entries(SOURCES).map(([file]) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const merge = installedSpecMerge(app, path.join(app, 'preset', 'package.json'));
    const proof: JudgeCoverage = (lcov) => {
      const bad = Object.entries(totalsOf(fs.readFileSync(lcov, 'utf8'))).filter(([, line]) => /LF=(\d+) LH=(?!\1\b)/u.test(line));
      return { ok: bad.length === 0, findings: bad.map(([name, line]) => ({ code: 'BE_COVERAGE_BELOW', path: name, message: line })) };
    };
    const runReal = async (records: readonly CacheRecord[]): Promise<Run['session'] & { result: TestFamilyResult }> => {
      const session = createFakeSession({ files: files(), records: { [TEST_FOLDER]: records } });
      const result = await runTestFamily({ session: { ...session, root: app }, jest: env, side: 'be', merge, judge: proof });
      return Object.assign(session, { result });
    };

    const first = await runReal([]);
    assert.ok(requests.some(request => request.kind === 'test' && request.args.includes('--coverage') && typeof request.env?.['STARCI_SPEC_COVERAGE_DIR'] === 'string'));
    assert.deepEqual(first.result.failed, []);
    assert.deepEqual(first.result.ran, env.specs);
    const whole = totalsOf(fullRunLcov(app));
    const merged = totalsOf(fs.readFileSync(first.result.lcov as string, 'utf8'));
    assert.deepEqual(merged, whole, 'the merged total of the per-spec records equals the unsharded run, per file');
    assert.equal(first.result.threshold?.ok, true, JSON.stringify(first.result.threshold));

    const records = first.replaced.get(TEST_FOLDER) ?? [];
    const warm = await runReal(records);
    assert.deepEqual(warm.result.ran, []);
    assert.deepEqual(totalsOf(fs.readFileSync(warm.result.lcov as string, 'utf8')), whole);

    // Touch alpha's source (a comment): alpha's and beta's specs re-run, gamma's does not.
    fs.appendFileSync(path.join(app, 'be/src/modules/domain/alpha/alpha.service.ts'), '// touched\n');
    const touched = await runReal(records);
    assert.deepEqual(touched.result.ran, env.specs.slice(0, 2));
    assert.deepEqual(touched.result.reused, [env.specs[2]]);
    assert.deepEqual(totalsOf(fs.readFileSync(touched.result.lcov as string, 'utf8')), totalsOf(fullRunLcov(app)), 'the partial run merged with the kept records equals a full run of the touched tree');

    // A spec that fails stores nothing and the total is not judged.
    fs.writeFileSync(path.join(app, 'be/src/modules/domain/gamma/gamma.service.spec.ts'), 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("other"));\n');
    const broken = await runReal(records);
    assert.deepEqual(broken.result.failed, [env.specs[2]]);
    assert.ok(!(broken.replaced.get(TEST_FOLDER) ?? []).some((record) => record.path === env.specs[2]));
    assert.equal(broken.result.threshold, undefined);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

/** A module behind a barrel: the cart asks the barrel for the price alone. */
const BARREL = 'be/src/modules/domain/shop/index.ts';
const BARREL_SOURCES: Record<string, string> = {
  [BARREL]: 'export { priceOf } from "./price";\nexport { report } from "./report";\n',
  'be/src/modules/domain/shop/price.ts': 'export const priceOf = (): number => 1;\n',
  'be/src/modules/domain/shop/report.ts': 'export const report = (): string => "all";\n',
  'be/src/modules/domain/cart/cart.service.ts': 'import { priceOf } from "@modules/domain/shop";\nexport class CartService {\n  total(count: number): number {\n    return count * priceOf();\n  }\n}\n',
  'be/src/modules/domain/cart/cart.service.spec.ts': 'import { CartService } from "./cart.service";\ntest("total", () => expect(new CartService().total(2)).toBeGreaterThan(0));\n',
  'be/src/modules/domain/cart/mocked.spec.ts': 'import { CartService } from "./cart.service";\njest.mock("./cart.helper", () => ({}), { virtual: true });\ntest("total", () => expect(new CartService().total(2)).toBeGreaterThan(0));\n',
};

test('with a real Jest: the key of a spec holds the file a name comes from, not the barrel, and a spec with a mock holds the barrel', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp(SCOPE, BARREL_SOURCES);
  try {
    const keysNow = async (): Promise<string[]> => {
      const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
      const hashOf = (file: string): string | undefined => (fs.existsSync(path.join(app, file)) ? fs.readFileSync(path.join(app, file), 'utf8') : undefined);
      return ['cart.service', 'mocked'].map((name) => {
        const spec = `be/src/modules/domain/cart/${name}.spec.ts`;
        return specKey({ spec, closure: env.closureOf(spec), configHash: env.configHash, imports: env.importsOf?.(spec), hashOf });
      });
    };
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    const shop = (name: string): string[] => env.closureOf(`be/src/modules/domain/cart/${name}.spec.ts`).filter((file) => inModule(file, 'shop')).map((file) => path.posix.basename(file));
    assert.deepEqual(shop('cart.service'), ['price.ts']);
    assert.deepEqual(shop('mocked'), ['index.ts', 'price.ts', 'report.ts']);

    const [plain, mocked] = await keysNow();
    fs.appendFileSync(path.join(app, 'be/src/modules/domain/shop/report.ts'), '// touched\n');
    const [plainAfter, mockedAfter] = await keysNow();
    assert.equal(plainAfter, plain, 'a neighbour behind the barrel is not what the spec loads');
    assert.notEqual(mockedAfter, mocked);

    fs.writeFileSync(path.join(app, 'be/src/modules/domain/shop/other.ts'), 'export const priceOf = (): number => 2;\n');
    fs.writeFileSync(path.join(app, BARREL), 'export { priceOf } from "./other";\nexport { report } from "./report";\n');
    assert.notEqual((await keysNow())[0], plain, 'the barrel hands the name on from another file');

    const files = Object.fromEntries(Object.keys({ ...SOURCES, ...BARREL_SOURCES }).map((file) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const fresh = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    const session = createFakeSession({ files, records: {} });
    const result = await runTestFamily({ session: { ...session, root: app }, jest: fresh, side: 'be', merge: installedSpecMerge(app, path.join(app, 'preset', 'package.json')), judge: () => ({ ok: true, findings: [] }) });
    assert.deepEqual(result.failed, []);
    const record = session.replaced.get(TEST_FOLDER)?.find((entry) => entry.path.endsWith('cart.service.spec.ts'));
    const loaded = JSON.stringify(record?.data);
    assert.ok(record !== undefined, 'the spec leaves a record');
    assert.doesNotMatch(loaded, /shop\/(?:index|report)\.ts/u, 'and the run itself loaded neither the barrel nor the neighbour');
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

/** A root workspace package (contexts/app/stack.md) beside the back end: its specs run in a second unit project rooted at the app root. */
const PACKAGE_SOURCES: Record<string, string> = {
  'packages/sdk/package.json': JSON.stringify({ name: '@demo/sdk', private: true }),
  'packages/sdk/src/index.ts': 'export { pick } from "./pick";\n',
  'packages/sdk/src/pick.ts': 'export const pick = (flag: boolean): string => (flag ? "yes" : "no");\n',
  'packages/sdk/src/pick.spec.ts': 'import { pick } from "./pick";\ntest("pick", () => expect([pick(true), pick(false)]).toEqual(["yes", "no"]));\n',
};
const PACKAGES_SCOPE = { ...SCOPE, packages: { folders: ['packages/sdk'], files: ['packages/sdk/src/**/*.ts'], excludes: ['packages/sdk/src/**/index.ts'] } };

test('with a real Jest: the specs of a root package are discovered, keyed by their own closure and recorded with app-relative sources beside the back end ones', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp(PACKAGES_SCOPE, PACKAGE_SOURCES);
  try {
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    assert.deepEqual(env.specs, [...['alpha', 'beta', 'gamma'].map((name) => `be/src/modules/domain/${name}/${name}.service.spec.ts`), 'packages/sdk/src/pick.spec.ts'].sort());
    const own = env.specs.find((spec) => spec.startsWith('packages/')) as string;
    assert.ok(env.closureOf(own).includes('packages/sdk/src/pick.ts'), 'the closure of the package spec comes from the resolver of its own project');
    assert.ok(env.closureOf(own).some((file) => file.endsWith('matchers.js')), 'the setup file of its project is in its closure');
    const files = (): Record<string, string> => Object.fromEntries(Object.keys({ ...SOURCES, ...PACKAGE_SOURCES }).map((file) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const merge = installedSpecMerge(app, path.join(app, 'preset', 'package.json'));
    const judge: JudgeCoverage = () => ({ ok: true, findings: [] });
    const run = async (records: readonly CacheRecord[]): Promise<Run['session'] & { result: TestFamilyResult }> => {
      const session = createFakeSession({ files: files(), records: { [TEST_FOLDER]: records } });
      return Object.assign(session, { result: await runTestFamily({ session: { ...session, root: app }, jest: env, side: 'be', merge, judge }) });
    };
    const first = await run([]);
    assert.deepEqual(first.result.failed, []);
    const records = first.replaced.get(TEST_FOLDER) ?? [];
    assert.deepEqual(Object.keys(sourcesOf(records.find((record) => record.path === own) as CacheRecord)), ['packages/sdk/src/pick.ts']);
    assert.match(fs.readFileSync(first.result.lcov as string, 'utf8'), /^SF:packages\/sdk\/src\/pick\.ts$/mu, 'the merged lcov names the package file from the repository root, with forward slashes and no leading ..');
    fs.appendFileSync(path.join(app, 'packages/sdk/src/pick.ts'), '// touched\n');
    const touched = await run(records);
    assert.deepEqual(touched.result.ran, [own], 'a change to the package re-runs its spec alone');
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

test('the installed preset merge names the package when it is missing', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-nopreset-'));
  try {
    const merge = installedSpecMerge(empty);
    assert.throws(() => merge([], { outDir: path.join(empty, 'out'), reportRoot: empty, recordRoot: empty }), /@starci\/jest-preset\/spec-coverage is not installed/u);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});


test('an interrupted asynchronous Jest run cannot read partial per-spec coverage or replace the cache', async () => {
  const w = world();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jest-admission-'));
  try {
    const session = { ...createFakeSession({ files: w.files }), root };
    const jest = fakeJest(w);
    jest.run = async () => { throw new Error('child did not complete'); };
    jest.readCoverage = () => { assert.fail('partial coverage is not a completed run'); };
    await assert.rejects(runTestFamily({ session, jest, side: 'be', merge: fakeMerge(), judge }), /did not complete/u);
    assert.equal(session.replaced.has(TEST_FOLDER), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a runner that dies of its heap is one failure of the run: the specs it never reached are not failed specs, a spec that reported failing still is, and nothing is judged', async () => {
  const died = await runOnce({ ...world(), diesAfter: 1 }, []);
  assert.equal(died.result.ok, false);
  assert.deepEqual(died.result.failed, [], 'the unreached spec is no failed spec');
  assert.deepEqual(died.result.died, { line: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', unreported: 1 });
  assert.equal(died.result.threshold, undefined, 'a short total is never judged');
  assert.deepEqual(stored(died).map((record) => record.path), ['be/src/a.service.spec.ts'], 'the spec that reported keeps its record');
  assert.equal(died.result.report.newFindings, 1);
  const failing = await runOnce({ ...world(), diesAfter: 1, failing: new Set(['be/src/a.service.spec.ts']) }, []);
  assert.deepEqual(failing.result.failed, ['be/src/a.service.spec.ts'], 'a spec that reported its failure stays a failed spec');
  assert.equal(failing.result.died?.unreported, 1);
  const alive = await runOnce({ ...world(), failing: new Set(['be/src/b.service.spec.ts']) }, []);
  assert.equal(alive.result.died, undefined, 'a failing spec with a live runner is no death');
  assert.deepEqual(alive.result.failed, ['be/src/b.service.spec.ts']);
});

test('runnerDeath names the heap line or an abort exit, and nothing when every spec reported or the specs failed on their own', () => {
  const heap = 'PASS x\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n';
  assert.equal(runnerDeath({ status: 134, output: heap }, 3), 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory');
  assert.equal(runnerDeath({ status: 134, output: heap }, 0), undefined, 'every spec reported: the run judged them all');
  assert.equal(runnerDeath({ status: 1, output: 'FAIL a\n' }, 2), undefined);
  assert.equal(runnerDeath({ status: 1, output: 'worker exited with code 137 (SIGKILL)\n' }, 2), 'worker exited with code 137 (SIGKILL)');
});

test('a raised test package that ships the same content keeps the specs that loaded it; changed content re-runs them', async () => {
  const w = world();
  w.loads = { 'be/src/a.service.spec.ts': ['../node_modules/@starci/jest-preset'] };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-content-'));
  const install = (version: string, content: string): void => {
    w.lock = { 'node_modules/@starci/jest-preset': version };
    writeFiles(root, { 'node_modules/@starci/jest-preset/package.json': JSON.stringify({ name: '@starci/jest-preset', version, starciSource: `source ${version}`, starciContent: content }) });
  };
  install('2.0.0', 'same');
  const first = await runOnce(w, [], { root });
  for (const [version, content, ran] of [['2.0.1', 'same', []], ['2.0.2', 'moved', [['be/src/a.service.spec.ts']]]] as const) {
    install(version, content);
    w.ran = [];
    await runOnce(w, stored(first), { root });
    assert.deepEqual(w.ran, ran, `${version} ${content}`);
  }
});

/** A packed library with two independently loaded modules, installed outside the app's tracked files. */
function installLibrary(root: string, w: World, version: string, value = 1, label = 'one'): void {
  const name = '@starci/common';
  const install = `node_modules/${name}`;
  const a = 'module.exports = 1;\n';
  const b = `module.exports = ${String(value)};\n`;
  const table = JSON.stringify({ 'dist/a.js': hashText(a), 'dist/b.js': hashText(b) });
  const starciFiles = hashText(table);
  const starciContent = hashText(JSON.stringify({ starciFiles, label }));
  const starciSource = hashText(JSON.stringify({ version, starciContent }));
  w.lock = { [install]: version };
  writeFiles(path.join(root, install), {
    'dist/a.js': a,
    'dist/b.js': b,
    'starci-files.json': table,
    'package.json': JSON.stringify({ name, version, label, starciFiles, starciContent, starciSource }),
  });
}

test('a changed module in a stamped package re-runs just the spec that loaded that file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-module-'));
  const w = world();
  w.loads = {
    'be/src/a.service.spec.ts': ['../node_modules/@starci/common/dist/a.js'],
    'be/src/b.service.spec.ts': ['../node_modules/@starci/common/dist/b.js'],
  };
  installLibrary(root, w, '1.0.0');
  const first = await runOnce(w, [], { root });
  installLibrary(root, w, '1.0.1', 2);
  const changed = await runOnce(w, stored(first), { root });
  assert.deepEqual(changed.result.ran, ['be/src/b.service.spec.ts']);
  assert.deepEqual(changed.result.reused, ['be/src/a.service.spec.ts']);
  assert.equal(changed.result.ok, true);
  const repeat = await runOnce(w, stored(changed), { root });
  assert.deepEqual(repeat.result.ran, []);
  const full = await runOnce(w, [], { root, mode: 'full' });
  assert.equal(serializeRecords(stored(changed)), serializeRecords(stored(full)));
});

test('a package root from an older preset and a directory listing both keep the whole package in the key', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-package-root-'));
  const w = world();
  w.loads = {
    'be/src/a.service.spec.ts': ['../node_modules/@starci/common'],
    'be/src/b.service.spec.ts': ['!list:../node_modules/@starci/common/dist', '../node_modules/@starci/common/dist/a.js'],
  };
  installLibrary(root, w, '1.0.0');
  const first = await runOnce(w, [], { root });
  assert.deepEqual((await runOnce(w, stored(first), { root })).result.ran, []);
  fs.mkdirSync(path.join(root, 'node_modules/@starci/common/dist/empty'));
  const listing = await runOnce(w, stored(first), { root });
  assert.deepEqual(listing.result.ran, Object.keys(w.closures), 'directory membership changed without any file bytes changing');
  installLibrary(root, w, '1.0.1', 2);
  const changed = await runOnce(w, stored(listing), { root });
  assert.deepEqual(changed.result.ran, Object.keys(w.closures));
  assert.equal(changed.result.ok, true);
});

test('a direct package.json read observes the version and custom fields of a stamped package', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-manifest-'));
  const w = world();
  w.loads = { 'be/src/a.service.spec.ts': ['../node_modules/@starci/common/package.json'] };
  installLibrary(root, w, '1.0.0');
  const first = await runOnce(w, [], { root });
  assert.deepEqual((await runOnce(w, stored(first), { root })).result.ran, []);
  for (const [version, label] of [['1.0.1', 'one'], ['1.0.0', 'two']] as const) {
    installLibrary(root, w, version, 1, label);
    const changed = await runOnce(w, stored(first), { root });
    assert.deepEqual(changed.result.ran, ['be/src/a.service.spec.ts'], `${version} ${label}`);
    assert.equal(changed.result.ok, true);
  }
});

test('a spec that lists a folder of the app or starts a process keeps no record and still counts; a listing outside the app is nothing', async () => {
  const w = world();
  for (const [entry, stored_] of [['!list:src', 1], ['!list:..', 1], ['!child:worker', 1], ['!child:glob', 1], ['!child:future', 1], ['!list:../../elsewhere', 2], ['!list:../node_modules/typeorm', 2]] as const) {
    w.loads = { 'be/src/a.service.spec.ts': [entry] };
    const first = await runOnce(w, []);
    assert.equal(stored(first).length, stored_, entry);
    if (entry === '!child:worker') assert.match(first.result.report.reason, /worker: 1/u);
    if (entry === '!child:glob') assert.match(first.result.report.reason, /glob: 1/u);
    if (entry === '!child:future') assert.doesNotMatch(first.result.report.reason, /future/u);
    assert.deepEqual(first.result.failed, [], `${entry}: it passed`);
    assert.equal(first.merge.merged.length, 2, `${entry}: its coverage is in the total`);
    w.ran = [];
    await runOnce(w, stored(first));
    assert.deepEqual(w.ran, stored_ === 1 ? [['be/src/a.service.spec.ts']] : [], entry);
  }
});

test('a spec with multiple hidden reads counts once per cause and still leaves no record', async () => {
  const w = world();
  w.loads = { 'be/src/a.service.spec.ts': ['!child:process', '!child:glob', '!child:process', '!child:unknown-value'] };
  const first = await runOnce(w, []);
  assert.match(first.result.report.reason, /1 spec leaves no record: glob: 1, process: 1/u);
  assert.doesNotMatch(first.result.report.reason, /unknown-value/u);
  assert.equal(stored(first).length, 1);
  w.ran = [];
  await runOnce(w, stored(first));
  assert.deepEqual(w.ran, [['be/src/a.service.spec.ts']]);
});

test('a file a spec looked for and did not find, and a folder it looked at, are read again when they appear or go', async () => {
  const w = world();
  w.loads = { 'be/src/a.service.spec.ts': ['src/flag.json', 'src/rules'] };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-probe-'));
  const first = await runOnce(w, [], { root });
  const again = async (): Promise<string[][]> => { w.ran = []; await runOnce(w, stored(first), { root }); return w.ran; };
  assert.deepEqual(await again(), []);
  fs.mkdirSync(path.join(root, 'be/src/rules'), { recursive: true });
  assert.deepEqual(await again(), [['be/src/a.service.spec.ts']], 'the folder appeared');
  fs.rmSync(path.join(root, 'be/src/rules'), { recursive: true });
  w.files['be/src/flag.json'] = '{}';
  assert.deepEqual(await again(), [['be/src/a.service.spec.ts']], 'the file appeared');
});

test('a preset that does not say what a spec read through fs leaves no record', async () => {
  const w = world();
  w.unnoted = true;
  const first = await runOnce(w, []);
  assert.deepEqual(stored(first), []);
  assert.deepEqual(first.result.failed, []);
});
