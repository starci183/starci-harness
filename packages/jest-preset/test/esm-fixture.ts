import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

/** The helpers the ESM-only dependency specs share: a scratch workspace, the patterns the preset renders for it, and a real jest run over it. */
const require = createRequire(import.meta.url);
const preset: typeof import('../src/index.ts') = require('../dist/index.js');
const jestBin = require.resolve('jest/bin/jest');
const presetIndex = require.resolve('../dist/index.js');
const tsJestPreset = require.resolve('ts-jest/jest-preset.js');
const tsJestTransformer = require.resolve('ts-jest');
export const SCOPE = { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 0, branches: 0, functions: 0, statements: 0 } };
/** The root of this repository (the harness): `packages/<name>` holds every `@starci` package. */
export const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');

export type Files = Record<string, string | Record<string, unknown>>;

/** A workspace in a scratch folder: `be/` is the back end (the cwd of a jest run), the folder above it the workspace root. Files are written relative to the workspace. */
export function workspace(t: TestContext, files: Files): { root: string; be: string } {
  const parent = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'starci-esm-detect-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), parent);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });
  fs.mkdirSync(path.join(root, 'be', 'apps'), { recursive: true });
  write(root, files);
  return { root, be: path.join(root, 'be') };
}

/** Writes `files` (relative path to text, or to an object written as JSON) under `root`. */
export function write(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
}

/** The `package.json` of an installed package, written into `<folder>/node_modules/<name>`. */
export const pkg = (folder: string, name: string, fields: Record<string, unknown>): Files => ({ [`${folder}/node_modules/${name}/package.json`]: { name, version: '1.0.0', ...fields } });

/** The unit project of the config read from `cwd`: its transform pattern and ignore pattern. */
export function patterns(cwd: string): { transform: string; ignore: string } {
  const before = process.cwd();
  process.chdir(cwd);
  try {
    const project = preset.starciJestConfig({ coverage: SCOPE }).projects.find((candidate) => candidate.displayName === 'unit');
    assert.ok(project);
    const transform = Object.keys(project.transform ?? {}).find((key) => key.includes('node_modules'));
    assert.ok(transform);
    return { transform, ignore: project.transformIgnorePatterns?.[0] ?? '' };
  } finally {
    process.chdir(before);
  }
}

/** Whether jest compiles `file` under the config read from `cwd`: the transform matches it and the ignore pattern does not skip it. */
export function compiles(cwd: string): (file: string) => boolean {
  const { transform, ignore } = patterns(cwd);
  return (file) => new RegExp(transform).test(file) && !new RegExp(ignore).test(file);
}

/** The module ids a suite requires, each in a test of its own, run by jest itself under the generated preset (never Node's `require`, which loads ESM since Node 22.12). */
export function jestLoad(root: string, modules: string[]): { status: number | null; output: string } {
  const be = path.join(root, 'be');
  write(be, {
    'package.json': { name: 'esm-load-fixture', private: true },
    'tsconfig.json': { compilerOptions: { target: 'ES2022', module: 'commonjs', strict: true, esModuleInterop: true, isolatedModules: true, allowJs: true } },
    'node_modules/tslib/package.json': { name: 'tslib', version: '2.8.1', main: './index.js' },
    'node_modules/tslib/index.js': `module.exports = require(${JSON.stringify(require.resolve('tslib'))})\n`,
    'src/modules/domain/load/load.service.ts': 'export const loaded = true\n',
    'src/modules/domain/load/load.service.spec.ts': [
      'import { loaded } from "./load.service"',
      'test("the service is loaded", () => { expect(loaded).toBe(true) })',
      ...modules.map((id) => `test(${JSON.stringify(`requires ${id}`)}, () => { expect(() => require(${JSON.stringify(id)})).not.toThrow() })`),
      '',
    ].join('\n'),
    'jest.config.cjs': `const config = require(${JSON.stringify(presetIndex)}).starciJestConfig({ coverage: ${JSON.stringify(SCOPE)} })
const defaults = require(${JSON.stringify(tsJestPreset)}).transform
for (const project of config.projects) {
    project.preset = ${JSON.stringify(path.dirname(tsJestPreset))}
    project.transform = Object.fromEntries(Object.entries({ ...project.transform, ...defaults, ...project.transform }).map(([pattern, entry]) => [
        pattern, Array.isArray(entry) && entry[0] === "ts-jest" ? [${JSON.stringify(tsJestTransformer)}, ...entry.slice(1)] : entry,
    ]))
}
module.exports = config
`,
  });
  const result = spawnSync(process.execPath, [jestBin, '--selectProjects', 'unit', '--ci', '--runInBand', '--cacheDirectory', path.join(be, '.jest-cache')], { cwd: be, encoding: 'utf8', timeout: 300_000 });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}
