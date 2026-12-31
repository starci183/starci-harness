// The unit specs of one process share the libraries (shared-environment.ts, shared-runtime.ts, spec-runner.ts): each is loaded once, and every spec finds the
// globals, the libraries and the app's modules as if it ran alone. What a library keeps out of reach shows as a spec that passes alone, by name.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { node, type Ran } from './spawn.ts';

const require = createRequire(import.meta.url);
const SCOPE = { coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 0, branches: 0, functions: 0, statements: 0 } } };

interface Result extends Ran {
  readonly be: string;
  records(): Record<string, { passed: boolean; loaded: string[] }>;
}

/** Runs `specs` (one text a file, in the order of their names) over an app that holds `files`, in one process and one after the other. */
async function run(t: { after(run: () => void): void }, specs: Record<string, string>, files: Record<string, string> = {}, env: Record<string, string> = {}): Promise<Result> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-shared-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const be = path.join(root, 'be');
  const named = Object.fromEntries(Object.entries(specs).map(([name, text]) => [`src/${name}.spec.ts`, text]));
  for (const [file, source] of Object.entries({ ...files, ...named, 'apps/.keep': '' })) {
    fs.mkdirSync(path.dirname(path.join(be, file)), { recursive: true });
    fs.writeFileSync(path.join(be, file), source);
  }
  fs.writeFileSync(path.join(be, 'order.js'), `module.exports = class { shard(tests) { return tests } allFailedTests(tests) { return tests } cacheResults() {} sort(tests) { return [...tests].sort((a, b) => (a.path < b.path ? -1 : 1)) } }\n`);
  fs.writeFileSync(path.join(be, 'jest.config.js'), `const config = require(${JSON.stringify(require.resolve('../dist/index.js'))}).starciJestConfig(${JSON.stringify(SCOPE)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0])
}
module.exports = { ...config, testSequencer: ${JSON.stringify(path.join(be, 'order.js'))} }
`);
  const dir = path.join(root, 'records');
  const jestPackage = require.resolve('jest/package.json');
  const ran = await node([path.join(path.dirname(jestPackage), 'bin', 'jest.js'), '--selectProjects', 'unit', '--ci', '--runInBand', '--coverage', '--coverageThreshold={}', '--cacheDirectory', path.join(root, 'cache')], {
    cwd: be, env: { ...process.env, NODE_PATH: path.dirname(path.dirname(jestPackage)), STARCI_SPEC_COVERAGE_DIR: dir, ...env }, timeout: 180_000,
  });
  return {
    ...ran, be,
    records: () => Object.fromEntries(fs.readdirSync(dir).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))).map((record) => [path.basename(record.spec, '.spec.ts'), record])),
  };
}

const said = (ran: Ran): string => ran.stdout + ran.stderr;
/** A library of the app's install. `COUNT` in its text writes a line each time it is loaded. */
const library = (name: string, text: string): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', main: 'index.js' }),
  [`node_modules/${name}/index.js`]: text.replaceAll('COUNT', `require("fs").appendFileSync(require("path").join(process.cwd(), "loads.txt"), ${JSON.stringify(`${name}\n`)});`),
});
const loads = (be: string): string[] => (fs.existsSync(path.join(be, 'loads.txt')) ? fs.readFileSync(path.join(be, 'loads.txt'), 'utf8').trim().split('\n').sort() : []);

describe('the specs of one process', { concurrency: 3 }, () => {
  test('load a library once and the files of the app each time', async (t) => {
    const spec = 'import { size } from "sized";\nimport { state } from "./state";\ntest("one", () => { expect(size()).toBe(3); expect(state.runs += 1).toBe(1) });\n';
    const ran = await run(t, { a: spec, b: spec, c: spec }, { ...library('sized', 'COUNT exports.size = () => 3;'), 'src/state.ts': 'export const state = { runs: 0 }\n' });
    assert.equal(ran.status, 0, said(ran));
    assert.deepEqual(loads(ran.be), ['sized']);
  });

  test('find the globals, process.env, the prototypes, the timers and the spies as if nobody had been there', async (t) => {
    const ran = await run(t, {
      a: `import { tool } from "tool";
test("leaves everything behind", () => {
  Object.assign(globalThis, { marked: 1 });
  Object.assign(Array.prototype, { last() { return 1 } });
  Object.defineProperty(String.prototype, "trim", { value: () => "never", configurable: true, writable: true });
  process.env.LEFT = "1";
  delete process.env.PATH;
  process.on("SIGUSR2", () => undefined);
  jest.useFakeTimers({ now: 0 });
  jest.spyOn(Math, "random").mockReturnValue(7);
  jest.spyOn(tool, "name").mockReturnValue("spied");
  tool.added = true;
  tool.settings.size = 9;
  tool.known.set("a", 1);
  expect([tool.name(), Date.now(), Math.random()]).toEqual(["spied", 0, 7]);
  expect.extend({ toBeOdd: () => ({ pass: true, message: () => "" }) });
  jest.setTimeout(1);
});
`,
      b: `import { tool, Tool } from "tool";
test("finds nothing of it", async () => {
  expect("marked" in globalThis).toBe(false);
  expect("last" in []).toBe(false);
  expect(" a ".trim()).toBe("a");
  expect(process.env.LEFT).toBeUndefined();
  expect(process.env.PATH ?? process.env.Path).toBeDefined();
  expect(process.listenerCount("SIGUSR2")).toBe(0);
  expect(Date.now()).toBeGreaterThan(1e12);
  expect(Math.random()).toBeLessThan(1);
  expect(tool.name()).toBe("tool");
  expect([tool.added, tool.settings.size, tool.known.size, tool instanceof Tool]).toEqual([undefined, 1, 0, true]);
  expect("toBeOdd" in expect(1)).toBe(false);
  await new Promise((done) => setTimeout(done, 20));
});
`,
    }, library('tool', 'class Tool { constructor() { this.settings = { size: 1 }; this.known = new Map() } name() { return "tool" } }\nexports.Tool = Tool; exports.tool = new Tool();'));
    assert.equal(ran.status, 0, said(ran));
    assert.doesNotMatch(said(ran), /JEST_PRESET_SHARED_STATE/u);
  });

  test('keep what a library exports without running its getters', async (t) => {
    const spec = 'import { Tool } from "lazy";\ntest("one", () => expect(new Tool({ size: 2 }).size).toBe(2));\n';
    const ran = await run(t, { a: spec, b: spec }, library('lazy', 'COUNT class Tool { constructor(options) { this.options = options } get size() { return this.options.size } get list() { return this.options.size.list } }\nexports.Tool = Tool; Object.defineProperty(exports, "broken", { enumerable: true, get() { return missing.name } });'));
    assert.equal(ran.status, 0, said(ran));
    assert.doesNotMatch(said(ran), /JEST_PRESET_SHARED_STATE/u);
    assert.deepEqual(loads(ran.be), ['lazy']);
  });

  test('have what loading a library puts on a global or on another library only when they load it', async (t) => {
    const libraries = { ...library('meta', 'COUNT Reflect.note = () => "noted";'), ...library('base', 'exports.base = { plugins: 0 };'), ...library('plugin', 'COUNT require("meta"); require("base").base.plugged = true;'), ...library('other', 'exports.other = 1;') };
    const loading = 'import "plugin";\nimport { base } from "base";\ntest("has it", () => { expect(Reflect.get(Reflect, "note")).toBeDefined(); expect(Reflect.get(base, "plugged")).toBe(true) });\n';
    const without = 'import { base } from "base";\nimport "other";\ntest("does not", () => { expect(Reflect.get(Reflect, "note")).toBeUndefined(); expect(Reflect.get(base, "plugged")).toBeUndefined() });\n';
    const ran = await run(t, { a: without, b: loading, c: without, d: loading }, libraries);
    assert.equal(ran.status, 0, said(ran));
    assert.doesNotMatch(said(ran), /JEST_PRESET_SHARED_STATE/u);
    assert.deepEqual(loads(ran.be), ['meta', 'plugin']);
  });

  test('that mock a library, reset or isolate the modules have libraries of their own', async (t) => {
    const libraries = { ...library('inner', 'exports.word = () => "real";'), ...library('outer', 'COUNT const inner = require("inner"); exports.say = () => inner.word();') };
    const real = 'import { say } from "outer";\ntest("real", () => expect(say()).toBe("real"));\n';
    const ran = await run(t, {
      a: real,
      b: 'import { say } from "outer";\njest.mock("inner", () => ({ word: () => "mocked" }));\ntest("mocked", () => expect(say()).toBe("mocked"));\n',
      c: real,
      d: 'import * as first from "outer";\ntest("reset", () => { jest.resetModules(); expect(require("outer").say).not.toBe(first.say); });\n',
      e: 'import * as first from "outer";\ntest("isolated", () => { jest.isolateModules(() => expect(require("outer").say).not.toBe(first.say)); expect(require("outer").say).toBe(first.say); });\n',
      f: real,
    }, libraries);
    assert.equal(ran.status, 0, said(ran));
    assert.doesNotMatch(said(ran), /JEST_PRESET_SHARED_STATE/u);
    assert.deepEqual(loads(ran.be), ['outer', 'outer', 'outer', 'outer'], 'the shared one, and one for each of b, d and e');
  });

  test('say by name which of them passes only alone, and that verdict stands', async (t) => {
    const libraries = library('keeper', 'const names = []; exports.add = (name) => { if (names.includes(name)) throw new Error("taken: " + name); names.push(name); return names.length };');
    const spec = 'import { add } from "keeper";\ntest("adds", () => expect(add("a")).toBe(1));\n';
    const ran = await run(t, { a: spec, b: spec, c: 'test("wrong", () => expect(1).toBe(2));\n' }, libraries);
    assert.equal(ran.status, 1, said(ran));
    assert.match(said(ran), /JEST_PRESET_SHARED_STATE: this spec failed after 1 spec file/u);
    assert.match(said(ran), /taken: a/u);
    assert.match(said(ran), /Tests: +1 failed, 2 passed/u);
    const records = ran.records();
    assert.deepEqual([records['a']?.passed, records['b']?.passed, records['c']?.passed], [true, true, false]);
    assert.ok(records['b']?.loaded.includes('!alone:1'), JSON.stringify(records['b']?.loaded));
    assert.equal(records['a']?.loaded.some((entry) => entry.startsWith('!alone')), false);
  });

  test('run each in an environment of its own when STARCI_SPEC_ALONE says so', async (t) => {
    const spec = 'import "sized";\ntest("one", () => undefined);\n';
    const ran = await run(t, { a: spec, b: spec }, library('sized', 'COUNT'), { STARCI_SPEC_ALONE: '1' });
    assert.equal(ran.status, 0, said(ran));
    assert.deepEqual(loads(ran.be), ['sized', 'sized']);
  });

  test('record what a shared library read and required, whoever loaded it', async (t) => {
    const libraries = { ...library('deep', 'exports.text = require("fs").readFileSync(require("path").join(process.cwd(), "note.txt"), "utf8");'), ...library('top', 'exports.text = require("deep").text; exports.late = () => require("late");'), ...library('late', ''), 'note.txt': 'one\n' };
    const spec = 'import { text } from "top";\ntest("one", () => expect(text).toBe("one\\n"));\n';
    const ran = await run(t, { a: spec, b: spec, c: 'import { late } from "top";\ntest("late", () => { late() });\n', d: 'test("none", () => undefined);\n' }, libraries);
    assert.equal(ran.status, 0, said(ran));
    const records = ran.records();
    for (const name of ['a', 'b', 'c']) for (const file of ['node_modules/top', 'node_modules/deep', 'note.txt']) assert.ok(records[name]?.loaded.includes(file), `${name}: ${file}`);
    assert.ok(records['c']?.loaded.includes('node_modules/late'));
    assert.equal(records['a']?.loaded.includes('node_modules/late'), false);
    assert.equal(records['d']?.loaded.some((file) => /node_modules\/(?:top|deep)$|note\.txt/u.test(file)), false);
  });

  test('record a file a library read for an earlier spec and answers from memory', async (t) => {
    const libraries = { ...library('memo', 'let kept; exports.text = () => (kept ??= require("fs").readFileSync(require("path").join(process.cwd(), "note.txt"), "utf8"));'), 'note.txt': 'one\n' };
    const spec = 'import { text } from "memo";\ntest("one", () => expect(text()).toBe("one\\n"));\n';
    const ran = await run(t, { a: spec, b: spec, c: 'test("none", () => undefined);\n' }, libraries);
    assert.equal(ran.status, 0, said(ran));
    const records = ran.records();
    assert.deepEqual(['a', 'b', 'c'].map((name) => records[name]?.loaded.includes('note.txt')), [true, true, false]);
    assert.deepEqual(records['b']?.loaded.map((file) => file.replace('b.spec', 'a.spec')), records['a']?.loaded, 'what a spec records does not hang on its place in the run');
  });

  test('take a name straight from its file, and from the barrel when they mock it', async (t) => {
    const files = {
      'src/modules/shop/index.ts': 'export { price } from "./price"\nexport { heavy } from "./heavy"\n',
      'src/modules/shop/price.ts': 'export const price = () => 1\n',
      'src/modules/shop/heavy.ts': 'export const heavy = () => 2\n',
      'src/modules/cart.ts': 'import { price } from "@modules/shop"\nexport const total = (count: number) => count * price()\n',
    };
    const ran = await run(t, {
      a: 'import { total } from "@modules/cart";\ntest("real", () => expect(total(3)).toBe(3));\n',
      b: 'import { total } from "@modules/cart";\njest.mock("@modules/shop", () => ({ price: () => 5 }));\ntest("mocked barrel", () => expect(total(3)).toBe(15));\n',
      c: 'import { total } from "@modules/cart";\njest.mock("./modules/shop/price", () => ({ price: () => 7 }));\ntest("mocked file", () => expect(total(3)).toBe(21));\n',
    }, files);
    assert.equal(ran.status, 0, said(ran));
    const records = ran.records();
    const own = (name: string): string[] => (records[name]?.loaded ?? []).filter((file) => file.startsWith('src/modules/'));
    assert.deepEqual(own('a'), ['src/modules/cart.ts', 'src/modules/shop/price.ts']);
    assert.deepEqual(own('b'), ['src/modules/cart.ts']);
    assert.deepEqual(own('c'), ['src/modules/cart.ts', 'src/modules/shop/heavy.ts', 'src/modules/shop/index.ts']);
  });
});
