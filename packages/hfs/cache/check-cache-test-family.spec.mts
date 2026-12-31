// What the `test` family makes of a run of the unit specs, with a double for Jest: a spec runs again when its closure, a package it loaded, a file it read or the settings
// change and only then; a record that is missing or does not read runs the spec; the merged total equals a full run's; a failed spec keeps nothing; and a killed run
// keeps what it judged. The real Jest is in check-cache-test-family.heavy.spec.mts.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFakeSession } from './fake-session.mjs';
import { specStoreOf } from './app-families.mjs';
import { foreignPackage } from './install-record.mjs';
import { hashText } from './hash.mjs';
import { ALWAYS_FULL_PROJECTS, installedSpecMerge, runTestFamily, runnerDeath, shardArgs, snapshotOf, specKey, type JestEnvironment, type JudgeCoverage, type MergeSpecRecords, type SpecCoverageOutput, type TestFamilyResult } from './test-family.mjs';
import { createSpecStore, readSpecRecord, sourcesOf, type SourceItems, type SpecRecord, type SpecStore } from './spec-store.mjs';

const A = 'be/src/a.service.spec.ts', B = 'be/src/b.service.spec.ts';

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
  duringRun?: (root: string) => void;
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
    fs.writeFileSync(path.join(outDir, 'coverage-final.json'), JSON.stringify(merge.merged));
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

const folders: string[] = [];
after(() => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); });
const tempDir = (): string => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-test-'));
  folders.push(folder);
  return folder;
};
const newStore = (): SpecStore => createSpecStore(path.join(tempDir(), 'unit-specs'));

/** The app's `package-lock.json` with `versions` (install path -> version). */
function writeLock(root: string, versions: Readonly<Record<string, string>>): void {
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'demo' }, ...Object.fromEntries(Object.entries(versions).map(([key, version]) => [key, { version, integrity: `sha512-${version}` }])) } }));
}

function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

/** The files of a store. */
const filesOf = (store: SpecStore): string[] => (fs.existsSync(store.folder) ? fs.readdirSync(store.folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.json.gz')).map((name) => path.join(store.folder, name)) : []);
/** Everything a store keeps, by spec. */
const kept = (store: SpecStore): SpecRecord[] => filesOf(store).map((file) => readSpecRecord(fs.readFileSync(file)) as SpecRecord).sort((a, b) => (a.spec < b.spec ? -1 : a.spec > b.spec ? 1 : 0));
const specsOf = (store: SpecStore): string[] => kept(store).map((record) => record.spec);

interface Options { fresh?: boolean; configHash?: string; root?: string; mergeNote?: string; untracked?: readonly string[] }
interface Run { result: TestFamilyResult; merge: ReturnType<typeof fakeMerge>; scratch: string; root: string }

/** One check of a tree that holds the files of `w`, with the records of `store`; what ran is in `w.ran`, emptied first. */
async function check(w: World, store: SpecStore | string, options: Options = {}): Promise<Run> {
  const root = options.root ?? tempDir();
  for (const file of [...Object.keys(w.closures), ...Object.values(w.closures).flat()]) if (w.files[file] === undefined) fs.rmSync(path.join(root, file), { force: true });
  writeFiles(root, w.files);
  writeLock(root, w.lock ?? {});
  w.ran = [];
  const session = createFakeSession({ files: Object.fromEntries(Object.entries(w.files).filter(([file]) => options.untracked?.includes(file) !== true)) });
  const merge = fakeMerge();
  const jest = fakeJest(w, options.configHash, () => w.duringRun?.(root));
  const scratch = path.join(tempDir(), 'coverage');
  const result = await runTestFamily({ session: { ...session, root }, jest, side: 'be', merge, judge, scratch, store, fresh: options.fresh === true, mergeNote: options.mergeNote });
  return { result, merge, scratch, root };
}

test('the first run runs every spec and keeps one file a spec; the total is judged once', async () => {
  const w = world(), store = newStore();
  const { result, scratch } = await check(w, store);
  assert.deepEqual(w.ran, [[A, B]]);
  assert.deepEqual(specsOf(store), [A, B]);
  assert.deepEqual(Object.keys(sourcesOf(kept(store)[1] as SpecRecord)), ['be/src/a.service.ts', 'be/src/b.service.ts']);
  assert.deepEqual(fs.readdirSync(scratch), [], 'every coverage file was turned into its record and removed');
  assert.equal(result.ok, true, JSON.stringify(result.threshold));
  assert.deepEqual(result.threshold?.findings, []);
  assert.deepEqual([result.report.checked, result.report.reused, result.report.mode, result.report.reason], [2, 0, 'diff', 'against the records of this computer']);
});

test('a warm run runs no spec, writes nothing and comes to the same total', async () => {
  const w = world(), store = newStore();
  const first = await check(w, store);
  const total = fs.readFileSync(first.result.lcov as string, 'utf8');
  const files = filesOf(store).map((file) => [file, fs.statSync(file).mtimeMs]);
  const warm = await check(w, store);
  assert.deepEqual(w.ran, []);
  assert.deepEqual([warm.result.ok, warm.result.report.checked, warm.result.report.reused], [true, 0, 2]);
  assert.equal(fs.readFileSync(warm.result.lcov as string, 'utf8'), total);
  assert.deepEqual(filesOf(store).map((file) => [file, fs.statSync(file).mtimeMs]), files);
});

test('two worktrees of a repository share what either has run', async () => {
  const w = world(), store = newStore(), one = tempDir(), two = tempDir();
  await check(w, store, { root: one });
  assert.equal((await check(w, createSpecStore(store.folder), { root: two })).result.ok, true);
  assert.deepEqual(w.ran, []);
  // The second worktree changes a file and changes it back: both states are kept, so neither runs again.
  const text = w.files['be/src/b.service.ts'] as string;
  w.files['be/src/b.service.ts'] = 'export const b = 2;\n';
  await check(w, store, { root: two });
  assert.deepEqual(w.ran, [[B]]);
  for (const now of [text, 'export const b = 2;\n']) {
    w.files['be/src/b.service.ts'] = now;
    await check(w, store, { root: one });
    assert.deepEqual(w.ran, []);
  }
});

test('a changed source, spec, snapshot or untracked dependency runs the specs whose closure holds it, and no other', async () => {
  const untracked = 'be/generated/value.ts';
  for (const [file, expected] of [['be/src/a.service.ts', [A, B]], ['be/src/b.service.ts', [B]], [A, [A]], [snapshotOf(A), [A]], [untracked, [A]]] as const) {
    const w = world(), store = newStore();
    w.files[snapshotOf(A)] = 'exports[`a`] = 1;\n';
    w.files[untracked] = 'export const value = 1;\n';
    w.closures[A] = ['be/src/a.service.ts', untracked];
    await check(w, store, { untracked: [untracked] });
    w.files[file] += '// changed\n';
    const { result } = await check(w, store, { untracked: [untracked] });
    assert.deepEqual(w.ran, [expected], file);
    assert.deepEqual(result.reused, [A, B].filter((spec) => !(expected as readonly string[]).includes(spec)), file);
    delete w.files[file];
    if (file !== A) {
      await check(w, store, { untracked: [untracked] });
      assert.deepEqual(w.ran, [expected], `${file} is gone`);
    }
  }
});

test('a changed Jest setting runs every spec', async () => {
  const w = world(), store = newStore();
  await check(w, store);
  await check(w, store, { configHash: 'config-2' });
  assert.deepEqual(w.ran, [[A, B]]);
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

test('a raised package runs the specs that loaded it, and no other', async () => {
  const w = world(), store = newStore();
  const lock = { 'node_modules/@nestjs/common': '11.0.0', 'node_modules/typeorm': '0.3.27', 'node_modules/@starci/hfs': '6.1.1', 'node_modules/@starci/grammar': '0.25.1', 'be/node_modules/zod': '4.0.0' };
  w.lock = lock;
  w.loads = {
    [A]: ['../node_modules/@nestjs/common', 'src/a.service.ts'],
    [B]: ['../node_modules/@nestjs/common', '../node_modules/typeorm', 'node_modules/zod', 'src/b.service.ts', 'src/a.service.ts'],
  };
  await check(w, store);
  assert.deepEqual(kept(store).map((record) => record.reads), [
    { packages: ['node_modules/@nestjs/common'], files: [] },
    { packages: ['be/node_modules/zod', 'node_modules/@nestjs/common', 'node_modules/typeorm'], files: [] },
  ], 'each spec carries the installs it loaded; the files of its closure are in its key already');
  const rerun = async (raise: Record<string, string>): Promise<string[][]> => {
    w.lock = { ...lock, ...raise };
    await check(w, store);
    return w.ran;
  };
  assert.deepEqual(await rerun({ 'node_modules/@starci/hfs': '6.2.0' }), [], 'an hfs raise runs no spec');
  assert.deepEqual(await rerun({ 'node_modules/@starci/grammar': '0.27.0' }), [], 'a raise of a package no spec loads runs none');
  assert.deepEqual(await rerun({ 'node_modules/typeorm': '0.3.28' }), [[B]], 'the spec that loaded it');
  assert.deepEqual(await rerun({ 'be/node_modules/zod': '4.1.0' }), [[B]], 'a nested install counts by its own path');
  assert.deepEqual(await rerun({ 'node_modules/@nestjs/common': '11.1.0' }), [[A, B]]);
  assert.deepEqual(await rerun({}), [], 'the first versions again: their records are still there');
});

test('a raised test package that ships the same content keeps the specs that loaded it; changed content runs them', async () => {
  const w = world(), store = newStore(), root = tempDir();
  w.loads = { [A]: ['../node_modules/@starci/jest-preset'] };
  for (const [version, content, ran] of [['2.0.0', 'same', [[A, B]]], ['2.0.1', 'same', []], ['2.0.2', 'moved', [[A]]]] as const) {
    w.lock = { 'node_modules/@starci/jest-preset': version };
    writeFiles(root, { 'node_modules/@starci/jest-preset/package.json': JSON.stringify({ name: '@starci/jest-preset', version, starciSource: `source ${version}`, starciContent: content }) });
    await check(w, store, { root });
    assert.deepEqual(w.ran, ran, `${version} ${content}`);
  }
});

test('a file a spec read outside its closure, a file it looked for in vain and a manifest whose scripts change each run it again', async () => {
  const w = world(), store = newStore();
  w.files['be/src/data.json'] = '{"a":1}\n';
  w.files['be/package.json'] = '{"name":"be","scripts":{"test":"jest"}}\n';
  w.loads = { [A]: ['src/data.json', 'src/none.json', 'package.json'] };
  await check(w, store);
  assert.deepEqual(kept(store)[0]?.reads.files, ['be/package.json', 'be/src/data.json', 'be/src/none.json']);
  assert.deepEqual(kept(store)[0]?.probes, { 'be/src/none.json': 'none' });
  await check(w, store);
  assert.deepEqual(w.ran, []);
  for (const [file, text] of [['be/src/data.json', '{"a":2}\n'], ['be/package.json', '{"name":"be","scripts":{"test":"jest --ci"}}\n'], ['be/src/none.json', '{}\n']] as const) {
    w.files[file] = text;
    await check(w, store);
    assert.deepEqual(w.ran, [[A]], file);
  }
});

test('a record that is gone, damaged or under another key runs its spec, and is written anew', async () => {
  const w = world(), store = newStore();
  await check(w, store);
  const fileOf = (spec: string): string => filesOf(store).find((file) => readSpecRecord(fs.readFileSync(file))?.spec === spec) as string;
  const damage: ReadonlyArray<readonly [string, (file: string) => void]> = [
    ['gone', (file) => fs.rmSync(file)],
    ['empty', (file) => fs.writeFileSync(file, '')],
    ['cut short', (file) => fs.truncateSync(file, 30)],
    ['no record', (file) => fs.writeFileSync(file, 'not a record')],
    ['of the other spec', (file) => fs.copyFileSync(fileOf(B), file)],
  ];
  for (const [name, act] of damage) {
    act(fileOf(A));
    const { result } = await check(w, store);
    assert.deepEqual([w.ran, result.ok], [[[A]], true], name);
    await check(w, store);
    assert.deepEqual(w.ran, [], `${name}, and the run after`);
  }
});

test('the merged total equals the full run\'s, whichever specs ran now and whichever were kept', async () => {
  const w = world(), store = newStore();
  const full = await check(w, store);
  w.files['be/src/b.service.ts'] = 'export const b = 3;\n';
  const warm = await check(w, store);
  assert.deepEqual(w.ran, [[B]]);
  assert.equal(JSON.stringify(warm.merge.merged), JSON.stringify(full.merge.merged), 'the same coverage, in the order of the specs');
  assert.equal(fs.readFileSync(warm.result.lcov as string, 'utf8'), fs.readFileSync(full.result.lcov as string, 'utf8'));
});

test('the coverage is merged once: again only when a record, a setting, the lockfile or a merged file is another', async () => {
  const root = tempDir(), store = newStore(), w = world(), mergeNote = path.join(tempDir(), 'notes', 'merged.json');
  const once = async (configHash = 'config-1'): Promise<{ merged: string[][]; total: string; ran: number; ok: boolean }> => {
    const { result, merge } = await check(w, store, { root, mergeNote, configHash });
    return { merged: merge.merged.map((record) => Object.keys(record)), total: fs.readFileSync(result.lcov as string, 'utf8'), ran: w.ran.flat().length, ok: result.ok };
  };
  const inOrder = [['be/src/a.service.ts'], ['be/src/a.service.ts', 'be/src/b.service.ts']], NONE: string[][] = [];
  const first = await once();
  assert.deepEqual([first.merged, first.ran, first.ok], [inOrder, 2, true]);
  const second = await once();
  assert.deepEqual([second.merged, second.ran, second.ok, second.total], [NONE, 0, true, first.total]);

  const out = path.join(root, 'be', 'coverage');
  for (const name of ['lcov.info', 'coverage-final.json']) {
    fs.appendFileSync(path.join(out, name), 'edited');
    assert.deepEqual((await once()).merged, inOrder, `${name} was edited`);
    fs.rmSync(path.join(out, name));
    assert.deepEqual((await once()).merged, inOrder, `${name} is gone`);
    assert.deepEqual((await once()).merged, NONE);
  }
  fs.writeFileSync(mergeNote, 'half a no');
  assert.deepEqual((await once()).merged, inOrder, 'a note that does not read says nothing');
  w.lock = { 'node_modules/istanbul-lib-coverage': '9.0.0' };
  const raised = await once();
  assert.deepEqual([raised.merged, raised.ran], [inOrder, 0], 'the lockfile names the libraries of the merge');

  (w.covers[A] as Record<string, unknown>)['src/a.service.ts'] = { lines: 4, covered: [1] };
  w.files[A] = 'test("a", () => { /* less */ });\n';
  const less = await once();
  assert.deepEqual([less.merged, less.ran, less.ok], [inOrder, 1, false], 'the spec that ran now stands in its place among the kept ones');
  assert.notEqual(less.total, first.total);
  const again = await once();
  assert.deepEqual([again.merged, again.ok, again.total], [NONE, false, less.total], 'the threshold is judged each time');
  assert.deepEqual((await once('config-2')).merged, inOrder);
});

test('the threshold is judged on the merged total: a file no single spec covers in full passes when the specs together do', async () => {
  const run = await check(world(), newStore());
  assert.match(fs.readFileSync(run.result.lcov as string, 'utf8'), /SF:be\/src\/a\.service\.ts\nLF:4\nLH:4/u, 'a.service is covered 2+2 lines by two specs, 4 of 4 together');
  assert.equal(run.result.threshold?.ok, true);
  // The same file with a line neither spec reaches is below the threshold, and the finding names it.
  const w = world();
  w.covers[B] = { 'src/a.service.ts': { lines: 4, covered: [3] }, 'src/b.service.ts': { lines: 2, covered: [1, 2] } };
  const below = await check(w, newStore());
  assert.equal(below.result.ok, false);
  assert.deepEqual(below.result.threshold?.findings.map((finding) => [finding.code, finding.path]), [['BE_COVERAGE_BELOW', 'be/src/a.service.ts']]);
  assert.equal(below.result.report.newFindings, 1);
});

test('a failed spec keeps nothing; the others do, and the threshold waits for a total with every spec', async () => {
  const w = world(), store = newStore();
  w.failing.add(B);
  judge.seen.length = 0;
  const { result } = await check(w, store);
  assert.deepEqual([result.failed, result.ok, result.threshold], [[B], false, undefined]);
  assert.deepEqual(specsOf(store), [A]);
  assert.deepEqual(judge.seen, []);
  assert.match(result.output, /FAIL be\/src\/b\.service\.spec\.ts/u);
  // It runs until it passes, and then it is kept.
  await check(w, store);
  assert.deepEqual(w.ran, [[B]]);
  w.failing.clear();
  assert.equal((await check(w, store)).result.ok, true);
  assert.deepEqual(w.ran, [[B]]);
  await check(w, store);
  assert.deepEqual(w.ran, []);
});

test('a file that changes while the specs run fails the specs that stand on it, and no record says either state is green', async () => {
  for (const file of ['be/src/a.service.ts', A, snapshotOf(A), 'be/generated/value.ts']) {
    for (const act of ['edit', 'delete'] as const) {
      const w = world(), store = newStore(), root = tempDir();
      w.files[snapshotOf(A)] = 'exports[`a`] = 1;\n';
      w.files['be/generated/value.ts'] = 'export const value = 1;\n';
      w.closures[A] = ['be/src/a.service.ts', 'be/generated/value.ts'];
      w.duringRun = () => { if (act === 'edit') fs.appendFileSync(path.join(root, file), '// changed during the run\n'); else fs.rmSync(path.join(root, file)); };
      judge.seen.length = 0;
      const { result } = await check(w, store, { root, untracked: ['be/generated/value.ts'] });
      const affected = file === 'be/src/a.service.ts' ? [A, B] : [A];
      assert.deepEqual([[...result.failed].sort(), [...result.changed].sort(), result.ok, result.threshold], [affected, affected, false, undefined], `${file} ${act}`);
      assert.deepEqual(judge.seen, []);
      assert.deepEqual(specsOf(store), [A, B].filter((spec) => !affected.includes(spec)), `${file} ${act}`);
    }
  }
});

test('a kept spec whose closure changes while another spec runs is refused, and the partial total cannot pass', async () => {
  const w = world(), store = newStore(), root = tempDir();
  w.closures[B] = ['be/src/b.service.ts'];
  w.covers[A] = { 'src/a.service.ts': { lines: 4, covered: [1, 2, 3, 4] } };
  w.covers[B] = { 'src/b.service.ts': { lines: 2, covered: [1, 2] } };
  assert.equal((await check(w, store, { root })).result.ok, true);
  w.files['be/src/b.service.ts'] += '// b runs again\n';
  w.duringRun = () => fs.appendFileSync(path.join(root, 'be/src/a.service.ts'), '// a changed while b ran\n');
  judge.seen.length = 0;
  const { result } = await check(w, store, { root });
  assert.deepEqual([result.ran, result.reused, result.failed, result.ok, result.threshold], [[B], [], [A], false, undefined]);
  assert.deepEqual([judge.seen.length, result.report.reused, result.report.newFindings], [0, 0, 1]);
  // Its record tells the truth of the files it names: with those back, it answers again.
  delete w.duringRun;
  await check(w, store, { root });
  assert.deepEqual(w.ran, []);
});

test('--fresh runs every spec; a kept record it speaks against goes and is named', async () => {
  const w = world(), store = newStore();
  await check(w, store);
  const same = await check(w, store, { fresh: true });
  assert.deepEqual(w.ran, [[A, B]]);
  assert.deepEqual([same.result.report.mode, same.result.report.reason], ['full', '--fresh']);
  assert.deepEqual(specsOf(store), [A, B]);
  w.failing.add(A);
  const { result } = await check(w, store, { fresh: true });
  assert.deepEqual(result.failed, [A]);
  assert.match(result.report.reason, /^--fresh \(the kept record of be\/src\/a\.service\.spec\.ts said otherwise and is removed\)$/u);
  assert.deepEqual(specsOf(store), [B]);
  w.failing.clear();
  w.loads = { [B]: ['src/other.json'] };
  await check(w, store, { fresh: true });
  assert.deepEqual(kept(store).map((record) => record.reads.files), [[], ['be/src/other.json']], 'what the spec reads now, not what it read then');
});

test('a killed run keeps what it judged: the next one runs only the rest', async () => {
  const w = world(), store = newStore(), root = tempDir();
  writeFiles(root, w.files);
  writeLock(root, {});
  const jest = fakeJest(w);
  const session = { ...createFakeSession({ files: w.files }), root };
  // One spec has reported and was drained; then the run ends without a word.
  jest.run = async (specs, dir) => {
    void fakeJest({ ...w, ran: [], diesAfter: 1 }).run(specs, dir);
    await new Promise((done) => setTimeout(done, 60));
    throw new Error('killed');
  };
  await assert.rejects(runTestFamily({ session, jest, side: 'be', merge: fakeMerge(), judge, store, drainMs: 5 }), /killed/u);
  assert.deepEqual(specsOf(store), [A]);
  assert.equal((await check(w, store, { root })).result.ok, true);
  assert.deepEqual(w.ran, [[B]]);
});

test('a runner that dies of its heap is one failure of the run: the specs it never reached are not failed specs, a spec that reported failing still is, and nothing is judged', async () => {
  const store = newStore();
  const died = await check({ ...world(), diesAfter: 1 }, store);
  assert.equal(died.result.ok, false);
  assert.deepEqual(died.result.failed, [], 'the unreached spec is no failed spec');
  assert.deepEqual(died.result.died, { line: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', unreported: 1 });
  assert.equal(died.result.threshold, undefined, 'a short total is never judged');
  assert.deepEqual(specsOf(store), [A], 'the spec that reported keeps its record');
  assert.equal(died.result.report.newFindings, 1);
  const failing = await check({ ...world(), diesAfter: 1, failing: new Set([A]) }, newStore());
  assert.deepEqual(failing.result.failed, [A], 'a spec that reported its failure stays a failed spec');
  assert.equal(failing.result.died?.unreported, 1);
  const alive = await check({ ...world(), failing: new Set([B]) }, newStore());
  assert.equal(alive.result.died, undefined, 'a failing spec with a live runner is no death');
  assert.deepEqual(alive.result.failed, [B]);
});

test('runnerDeath names the heap line or an abort exit, and nothing when every spec reported or the specs failed on their own', () => {
  const heap = 'PASS x\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n';
  assert.equal(runnerDeath({ status: 134, output: heap }, 3), 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory');
  assert.equal(runnerDeath({ status: 134, output: heap }, 0), undefined, 'every spec reported: the run judged them all');
  assert.equal(runnerDeath({ status: 1, output: 'FAIL a\n' }, 2), undefined);
  assert.equal(runnerDeath({ status: 1, output: 'worker exited with code 137 (SIGKILL)\n' }, 2), 'worker exited with code 137 (SIGKILL)');
});

test('a spec whose reads cannot be named counts and keeps nothing: it runs every time', async () => {
  for (const [loads, why] of [[['!child:process'], 'process: 1'], [['!list:src'], 'directory listing: 1']] as const) {
    const w = world(), store = newStore();
    w.loads = { [A]: [...loads] };
    const { result } = await check(w, store);
    assert.equal(result.ok, true);
    assert.equal(result.report.reason, `against the records of this computer (1 spec leaves no record: ${why})`);
    assert.deepEqual(specsOf(store), [B]);
    await check(w, store);
    assert.deepEqual(w.ran, [[A]]);
  }
  const w = { ...world(), unnoted: true }, store = newStore();
  assert.match((await check(w, store)).result.report.reason, /2 specs leave no record: unobserved reads: 2/u);
  assert.deepEqual(specsOf(store), []);
});

test('CI reads and writes no record, nor does a run over code the lockfile does not name', async (t) => {
  const root = tempDir(), home = tempDir(), env = { STARCI_CACHE_HOME: home };
  writeLock(root, { 'node_modules/@starci/heroicons': '1.0.0' });
  writeFiles(root, { 'node_modules/@starci/heroicons/package.json': '{"name":"@starci/heroicons","version":"1.0.0"}' });
  execFileSync('git', ['init', '-q'], { cwd: root });
  assert.equal(typeof specStoreOf(root, env), 'object');
  for (const ci of [{ CI: 'true' }, { CI: '1' }, { GITHUB_ACTIONS: 'true' }]) assert.equal(specStoreOf(root, { ...env, ...ci }), 'CI runs every spec');
  const w = world();
  w.lock = { 'node_modules/@starci/heroicons': '1.0.0' };
  const { result } = await check(w, 'CI runs every spec', { root });
  assert.deepEqual([w.ran, result.ok, result.report.mode, result.report.reason], [[[A, B]], true, 'full', 'CI runs every spec']);
  assert.deepEqual(fs.readdirSync(home), []);

  writeFiles(root, { 'node_modules/@starci/copied/package.json': '{"name":"@starci/copied","version":"1.0.0"}' });
  assert.equal(foreignPackage(root), 'node_modules/@starci/copied was copied into the install');
  writeFiles(root, { 'node_modules/@starci/copied/package.json': '{"name":"@starci/copied","version":"1.0.0","starciSource":"digest"}' });
  assert.equal(foreignPackage(root), null);
  const beside = tempDir();
  try { fs.symlinkSync(beside, path.join(root, 'node_modules', 'linked'), 'junction'); } catch { t.diagnostic('this host makes no links'); return; }
  assert.match(String(specStoreOf(root, env)), /^nothing is kept: node_modules\/linked is a link to /u);
  fs.rmSync(path.join(root, 'node_modules', 'linked'));
  fs.mkdirSync(path.join(root, 'packages', 'own'), { recursive: true });
  fs.symlinkSync(path.join(root, 'packages', 'own'), path.join(root, 'node_modules', 'own'), 'junction');
  assert.equal(foreignPackage(root), null, 'a workspace of the app is the app\'s own code');
});

test('the integration, e2e and contract projects are never the cache\'s, and a shard records nothing', async () => {
  assert.deepEqual([...ALWAYS_FULL_PROJECTS], ['integration', 'e2e', 'contract']);
  assert.deepEqual(shardArgs(2, 5), { args: ['--shard=2/5', '--coverage', '--ci', '--selectProjects', 'unit'], env: { STARCI_COVERAGE_SHARD: '1' } });
  assert.throws(() => shardArgs(0, 3), /--shard needs/u);
  assert.throws(() => shardArgs(4, 3), /--shard needs/u);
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
