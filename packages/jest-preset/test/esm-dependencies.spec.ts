import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPOSITORY, compiles, jestLoad, pkg, workspace } from './esm-fixture.ts';
import type { Files } from './esm-fixture.ts';

const ESM_SOURCE = 'export const answer = 42;\nexport default function greet() { return "hello"; }\n';
/** An ESM-only package: its manifest shape and one entry file written as ECMAScript modules. */
const esmPackage = (folder: string, name: string, fields: Record<string, unknown>, entry = 'index.js'): Files => ({ ...pkg(folder, name, { version: '1.0.0', ...fields }), [`${folder}/node_modules/${name}/${entry}`]: ESM_SOURCE });

test('a unit suite that imports ESM-only dependencies passes: a hoisted one, a scoped one, one nested under a CommonJS dependency, an .mjs one and one in the workspace root', (t) => {
  const { root } = workspace(t, {
    ...esmPackage('be', '@starci/never-listed', { type: 'module', main: './index.js', exports: './index.js' }),
    ...esmPackage('be', '@kubernetes/client-node', { type: 'module', main: 'dist/index.js' }, 'dist/index.js'),
    ...esmPackage('be', 'openid-client', { type: 'module', main: './index.js', exports: { '.': { types: './index.d.ts', default: './index.js' } } }),
    ...esmPackage('be/node_modules/dep', 'mjs-pkg', { main: './index.mjs' }, 'index.mjs'),
    ...esmPackage('be/node_modules/dep', 'nested-esm', { type: 'module', main: './index.js' }),
    ...esmPackage('.', 'workspace-esm', { type: 'module', main: './index.js' }),
    ...pkg('be', 'dep', { main: './index.js' }),
    'be/node_modules/dep/index.js': 'exports.dep = 1;\n',
    ...pkg('be', '@starci/plain-cjs', {}),
    'be/node_modules/@starci/plain-cjs/index.js': 'exports.answer = 42;\n',
  });
  const result = jestLoad(root, ['@starci/never-listed', '@kubernetes/client-node', 'openid-client', 'dep/node_modules/mjs-pkg/index.mjs', 'dep/node_modules/nested-esm', 'workspace-esm', '@starci/plain-cjs']);
  assert.doesNotMatch(result.output, /Unexpected token 'export'/);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /8 passed/);
});

test("a CommonJS consumer gains no import conditions for a broken require", (t) => {
  const { root } = workspace(t, {
    ...pkg("be", "consumer", { type: "commonjs", main: "./index.js" }),
    "be/node_modules/consumer/index.js": 'require("only-import")\n',
    ...esmPackage("be", "only-import", { type: "module", exports: { import: "./index.js" } }),
  })
  const result = jestLoad(root, ["consumer"])
  assert.notEqual(result.status, 0)
  assert.match(result.output, /Cannot find module 'only-import'/u)
})
test("a transpiled dependency can load an import-only Node export without changing dual entry points", (t) => {
  const { root } = workspace(t, {
    ...pkg("be", "consumer", { type: "module", main: "./index.js" }),
    "be/node_modules/consumer/index.js": 'import { answer } from "only-import"; import dual from "dual"; if (answer !== 42 || dual !== 9) throw new Error("wrong condition");\n',
    ...esmPackage("be", "only-import", { type: "module", exports: { node: { import: "./index.js" }, default: { import: "./browser.js" } } }),
    ...pkg("be", "dual", { exports: { import: "./import.js", require: "./index.cjs" } }),
    "be/node_modules/dual/index.cjs": "module.exports = 9\n",
    "be/node_modules/dual/import.js": 'throw new Error("unexpected import")\n',
  })
  const result = jestLoad(root, ["consumer"])
  assert.equal(result.status, 0, result.output)
})
test('an ESM-only dependency the detector cannot see (no signal in its package.json) fails the suite that imports it: the jest run is a real check', (t) => {
  const { root } = workspace(t, esmPackage('be', 'hidden-esm', { main: './index.js' }));
  const result = jestLoad(root, ['hidden-esm']);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Unexpected token 'export'/);
});

test('every ESM-only @starci package of this repository is loadable through jest once installed (the publish check of an ESM-only package)', (t) => {
  // a back end's unit suite imports the back-end packages: those the pins do not mark as front-end, and none of the lint, style and config tooling
  const pins = fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8');
  const frontEnd = new Set([...pins.matchAll(/^\s*'@starci\/([a-z0-9-]+)':\s*\{[^}]*side: fe/gm)].map((match) => match[1]));
  const files: Files = {};
  const ids: string[] = [];
  for (const folder of fs.readdirSync(path.join(REPOSITORY, 'packages'))) {
    const manifest = path.join(REPOSITORY, 'packages', folder, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    const fields = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { name: string; private?: boolean; type?: string; main?: string; exports?: Record<string, unknown> };
    if (frontEnd.has(folder) || /^(eslint|stylelint|prettier|tsconfig)/.test(folder) || fields.private === true || fields.type !== 'module' || !fields.name.startsWith('@starci/') || fields.name === '@starci/jest-preset') continue;
    // a subpath is loaded when every runtime file it names is a .js file: a stub of each is written the way the package builds it, ESM, or CommonJS under a dist/cjs folder with its own package.json
    for (const [subpath, value] of Object.entries(fields.exports ?? { '.': fields.main ?? './index.js' })) {
      const targets = [...JSON.stringify(value).matchAll(/"(\.\/[^"*]+)"/g)].map((match) => match[1] as string).filter((target) => !/\.d\.[cm]?ts$/.test(target));
      if (targets.length === 0 || targets.some((target) => !target.endsWith('.js'))) continue;
      for (const target of targets) {
        const cjs = target.includes('/cjs/');
        files[`be/node_modules/${fields.name}/${target.slice(2)}`] = cjs ? 'exports.answer = 42;\n' : ESM_SOURCE;
        if (cjs) files[`be/node_modules/${fields.name}/${path.posix.dirname(target.slice(2))}/package.json`] = { type: 'commonjs' };
      }
      ids.push(`${fields.name}${subpath.slice(1)}`);
    }
    Object.assign(files, pkg('be', fields.name, fields as Record<string, unknown>));
  }
  assert.ok(ids.includes('@starci/bus') && ids.includes('@starci/common'), 'the packages are read');
  const { root } = workspace(t, files);
  const result = jestLoad(root, ids);
  assert.doesNotMatch(result.output, /Unexpected token 'export'/, 'an ESM-only @starci package is not detected');
  assert.equal(result.status, 0, result.output);
  assert.ok(compiles(path.join(root, 'be'))('/a/node_modules/@starci/bus/dist/index.js'));
});

test('drift the manifest cannot show fails the jest run: a require entry under a CommonJS-marked dist/cjs whose file is really ESM (what check esm-dist catches at publish)', (t) => {
  const { root } = workspace(t, {
    ...pkg('be', 'drifted', { type: 'module', exports: { '.': { import: './dist/esm/index.js', require: './dist/cjs/index.js' } } }),
    'be/node_modules/drifted/dist/cjs/package.json': { type: 'commonjs' },
    'be/node_modules/drifted/dist/cjs/index.js': ESM_SOURCE,
    'be/node_modules/drifted/dist/esm/index.js': ESM_SOURCE,
  });
  const result = jestLoad(root, ['drifted']);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Unexpected token 'export'/);
});
