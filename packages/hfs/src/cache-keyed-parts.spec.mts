// A part of the fingerprint that a gate's own key holds voids nothing of that gate: the key moves where the change reaches, and only there. Every case below goes
// through the real fingerprint and the session's `decide`, and each gate has one change that must turn a file red with the records in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import prettier from 'prettier';
import { computeFingerprint, familiesOfPart } from '../cache/fingerprint.mjs';
import { createDiskSession } from '../cache/session.mjs';
import { silentProgress } from '../cache/progress.mjs';
import { runTypesFamily } from '../cache/types-family.mjs';
import { runFormatFamily } from '../cache/format-family.mjs';
import { jestSettingsHash } from '../cache/test-family.mjs';
import type { Prettier } from '../managed/format.mjs';
import type { FamilyId } from '../cache/types.mjs';

const TSC = path.join(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
const STARCI = ['hfs', 'tsconfig', 'prettier-config', 'jest-preset', 'test-world'];
const MANIFEST = { name: 'be', scripts: { test: 'jest', start: 'node main.js' } };

function put(root: string, file: string, text: string): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

const installed = (name: string, content: string): string => json({ name: `@starci/${name}`, version: `1.0.0-${content}`, starciSource: `source ${content}` });
const lock = (tools: Record<string, string> = {}): string => json({ lockfileVersion: 3, packages: {
  '': { name: 'demo' },
  ...Object.fromEntries(STARCI.map((name) => [`node_modules/@starci/${name}`, { version: '1.0.0', integrity: `sha512-${name}` }])),
  ...Object.fromEntries(Object.entries({ prettier: '3.9.6', jest: '30.0.0', ...tools }).map(([name, version]) => [`node_modules/${name}`, { version, integrity: `sha512-${version}` }])),
} });

const TRACKED = ['package.json', 'package-lock.json', 'tsconfig.base.json', 'be/package.json', 'be/tsconfig.json', 'be/jest.config.js', 'fe/jest.config.js', 'be/src/a.ts', '.prettierrc', '.editorconfig'];

function app(t: { after(fn: () => void): void }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keyed-parts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  put(root, 'package.json', json({ name: 'demo' }));
  put(root, 'package-lock.json', lock());
  for (const name of STARCI) put(root, `node_modules/@starci/${name}/package.json`, installed(name, 'one'));
  put(root, 'node_modules/@starci/prettier-config/index.json', json({ singleQuote: true }));
  put(root, 'tsconfig.base.json', json({ compilerOptions: { strict: true, types: [], skipLibCheck: true } }));
  put(root, 'be/package.json', json(MANIFEST));
  put(root, 'be/tsconfig.json', json({ extends: '../tsconfig.base.json', include: ['src'] }));
  put(root, 'be/jest.config.js', 'module.exports = {};\n');
  put(root, 'fe/jest.config.js', 'module.exports = {};\n');
  put(root, 'be/src/a.ts', "export const a = (): string => { const unused = 1; return 'a'; };\n");
  put(root, '.prettierrc', '"@starci/prettier-config/index.json"\n');
  put(root, '.editorconfig', 'root = true\n');
  return root;
}

const FOLDERS = [['types', 'check/types'], ['format', 'check/format'], ['test', 'test-coverage/be']] as const;
const open = (root: string) => createDiskSession({ root, tracked: TRACKED, env: {}, progress: silentProgress, journalRoot: false, fingerprint: computeFingerprint({ root, tracked: TRACKED, hfsDir: path.join(root, 'node_modules', '@starci', 'hfs') }) });

/** A tree whose three gates hold records of the fingerprint as it is now. */
function judged(t: { after(fn: () => void): void }): string {
  const root = app(t);
  const session = open(root);
  for (const [, folder] of FOLDERS) session.replace(folder, [{ path: 'be/src/a.ts', step: 'x', hash: 'h', findings: [] }]);
  session.replace('lint/be', [{ path: 'src/a.ts', step: 'eslint', hash: 'h', findings: [] }]);
  session.flush();
  return root;
}

const modes = (root: string): Record<string, string> => {
  const session = open(root);
  return Object.fromEntries(['types', 'format', 'test'].map((family) => [family, session.decide(family as FamilyId).mode]));
};

const HELD: ReadonlyArray<readonly [string, string, string, ReadonlyArray<string>]> = [
  ['a raised @starci/tsconfig', 'node_modules/@starci/tsconfig/package.json', installed('tsconfig', 'two'), ['types', 'test']],
  ['a tsconfig file', 'tsconfig.base.json', json({ compilerOptions: { strict: false } }), ['types', 'test']],
  ['a raised @starci/prettier-config', 'node_modules/@starci/prettier-config/package.json', installed('prettier-config', 'two'), ['format']],
  ['a raised prettier', 'package-lock.json', lock({ prettier: '3.9.7' }), ['format']],
  ['the prettier config', '.prettierrc', '{"singleQuote":false}\n', ['format']],
  ['the editorconfig', '.editorconfig', 'root = true\n[*]\nindent_size = 4\n', ['format']],
  ['a raised jest preset', 'node_modules/@starci/jest-preset/package.json', installed('jest-preset', 'two'), ['test']],
  ['a raised test world', 'node_modules/@starci/test-world/package.json', installed('test-world', 'two'), ['test']],
  ['the jest config of the back end', 'be/jest.config.js', 'module.exports = { clearMocks: true };\n', ['test']],
  ['a script of a manifest', 'be/package.json', json({ ...MANIFEST, scripts: { test: 'jest --ci' } }), ['types', 'format', 'test']],
  ['the dependencies of a manifest, for format', 'be/package.json', json({ ...MANIFEST, dependencies: { x: '1.0.0' } }), ['format']],
];

for (const [name, file, text, families] of HELD) {
  test(`${name} voids nothing of ${families.join(', ')}`, (t) => {
    const root = judged(t);
    assert.deepEqual(modes(root), { types: 'diff', format: 'diff', test: 'diff' }, 'the records stand before the change');
    put(root, file, text);
    for (const family of families) assert.equal(modes(root)[family], 'diff', family);
  });
}

const VOIDED: ReadonlyArray<readonly [string, string, string, ReadonlyArray<string>]> = [
  ['the test runner', 'package-lock.json', lock({ jest: '30.1.0' }), ['test']],
  ['the dependencies of a manifest', 'be/package.json', json({ ...MANIFEST, dependencies: { x: '1.0.0' } }), ['types', 'test']],
  ['the type of a manifest', 'be/package.json', json({ ...MANIFEST, type: 'module' }), ['types', 'test']],
  ['a jest config outside the back end', 'fe/jest.config.js', 'module.exports = { clearMocks: true };\n', ['test']],
];

for (const [name, file, text, families] of VOIDED) {
  test(`${name} still voids ${families.join(', ')}`, (t) => {
    const root = judged(t);
    put(root, file, text);
    for (const family of families) assert.equal(modes(root)[family], 'full', family);
  });
}

test('a script of a manifest voids no lint record, whose side record holds it, and no program, spec or formatted file', (t) => {
  const root = judged(t);
  put(root, 'be/package.json', json({ ...MANIFEST, scripts: { test: 'jest --ci' } }));
  // what the lint judges again for it: check-cache-lint-door.spec.mts
  assert.equal(open(root).decide('lint', 'be').mode, 'diff');
  assert.deepEqual(familiesOfPart('scripts:be/package.json'), ['sonar']);
});

test('types: a setting of an extended config that makes a file red is found with the records in place', async (t) => {
  const root = judged(t);
  const run = (_program: unknown, buildInfo: string) => {
    const out = spawnSync(process.execPath, [TSC, '-p', 'be/tsconfig.json', '--noEmit', '--incremental', '--tsBuildInfoFile', buildInfo, '--pretty', 'false', '--listFiles'], { cwd: root, encoding: 'utf8' });
    const lines = out.stdout.split(/\r?\n/u).filter(Boolean);
    return { status: out.status ?? 1, output: lines.filter((line) => !path.isAbsolute(line)).join('\n'), files: lines.filter((line) => path.isAbsolute(line) && line.includes(path.basename(root))) };
  };
  const judge = async () => {
    const session = open(root);
    const result = await runTypesFamily({ session, programs: [{ name: 'be', tsconfig: 'be/tsconfig.json', reads: ['be'] }], run, toolCacheDir: path.join(root, '.tools'), judge: () => 'judge' });
    session.flush();
    return result;
  };
  assert.deepEqual((await judge()).findings, []);
  const same = await judge();
  assert.deepEqual([same.report.checked, same.report.reused], [0, 1]);
  put(root, 'tsconfig.base.json', json({ compilerOptions: { strict: true, types: [], skipLibCheck: true, noUnusedLocals: true } }));
  assert.equal(open(root).decide('types').mode, 'diff');
  const after = await judge();
  assert.equal(after.findings.length, 1, JSON.stringify(after.findings));
});

test('format: a changed option of the config that makes a file unformatted is found with the records in place', async (t) => {
  const root = judged(t);
  const judge = async () => {
    const session = open(root);
    assert.equal(session.decide('format').mode, 'diff');
    const result = await runFormatFamily(session, { files: ['be/src/a.ts'], prettier: prettier as unknown as Prettier, judge: () => 'judge' });
    session.flush();
    return result;
  };
  put(root, 'be/src/a.ts', "export const a = 'a';\n");
  assert.deepEqual((await judge()).findings, []);
  // Prettier keeps a shared config module for the life of a process, so the option is changed in the file of the app.
  put(root, '.prettierrc', '{"singleQuote":false}\n');
  await prettier.clearConfigCache();
  assert.equal((await judge()).findings.length, 1);
});

test('test: what a tsconfig includes is in the digest every spec key holds, as its compiler options are', (t) => {
  const root = app(t);
  const config = { rootDir: path.join(root, 'be'), transform: [] } as unknown as Parameters<typeof jestSettingsHash>[0][number];
  const digest = (): string => jestSettingsHash([config], {}, root, () => 'judge');
  const first = digest();
  assert.equal(digest(), first);
  put(root, 'be/tsconfig.json', json({ extends: '../tsconfig.base.json', include: ['src', 'types'] }));
  const included = digest();
  assert.notEqual(included, first, 'a global declaration a spec is typed with is chosen by include');
  put(root, 'tsconfig.base.json', json({ compilerOptions: { strict: false } }));
  assert.notEqual(digest(), included);
});
