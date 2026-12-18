import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const jestBin = require.resolve('jest/bin/jest');
const presetIndex = require.resolve('../dist/index.js');
const tsJestPreset = require.resolve('ts-jest/jest-preset.js');
const tsJestTransformer = require.resolve('ts-jest');
const preset: typeof import('../src/index.ts') = require('../dist/index.js');
const SCOPE = { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 0, branches: 0, functions: 0, statements: 0 } };

/** The packages of the fixture's node_modules: [name, package.json fields, entry source]. Each ships ECMAScript modules in a `.js` file, the way the cluster clients do. */
const ESM_SOURCE = 'export const answer = 42;\nexport default function greet() { return "hello"; }\n';
const PACKAGES: ReadonlyArray<[string, Record<string, unknown>, string]> = [
  // the five packages the explicit list gained: the cluster clients and what they bring
  ['@starci/kubernetes', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  ['@starci/swarm', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  ['@kubernetes/client-node', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  ['openid-client', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  ['oauth4webapi', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  // an @starci package the list has never heard of: found from its own package.json
  ['@starci/never-listed', { type: 'module', exports: './index.js' }, ESM_SOURCE],
  // a CommonJS @starci package is left alone
  ['@starci/plain-cjs', {}, 'exports.answer = 42;\n'],
];

function fixture(t: TestContext): string {
  const parent = path.resolve(os.tmpdir());
  const app = fs.mkdtempSync(path.join(parent, 'starci-esm-deps-'));
  t.after(() => {
    const target = path.resolve(app);
    assert.equal(path.dirname(target), parent);
    assert.ok(path.basename(target).startsWith('starci-esm-deps-'));
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });
  const write = (relative: string, text: string): void => {
    const file = path.join(app, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  write('package.json', JSON.stringify({ name: 'esm-deps-fixture', private: true }));
  write('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'commonjs', strict: true, esModuleInterop: true, isolatedModules: true, allowJs: true } }));
  for (const [name, fields, source] of PACKAGES) {
    write(`node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', main: './index.js', ...fields }));
    write(`node_modules/${name}/index.js`, source);
  }
  // the unit project compiles with importHelpers, so the fixture resolves tslib the way a back end's install does
  write('node_modules/tslib/package.json', JSON.stringify({ name: 'tslib', version: '2.8.1', main: './index.js' }));
  write('node_modules/tslib/index.js', `module.exports = require(${JSON.stringify(require.resolve('tslib'))})\n`);
  // a spec the way a back end writes one: the unit project loads the ESM-only imports of the code under test
  write('src/modules/domain/cluster/cluster.service.ts', [
    'import * as kubernetes from "@starci/kubernetes"',
    'import * as swarm from "@starci/swarm"',
    'import * as client from "@kubernetes/client-node"',
    'import * as openid from "openid-client"',
    'import * as oauth from "oauth4webapi"',
    'import * as unlisted from "@starci/never-listed"',
    'export const answers = [kubernetes.answer, swarm.answer, client.answer, openid.answer, oauth.answer, unlisted.answer]',
    '',
  ].join('\n'));
  write('src/modules/domain/cluster/cluster.service.spec.ts', 'import { answers } from "./cluster.service"\ntest("loads every ESM-only dependency", () => { expect(answers).toEqual([42, 42, 42, 42, 42, 42]) })\n');
  write('jest.config.cjs', `const config = require(${JSON.stringify(presetIndex)}).starciJestConfig({ coverage: ${JSON.stringify(SCOPE)} })
const defaults = require(${JSON.stringify(tsJestPreset)}).transform
for (const project of config.projects) {
    project.preset = ${JSON.stringify(path.dirname(tsJestPreset))}
    project.transform = Object.fromEntries(Object.entries({ ...project.transform, ...defaults, ...project.transform }).map(([pattern, entry]) => [
        pattern, Array.isArray(entry) && entry[0] === "ts-jest" ? [${JSON.stringify(tsJestTransformer)}, ...entry.slice(1)] : entry,
    ]))
}
module.exports = config
`);
  fs.mkdirSync(path.join(app, 'apps'), { recursive: true });
  return app;
}

/** The pattern of a project's node_modules transform, as a matcher of file paths. */
function transformMatcher(root: string): (file: string) => boolean {
  const before = process.cwd();
  process.chdir(root);
  try {
    const project = preset.starciJestConfig({ coverage: SCOPE }).projects.find((candidate) => candidate.displayName === 'unit');
    assert.ok(project);
    const key = Object.keys(project.transform ?? {}).find((candidate) => candidate.includes('node_modules'));
    assert.ok(key, 'the unit project transforms ESM-only dependencies');
    const ignore = new RegExp(project.transformIgnorePatterns?.[0] ?? '');
    const pattern = new RegExp(key);
    // a file is compiled when the transform matches it and the ignore pattern does not skip it
    return (file) => pattern.test(file) && !ignore.test(file);
  } finally {
    process.chdir(before);
  }
}

test('the five ESM-only dependencies the cluster clients bring are on the explicit list', (t) => {
  const compiled = transformMatcher(fixture(t));
  for (const name of ['@starci/kubernetes', '@starci/swarm', '@kubernetes/client-node', 'openid-client', 'oauth4webapi']) {
    assert.equal(compiled(`/app/node_modules/${name}/dist/index.js`), true, name);
    assert.equal(compiled(`C:\\app\\node_modules\\${name.replace('/', '\\')}\\dist\\index.js`), true, `${name} on Windows`);
  }
});

test('an installed @starci package that declares "type": "module" is compiled without an entry on the list; a CommonJS one is not', (t) => {
  const compiled = transformMatcher(fixture(t));
  assert.equal(compiled('/app/node_modules/@starci/never-listed/dist/index.js'), true);
  assert.equal(compiled('/app/node_modules/@starci/plain-cjs/dist/index.js'), false);
  assert.equal(compiled('/app/node_modules/@starci/not-installed/dist/index.js'), false);
  assert.equal(compiled('/app/node_modules/left-pad/index.js'), false);
});

test('a unit suite that imports every ESM-only dependency passes', (t) => {
  const app = fixture(t);
  const result = spawnSync(process.execPath, [jestBin, '--selectProjects', 'unit', '--ci', '--runInBand', '--cacheDirectory', path.join(app, '.jest-cache')], { cwd: app, encoding: 'utf8', timeout: 300_000 });
  const output = `${result.stdout}\n${result.stderr}`;
  assert.doesNotMatch(output, /Unexpected token 'export'/);
  assert.equal(result.status, 0, output);
  assert.match(output, /1 passed/);
});

test('every ESM-only back-end @starci package of this repository is transformable once installed (the check that would have caught @starci/kubernetes and @starci/swarm)', (t) => {
  const repository = path.resolve(import.meta.dirname, '..', '..', '..');
  const pins = fs.readFileSync(path.join(repository, 'contexts', 'stack', 'pins.yaml'), 'utf8');
  const names = [...pins.matchAll(/^\s*'@starci\/([a-z0-9-]+)':\s*\{[^}]*side: be[^}]*install: registry/gm)].map((match) => match[1] as string);
  assert.ok(names.includes('swarm') && names.includes('jest-preset'), 'the pins are read');
  const app = fixture(t);
  const installed: string[] = [];
  for (const name of names) {
    const manifest = path.join(repository, 'packages', name, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    const fields = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { type?: string };
    if (fields.type !== 'module') continue;
    fs.mkdirSync(path.join(app, 'node_modules', '@starci', name), { recursive: true });
    fs.copyFileSync(manifest, path.join(app, 'node_modules', '@starci', name, 'package.json'));
    installed.push(name);
  }
  assert.ok(installed.includes('swarm'), 'swarm is an ESM-only back-end package');
  const compiled = transformMatcher(app);
  for (const name of installed) assert.equal(compiled(`/app/node_modules/@starci/${name}/dist/index.js`), true, `@starci/${name} is compiled for a Jest back end`);
});
