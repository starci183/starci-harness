// The sharded unit run of the managed CI: each shard (STARCI_COVERAGE_SHARD=1, --shard=i/N) measures only the files its tests load and writes istanbul
// JSON, and merge.ts joins the shards by source location into the lcov an unsharded run writes. Proven with real jest runs: per file, the merged lines,
// functions and branches equal the unsharded run's, a file loaded by another shard's spec without its own spec merges cleanly, and a file no shard loads is
// absent from the merge (the coverage proof then refuses it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { node } from './spawn.ts';

const require = createRequire(import.meta.url);
const preset: typeof import('../src/index.ts') = require('../dist/index.js');
const { mergeCoverage }: typeof import('../src/merge.ts') = require('../dist/merge.js');
const SCOPE = { coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 100, branches: 100, functions: 100, statements: 100 } } };

const SOURCES: Record<string, string> = {
  'src/modules/domain/alpha/alpha.service.ts': 'export class AlphaService {\n  pick(value: number): string {\n    if (value > 0) return "positive";\n    return value < 0 ? "negative" : "zero";\n  }\n  constant(): number {\n    return 1;\n  }\n}\n',
  'src/modules/domain/alpha/alpha.service.spec.ts': 'import { AlphaService } from "./alpha.service";\ntest("pick", () => {\n  const alpha = new AlphaService();\n  expect([alpha.pick(1), alpha.pick(-1), alpha.pick(0), alpha.constant()]).toEqual(["positive", "negative", "zero", 1]);\n});\n',
  'src/modules/domain/beta/beta.service.ts': 'import { AlphaService } from "../alpha/alpha.service";\nexport class BetaService {\n  private readonly alpha = new AlphaService();\n  run(flag: boolean): string {\n    return flag ? this.alpha.pick(1) : "off";\n  }\n}\n',
  'src/modules/domain/beta/beta.service.spec.ts': 'import { BetaService } from "./beta.service";\ntest("run", () => {\n  const beta = new BetaService();\n  expect([beta.run(true), beta.run(false)]).toEqual(["positive", "off"]);\n});\n',
  'src/modules/domain/gamma/gamma.service.ts': 'export class GammaService {\n  id(): string {\n    return "gamma";\n  }\n}\n',
  'src/modules/domain/gamma/gamma.service.spec.ts': 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("gamma"));\n',
  'src/modules/domain/delta/delta.service.ts': 'export class DeltaService {\n  never(): number {\n    return 0;\n  }\n}\n',
};

function fixture(): { root: string; be: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-merge-'));
  const be = path.join(root, 'be');
  for (const [file, source] of Object.entries({ ...SOURCES, 'apps/.keep': '', 'src/tests/tsconfig.json': JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }) })) {
    fs.mkdirSync(path.dirname(path.join(be, file)), { recursive: true });
    fs.writeFileSync(path.join(be, file), source);
  }
  fs.writeFileSync(path.join(be, 'jest.config.js'), `const config = require(${JSON.stringify(require.resolve('../dist/index.js'))}).starciJestConfig(${JSON.stringify(SCOPE)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0])
}
module.exports = config
`);
  return { root, be };
}

async function jest(be: string, args: string[], env: Record<string, string> = {}): Promise<void> {
  const jestPackage = require.resolve('jest/package.json');
  const result = await node([path.join(path.dirname(jestPackage), 'bin', 'jest.js'), '--selectProjects', 'unit', '--coverage', '--ci', '--runInBand', '--cacheDirectory', path.join(be, '.jest-cache'), ...args], {
    cwd: be, env: { ...process.env, NODE_PATH: path.dirname(path.dirname(jestPackage)), ...env }, timeout: 180_000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

type Totals = Partial<Record<'LF' | 'LH' | 'FNF' | 'FNH' | 'BRF' | 'BRH', number>>;

/** Per source file (relative to be/): the lcov totals {LF, LH, FNF, FNH, BRF, BRH}. */
function totals(lcov: string, be: string): Record<string, Totals> {
  const out: Record<string, Totals> = {};
  let current: Totals | null = null;
  for (const line of fs.readFileSync(lcov, 'utf8').split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      const source = line.slice(3);
      current = {};
      out[path.relative(be, path.resolve(be, source)).split(path.sep).join('/')] = current;
    } else if (current && /^(LF|LH|FNF|FNH|BRF|BRH):/.test(line)) {
      const [tag = '', value] = line.split(':');
      Reflect.set(current, tag, Number(value));
    }
  }
  return out;
}

test('a shard measures only what it loads, writes istanbul JSON and keeps no threshold', () => {
  const previous = process.cwd();
  const { root, be } = fixture();
  try {
    process.chdir(be);
    process.env.STARCI_COVERAGE_SHARD = '1';
    const shard = preset.starciJestConfig(SCOPE);
    delete process.env.STARCI_COVERAGE_SHARD;
    const whole = preset.starciJestConfig(SCOPE);
    assert.equal(shard.collectCoverageFrom, undefined);
    assert.equal(shard.coverageThreshold, undefined);
    assert.deepEqual(shard.coverageReporters, ['text-summary', 'json']);
    assert.ok((whole.collectCoverageFrom?.length ?? 0) > 0 && Object.keys(whole.coverageThreshold ?? {}).length > 0);
  } finally {
    delete process.env.STARCI_COVERAGE_SHARD;
    process.chdir(previous);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const mount of ['_work', '__w']) test(`shards share source identity inside ${mount} without collapsing siblings`, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-workspaces-'));
  const cwd = process.cwd();
  const keys = ['GITHUB_ACTIONS', 'GITHUB_WORKSPACE', 'GITHUB_REPOSITORY'];
  const prior = new Map(keys.map(key => [key, process.env[key]] as const));
  const workspace = path.join(root, 'merge', mount, 'shop', 'shop');
  const first = 'be/src/first/item.ts', second = 'be/src/second/item.ts';
  const outDir = path.join(root, 'out');
  const inputs: string[] = [];
  const write = (id: number, relative: string, hits: number) => {
    const source = '/runners/' + id + '/_work/shop/shop/' + relative;
    const report = path.join(root, id + '.json');
    fs.writeFileSync(report, JSON.stringify({ [source]: { path: source, statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1, column: 8 } } }, s: { 0: hits }, branchMap: {}, b: {}, fnMap: {}, f: {} } }));
    return report;
  };
  try {
    for (const name of [first, second]) {
      fs.mkdirSync(path.dirname(path.join(workspace, name)), { recursive: true });
      fs.writeFileSync(path.join(workspace, name), 'export {};');
    }
    process.chdir(workspace);
    Object.assign(process.env, { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: process.cwd(), GITHUB_REPOSITORY: 'owner/shop' });
    inputs.push(write(1, first, 0), write(2, first, 2), write(3, second, 0));
    assert.deepEqual(mergeCoverage({ inputs, outDir }), { reports: 3, files: 2 });
    const data = JSON.parse(fs.readFileSync(path.join(outDir, 'coverage-final.json'), 'utf8'));
    assert.equal(data[path.join(process.cwd(), first)].s[0], 2);
    assert.equal(data[path.join(process.cwd(), first)].path, path.join(process.cwd(), first));
    assert.equal(data[path.join(process.cwd(), second)].s[0], 0);
    assert.throws(() => mergeCoverage({ inputs: [write(4, '../escape.ts', 1)], outDir }), /invalid coverage source/);
    assert.throws(() => mergeCoverage({ inputs: [write(5, 'missing.ts', 1)], outDir }), /unresolved/);
    assert.throws(() => mergeCoverage({ inputs: [write(6, 'be/src', 1)], outDir }), /unresolved/);
    const read = (index: number) => JSON.parse(fs.readFileSync(inputs[index]!, 'utf8'));
    const collision = path.join(root, 'collision.json');
    fs.writeFileSync(collision, JSON.stringify({ ...read(0), ...read(1) }));
    assert.throws(() => mergeCoverage({ inputs: [collision], outDir }), /duplicate coverage source/);
    const local = path.join(process.cwd(), first);
    const here = { [local]: data[local] };
    for (const mixed of [{ ...here, ...read(0) }, { ...read(0), ...here }]) {
      fs.writeFileSync(collision, JSON.stringify(mixed));
      assert.throws(() => mergeCoverage({ inputs: [collision], outDir }), /duplicate coverage source/);
    }
    const mismatch = read(0);
    mismatch[Object.keys(mismatch)[0]!].path = second;
    fs.writeFileSync(collision, JSON.stringify(mismatch));
    assert.throws(() => mergeCoverage({ inputs: [collision], outDir }), /invalid coverage source/);
    const unchanged = (source: string) => {
      fs.writeFileSync(collision, JSON.stringify({ [source]: { ...data[local], path: source } }));
      assert.deepEqual(mergeCoverage({ inputs: [collision], outDir }), { reports: 1, files: 1 });
      const output = JSON.parse(fs.readFileSync(path.join(outDir, 'coverage-final.json'), 'utf8'));
      assert.deepEqual(Object.keys(output), [source]);
    };
    unchanged('/runners/1/_work/other/other/' + first);
    unchanged('/runners/1/_work/other/other/_work/shop/shop/' + first);
    unchanged('fixture/_work/shop/shop/' + first);
    const original = '/runners/1/_work/shop/shop/' + first;
    process.env.GITHUB_ACTIONS = 'false';
    unchanged(original);
    process.env.GITHUB_ACTIONS = 'true';
    process.env.GITHUB_REPOSITORY = 'owner/other';
    unchanged(original);
    process.env.GITHUB_REPOSITORY = 'owner/shop';
    const hosted = path.join(root, 'runner', 'work', 'shop', 'shop');
    fs.mkdirSync(hosted, { recursive: true });
    process.chdir(hosted);
    unchanged(original);
    process.env.GITHUB_WORKSPACE = process.cwd();
    unchanged(original);
  } finally {
    for (const [key, value] of prior) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the merged shards equal the unsharded run per file; a file no shard loads is absent', async () => {
  const { root, be } = fixture();
  try {
    // The whole run and the three shards write folders of their own: they run side by side.
    const unsharded = jest(be, ['--coverageThreshold={}', '--coverageDirectory', path.join(be, 'coverage', 'whole')]);
    const shards = [1, 2, 3].map((shard) => jest(be, [`--shard=${shard}/3`, '--coverageDirectory', path.join(be, 'coverage', 'shards', `shard-${shard}`)], { STARCI_COVERAGE_SHARD: '1' }));
    await Promise.all([unsharded, ...shards]);
    const previous = process.cwd();
    process.chdir(be);
    let merged: { reports: number; files: number };
    try { merged = mergeCoverage({ inputs: [path.join(be, 'coverage', 'shards')], outDir: path.join(be, 'coverage', 'merged') }); } finally { process.chdir(previous); }
    assert.equal(merged.reports, 3);
    const whole = totals(path.join(be, 'coverage', 'whole', 'lcov.info'), be);
    const joined = totals(path.join(be, 'coverage', 'merged', 'lcov.info'), be);
    for (const file of ['alpha', 'beta', 'gamma'].map((name) => `src/modules/domain/${name}/${name}.service.ts`)) {
      assert.deepEqual(joined[file], whole[file], `${file}: merged ${JSON.stringify(joined[file])} vs unsharded ${JSON.stringify(whole[file])}`);
      assert.equal(joined[file]?.FNH, joined[file]?.FNF, `${file} functions are all covered`);
    }
    assert.equal(joined['src/modules/domain/delta/delta.service.ts'], undefined, 'a file no shard loads is not in the merge');
    assert.ok(whole['src/modules/domain/delta/delta.service.ts'], 'the unsharded run lists it from collectCoverageFrom');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
