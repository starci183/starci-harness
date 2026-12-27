// The build info of a program (cache/build-info.mts), with the real TypeScript: every case below is one where `tsc --incremental` alone keeps a green a run from
// nothing turns red, or one where the build info must survive so a change re-checks only what moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adoptBuildInfo, prepareBuildInfo, programSettings, sealBuildInfo, shareBuildInfo } from '../cache/build-info.mjs';

const TSC = path.join(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
type Files = Record<string, string | null>;

const json = (value: unknown): string => JSON.stringify(value);
const config = (compilerOptions: Record<string, unknown> = {}): string => json({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'es2022', types: [], skipLibCheck: true, ...compilerOptions }, include: ['src'] });

function put(root: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(root, file);
    if (text === null) { fs.rmSync(at, { force: true, recursive: true }); continue; }
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
}

const app = (files: Files): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-'));
  put(root, files);
  return root;
};

const tsc = (root: string, info: string): { red: boolean; output: string } => {
  const run = spawnSync(process.execPath, [TSC, '-p', 'tsconfig.json', '--noEmit', '--incremental', '--tsBuildInfoFile', info, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
  return { red: run.status !== 0, output: `${run.stdout}${run.stderr}` };
};
const settingsOf = (root: string) => programSettings(root, path.join(root, 'tsconfig.json'), () => true);
/** One run the way the types family makes it. */
function judge(root: string, info: string, fresh = false) {
  const settings = settingsOf(root);
  assert.ok(settings !== null);
  const kept = prepareBuildInfo(info, settings, fresh);
  const result = tsc(root, info);
  sealBuildInfo(info, settings);
  return { ...result, kept };
}

/** Each pair: a tree that is green, and a change after which a run from nothing is red. */
const HOLES: ReadonlyArray<readonly [string, Files, Files]> = [
  ['module changed', { 'tsconfig.json': config(), 'src/a.ts': 'export const x = import.meta.url;\n' }, { 'tsconfig.json': config({ module: 'commonjs', moduleResolution: 'node10' }) }],
  ['moduleDetection changed', { 'tsconfig.json': config({ moduleDetection: 'force' }), 'src/a.ts': 'const x = 1;\n', 'src/b.ts': 'const x = 2;\n' }, { 'tsconfig.json': config({ moduleDetection: 'auto' }) }],
  ['isolatedModules turned on', { 'tsconfig.json': config(), 'src/a.ts': 'export type T = number;\n', 'src/b.ts': "export { T } from './a';\n" }, { 'tsconfig.json': config({ isolatedModules: true }) }],
  ['a declare global removed', { 'tsconfig.json': config(), 'src/g.ts': 'export {}; declare global { interface Window { z: number } }\n', 'src/a.ts': 'export const n: number = window.z;\n' }, { 'src/g.ts': 'export {};\n' }],
  ['a global script turned module', { 'tsconfig.json': config(), 'src/g.ts': 'interface GG { a: number }\n', 'src/b.ts': 'export declare const v: GG;\n', 'src/c.ts': "import { v } from './b'; export const n: number = v.a;\n" }, { 'src/g.ts': 'export interface GG { a: number }\n' }],
  ['the global types of a dependency turned module', { 'tsconfig.json': config({ types: ['g'] }), 'node_modules/@types/g/index.d.ts': 'declare const G: number;\n', 'src/a.ts': 'export const n: number = G;\n' }, { 'node_modules/@types/g/index.d.ts': 'export declare const G: number;\n' }],
];

for (const [name, before, after] of HOLES) {
  test(`${name}: the build info is not trusted and the run is red`, () => {
    const root = app(before);
    const info = path.join(root, 'out', 'p.tsbuildinfo');
    assert.equal(judge(root, info).red, false);
    put(root, after);
    assert.equal(tsc(root, path.join(root, 'out', 'fresh.tsbuildinfo')).red, true, 'the case is red from nothing');
    const again = judge(root, info);
    assert.equal(again.kept, 'none');
    assert.equal(again.red, true, again.output);
  });
}

test('an edited module and a changed dependency keep the build info, and the run finds what a run from nothing finds', () => {
  const root = app({ 'tsconfig.json': config(), 'node_modules/m/package.json': json({ name: 'm', types: 'i.d.ts' }), 'node_modules/m/i.d.ts': 'export declare const v: number;\n', 'src/a.ts': "import { v } from 'm'; export const n: number = v;\n", 'src/b.ts': 'export const b = 1;\n' });
  const info = path.join(root, 'out', 'p.tsbuildinfo');
  assert.equal(judge(root, info).red, false);
  put(root, { 'src/b.ts': 'export const b = 2;\n' });
  assert.deepEqual([judge(root, info).kept, judge(root, info).red], ['kept', false]);
  put(root, { 'node_modules/m/i.d.ts': 'export declare const v: string;\n' });
  const raised = judge(root, info);
  assert.deepEqual([raised.kept, raised.red], ['kept', true]);
});

test('--fresh, a lost guard and an unreadable build info each discard it', () => {
  const root = app({ 'tsconfig.json': config(), 'src/a.ts': 'export const a = 1;\n' });
  const info = path.join(root, 'out', 'p.tsbuildinfo');
  judge(root, info);
  assert.equal(judge(root, info, true).kept, 'none');
  fs.rmSync(`${info}.guard.json`);
  assert.equal(judge(root, info).kept, 'none');
  fs.writeFileSync(info, '{');
  assert.equal(judge(root, info).kept, 'none');
  assert.equal(judge(root, info).kept, 'kept');
});

test('a shared config that changes no setting leaves the settings, one that changes a setting does not', () => {
  const shared = (options: Record<string, unknown>, note: string): Files => ({ 'node_modules/@starci/tsconfig/package.json': json({ name: '@starci/tsconfig', version: note }), 'node_modules/@starci/tsconfig/base.json': json({ $schema: note, compilerOptions: { strict: true, ...options } }) });
  const root = app({ 'tsconfig.json': json({ extends: '@starci/tsconfig/base.json', include: ['src'] }), 'src/a.ts': 'export const a = 1;\n', ...shared({}, '1.0.0') });
  const first = settingsOf(root)?.digest;
  put(root, shared({}, '1.0.1'));
  assert.equal(settingsOf(root)?.digest, first);
  put(root, shared({ noUnusedLocals: true }, '1.0.2'));
  assert.notEqual(settingsOf(root)?.digest, first);
  const elsewhere = app({ 'tsconfig.json': json({ extends: '@starci/tsconfig/base.json', include: ['src'] }), 'src/a.ts': 'export const a = 1;\n', ...shared({}, '1.0.0') });
  assert.equal(settingsOf(elsewhere)?.digest, first, 'two checkouts of one tree say the same');
});

test('a new checkout takes over the build info of the same key: tsc judges nothing again, and a red edit there is still found', () => {
  const files: Files = { 'tsconfig.json': config(), 'src/a.ts': 'export const a: number = 1;\n', 'src/b.ts': "import { a } from './a'; export const b: number = a;\n" };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-shared-'));
  const one = app(files);
  const two = app(files);
  const infoOne = path.join(one, 'out', 'p.tsbuildinfo');
  const infoTwo = path.join(two, 'out', 'p.tsbuildinfo');
  judge(one, infoOne);
  shareBuildInfo({ folder, program: 'be', key: 'k', buildInfo: infoOne, appRoot: one });
  assert.equal(adoptBuildInfo({ folder, program: 'be', key: 'other', buildInfo: infoTwo, appRoot: two }), false);
  assert.equal(adoptBuildInfo({ folder, program: 'be', key: 'k', buildInfo: infoTwo, appRoot: two }), true);
  const taken = fs.readFileSync(infoTwo, 'utf8');
  assert.equal(taken.includes(path.basename(one)), false, 'no path of the first checkout is left');
  const warm = judge(two, infoTwo);
  assert.deepEqual([warm.kept, warm.red], ['kept', false]);
  put(two, { 'src/a.ts': "export const a: string = 's';\n" });
  const red = judge(two, infoTwo);
  assert.deepEqual([red.kept, red.red], ['kept', true]);
});

test('a linked install is part of the settings: a build info written over one folder of packages is never read over another', () => {
  const files = { 'tsconfig.json': config(), 'src/a.ts': 'export const x = 1;\n' };
  const install = app({ 'x/package.json': '{}' });
  const real = app({ ...files, 'node_modules/x/package.json': '{}' });
  const linked = app(files);
  fs.symlinkSync(install, path.join(linked, 'node_modules'), 'junction');
  assert.notEqual(settingsOf(linked)?.digest, settingsOf(real)?.digest);
});

test('TypeScript stands in the settings by the content of its install, never by its number', () => {
  const root = app({ 'tsconfig.json': config(), 'src/a.ts': 'export const x = 1;\n' });
  const from = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
  for (const part of ['package.json', 'lib']) fs.cpSync(path.join(from, part), path.join(root, 'node_modules', 'typescript', part), { recursive: true });
  const first = settingsOf(root)?.digest;
  // The same number, other code. A fresh checkout stands for the next process: one process reads an install once.
  const patched = app({ 'tsconfig.json': config(), 'src/a.ts': 'export const x = 1;\n' });
  fs.cpSync(path.join(root, 'node_modules'), path.join(patched, 'node_modules'), { recursive: true });
  assert.equal(settingsOf(patched)?.digest, first);
  const changed = app({ 'tsconfig.json': config(), 'src/a.ts': 'export const x = 1;\n' });
  fs.cpSync(path.join(root, 'node_modules'), path.join(changed, 'node_modules'), { recursive: true });
  fs.appendFileSync(path.join(changed, 'node_modules', 'typescript', 'lib', '_tsc.js'), '\n// patched\n');
  assert.notEqual(settingsOf(changed)?.digest, first);
});
