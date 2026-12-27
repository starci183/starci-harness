// What a unit run is configured with, by content (jestSettingsHash): the digest every spec's key holds moves with anything that decides what a run does and with
// nothing else, so no version, no worker count and no random seed is in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configFiles, jestSettingsHash } from '../cache/test-family.mjs';

function write(root: string, file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), typeof value === 'string' ? value : JSON.stringify(value));
}

/** An app with a shared tsconfig and a preset installed, at the versions and contents given. */
function app({ preset = '1.0.0', content = 'preset', shared = '1.0.0', options = {} as Record<string, unknown>, transformer = 'module.exports = 1\n' } = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jest-settings-'));
  write(root, 'package-lock.json', { lockfileVersion: 3, packages: { '': { name: 'demo' }, 'node_modules/@starci/jest-preset': { version: preset, integrity: `sha512-${preset}` } } });
  write(root, 'node_modules/@starci/jest-preset/package.json', { name: '@starci/jest-preset', version: preset, starciSource: `source ${preset}`, starciContent: content });
  write(root, 'node_modules/@starci/tsconfig/package.json', { name: '@starci/tsconfig', version: shared });
  write(root, 'node_modules/@starci/tsconfig/be.json', { compilerOptions: { experimentalDecorators: true, ...options } });
  write(root, 'be/tsconfig.json', { extends: '@starci/tsconfig/be.json' });
  write(root, 'be/jest-transform.js', transformer);
  return root;
}

const configOf = (root: string, more: Record<string, unknown> = {}) => ({
  rootDir: path.join(root, 'be'),
  transform: [['^.+\\.ts$', path.join(root, 'node_modules', 'ts-jest', 'index.js'), { diagnostics: false }], ['^.+\\.txt$', path.join(root, 'be', 'jest-transform.js'), {}]],
  ...more,
}) as unknown as Parameters<typeof jestSettingsHash>[0][number];

const digest = (root: string, run: Record<string, unknown> = {}, more: Record<string, unknown> = {}): string => jestSettingsHash([configOf(root, more)], run, root);

test('raised packages that ship and resolve to the same leave the digest, and so does what only says how a run is shown or how wide it goes', () => {
  const base = digest(app());
  assert.equal(digest(app({ preset: '1.0.1', shared: '1.0.1' })), base);
  assert.equal(digest(app(), { seed: 42, maxWorkers: 3, verbose: true }), base);
});

test('the preset\'s content, a compiler option from any file of the chain, a file of the app the config names and a run setting each move it', () => {
  const base = digest(app());
  assert.notEqual(digest(app({ content: 'other' })), base);
  assert.notEqual(digest(app({ options: { emitDecoratorMetadata: true } })), base);
  assert.notEqual(digest(app({ transformer: 'module.exports = 2\n' })), base);
  assert.notEqual(digest(app(), { collectCoverageFrom: ['src/**'] }), base);
  assert.notEqual(digest(app(), {}, { testEnvironment: 'jsdom' }), base);
});

test('a declarative Jest config ignores comments but preserves executable inputs', () => {
  const root = app();
  const file = 'be/jest.config.js';
  const base = 'module.exports = require("@starci/jest-preset").starciJestConfig({ coverage: { roots: ["src/"] } })\n';
  const key = (text: string): string => { write(root, file, text); return digest(root); };
  const plain = key(base);
  assert.equal(key(base + '// annotation\n'), plain);
  assert.notEqual(key('/** @jest-config-loader ts-node */\n' + base), plain);
  assert.notEqual(key(base.replace('src/', 'other/')), plain);
  assert.notEqual(key(base + 'process.env.FLAG = "1"\n'), plain);
  const read = 'process.env.FLAG = require("node:fs").readFileSync(__filename, "utf8")\n' + base;
  assert.notEqual(key(read), key(read + '// annotation\n'));
  for (const setting of ['process.env.FLAG', 'read()', '...value', '() => 1']) {
    const dynamic = base.replace('"src/"', setting);
    assert.notEqual(key(dynamic), key(dynamic + '// annotation\n'));
  }
  write(root, file, base);
  const asInput = { setupFiles: [path.join(root, file)] };
  const imported = digest(root, {}, asInput);
  write(root, file, base + '// annotation\n');
  assert.notEqual(digest(root, {}, asInput), imported);
});

test('the text of the config file itself moves it: what a config does while it is loaded is in no resolved value', () => {
  const root = app();
  write(root, 'be/jest.config.js', 'module.exports = {}\n');
  const base = digest(root);
  write(root, 'be/jest.config.js', "process.env.TZ = 'UTC'\nmodule.exports = {}\n");
  assert.notEqual(digest(root), base);
});

test('the files of the app a config names are the repository\'s own, never an installed package\'s', () => {
  const root = app();
  assert.deepEqual(configFiles(configOf(root), root).map((file) => path.relative(root, file).split(path.sep).join('/')), ['be/jest-transform.js']);
});

test('the code of hfs that judges the specs is in the digest: moved code moves it, and code nobody can read gives a digest no record holds', () => {
  const root = app();
  const with_ = (judge: string | null): string => jestSettingsHash([configOf(root)], {}, root, () => judge);
  assert.equal(with_('one'), with_('one'));
  assert.notEqual(with_('one'), with_('two'));
  assert.notEqual(with_(null), with_(null));
});
