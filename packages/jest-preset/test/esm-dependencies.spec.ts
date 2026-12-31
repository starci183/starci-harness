import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { node } from './spawn.ts';
import { REPOSITORY, compiles, jestLoad, pkg, workspace } from './esm-fixture.ts';
import type { Files } from './esm-fixture.ts';

const require = createRequire(import.meta.url);
const ESM_SOURCE = 'export const answer = 42;\nexport default function greet() { return "hello"; }\n';
/** An ESM-only package: its manifest shape and one entry file written as ECMAScript modules. */
const esmPackage = (folder: string, name: string, fields: Record<string, unknown>, entry = 'index.js'): Files => ({ ...pkg(folder, name, { version: '1.0.0', ...fields }), [`${folder}/node_modules/${name}/${entry}`]: ESM_SOURCE });

// Every case has a scratch workspace of its own: two run at a time.
describe('ESM-only dependencies under jest', { concurrency: 2 }, () => {
test('a unit suite that imports ESM-only dependencies passes: a hoisted one, a scoped one, one nested under a CommonJS dependency, an .mjs one and one in the workspace root', async (t) => {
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
  const result = await jestLoad(root, ['@starci/never-listed', '@kubernetes/client-node', 'openid-client', 'dep/node_modules/mjs-pkg/index.mjs', 'dep/node_modules/nested-esm', 'workspace-esm', '@starci/plain-cjs']);
  assert.doesNotMatch(result.output, /Unexpected token 'export'/);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /8 passed/);
});

test("a CommonJS consumer gains no import conditions for a broken require", async (t) => {
  const { root } = workspace(t, {
    ...pkg("be", "consumer", { type: "commonjs", main: "./index.js" }),
    "be/node_modules/consumer/index.js": 'require("only-import")\n',
    ...esmPackage("be", "only-import", { type: "module", exports: { import: "./index.js" } }),
  })
  const result = await jestLoad(root, ["consumer"])
  assert.notEqual(result.status, 0)
  assert.match(result.output, /Cannot find module 'only-import'/u)
})
test("a transpiled dependency can load an import-only Node export without changing dual entry points", async (t) => {
  const { root } = workspace(t, {
    ...pkg("be", "consumer", { type: "module", main: "./index.js" }),
    "be/node_modules/consumer/index.js": 'import { answer } from "only-import"; import dual from "dual"; if (answer !== 42 || dual !== 9) throw new Error("wrong condition");\n',
    ...esmPackage("be", "only-import", { type: "module", exports: { node: { import: "./index.js" }, default: { import: "./browser.js" } } }),
    ...pkg("be", "dual", { exports: { import: "./import.js", require: "./index.cjs" } }),
    "be/node_modules/dual/index.cjs": "module.exports = 9\n",
    "be/node_modules/dual/import.js": 'throw new Error("unexpected import")\n',
  })
  const result = await jestLoad(root, ["consumer"])
  assert.equal(result.status, 0, result.output)
})
test('an ESM-only dependency the detector cannot see (no signal in its package.json) fails the suite that imports it: the jest run is a real check', async (t) => {
  const { root } = workspace(t, esmPackage('be', 'hidden-esm', { main: './index.js' }));
  const result = await jestLoad(root, ['hidden-esm']);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Unexpected token 'export'/);
});

test('every ESM-only @starci package of this repository is loadable through jest once installed (the publish check of an ESM-only package)', async (t) => {
  // a back end's unit suite imports the back-end packages: those the pins do not mark as front-end, and none of the lint, style and config tooling
  const pins = fs.readFileSync(path.join(REPOSITORY, 'cli', 'data', 'pins.yaml'), 'utf8');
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
  const result = await jestLoad(root, ids);
  assert.doesNotMatch(result.output, /Unexpected token 'export'/, 'an ESM-only @starci package is not detected');
  assert.equal(result.status, 0, result.output);
  assert.ok(compiles(path.join(root, 'be'))('/a/node_modules/@starci/bus/dist/index.js'));
});

test('drift the manifest cannot show fails the jest run: a require entry under a CommonJS-marked dist/cjs whose file is really ESM (what check esm-dist catches at publish)', async (t) => {
  const { root } = workspace(t, {
    ...pkg('be', 'drifted', { type: 'module', exports: { '.': { import: './dist/esm/index.js', require: './dist/cjs/index.js' } } }),
    'be/node_modules/drifted/dist/cjs/package.json': { type: 'commonjs' },
    'be/node_modules/drifted/dist/cjs/index.js': ESM_SOURCE,
    'be/node_modules/drifted/dist/esm/index.js': ESM_SOURCE,
  });
  const result = await jestLoad(root, ['drifted']);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Unexpected token 'export'/);
});

test("the world's global setup and teardown load an import-only export of an installed ES module, and keep both rules of a spec", async (t) => {
  const { root, be } = workspace(t, {
    ...pkg("be", "consumer", { type: "module", main: "./index.js" }),
    "be/node_modules/consumer/index.js": 'import { answer } from "only-import"; import dual from "dual"; export const sum = answer + dual;\n',
    ...esmPackage("be", "only-import", { type: "module", exports: { node: { import: "./index.js" }, default: { import: "./browser.js" } } }),
    ...pkg("be", "dual", { exports: { import: "./import.js", require: "./index.cjs" } }),
    "be/node_modules/dual/index.cjs": "module.exports = 9\n",
    "be/node_modules/dual/import.js": 'throw new Error("unexpected import")\n',
    ...pkg("be", "plain", { type: "commonjs", main: "./index.js" }),
    "be/node_modules/plain/index.js": 'require("only-import")\n',
    "be/jest.config.cjs": "module.exports = { testEnvironment: 'node' }\n",
    "be/loads.spec.js": 'test("one", () => {})\n',
  })
  const ask = 'const seen = [require("consumer").sum]\n  try { require("plain") } catch (error) { seen.push(error.code) }\n'
  const write = (name: string): string => `module.exports = async () => {\n  ${ask}  await new Promise((done) => setImmediate(done))\n  seen.push(require("consumer/late.js").late)\n  require("node:fs").writeFileSync(require("node:path").join(__dirname, "${name}.json"), JSON.stringify(seen))\n}\n`
  const world = path.join(be, "src", "tests", "world")
  fs.mkdirSync(world, { recursive: true })
  fs.writeFileSync(path.join(be, "node_modules", "consumer", "late.js"), 'import { answer } from "only-import"; export const late = answer;\n')
  for (const name of ["global-setup", "global-teardown"]) fs.writeFileSync(path.join(world, `${name}.ts`), write(name))
  const config = `const { starciJestConfig } = require(${JSON.stringify(require.resolve("../dist/index.js"))})
const [unit] = starciJestConfig({ coverage: { roots: ["src/modules/domain/*/"], roles: ["service"], excludes: [], perFile: { lines: 0, branches: 0, functions: 0, statements: 0 } } }).projects
const compiled = Object.fromEntries(Object.entries(unit.transform).filter(([pattern]) => pattern.includes("node_modules")))
module.exports = { rootDir: __dirname, testMatch: ["**/loads.spec.js"], transform: compiled, transformIgnorePatterns: unit.transformIgnorePatterns, globalSetup: ${JSON.stringify(require.resolve("../dist/world-setup.js"))}, globalTeardown: ${JSON.stringify(require.resolve("../dist/world-teardown.js"))} }
`
  fs.writeFileSync(path.join(be, "jest.config.cjs"), config)
  fs.writeFileSync(path.join(be, "package.json"), '{"name":"world-load-fixture","private":true}')
  // a hook of the process itself, as a recorder of reads has one: it reads the attributes every import carries
  const watcher = `data:text/javascript,${encodeURIComponent('import { registerHooks } from "node:module"; registerHooks({ resolve: (name, context, next) => { const found = next(name, context); if (!context.conditions.includes("require")) void context.importAttributes.type; return found } })')}`
  const result = await node(["--import", watcher, require.resolve("jest/bin/jest"), "--ci", "--runInBand", "--cacheDirectory", path.join(be, ".jest-cache")], { cwd: be, timeout: 240_000 })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${root}`)
  for (const name of ["global-setup", "global-teardown"]) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(world, `${name}.json`), "utf8")), [51, "ERR_PACKAGE_PATH_NOT_EXPORTED", 42], name)
})
});
