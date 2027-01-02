import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import os from 'node:os';
import path from 'node:path';
import type { EntityManager } from 'typeorm';
import type { FakeCacheKey } from '../src/cache.ts';
import type { EventBusOperation } from '../src/event-bus.ts';

import { FLOOR, OPTIONS, SCOPE, distPath, preset, proofRepo, removeTree, require, transformOf } from './preset-fixture.ts';

type Project = ReturnType<typeof preset.starciJestConfig>['projects'][number];

/** `starciJestConfig` called the way a managed repository config could get it wrong: with an option the types refuse. */
const configOf = (options: unknown): ReturnType<typeof preset.starciJestConfig> => Reflect.apply(preset.starciJestConfig, undefined, [options]);

/** The project of a config by its display name. */
function named(config: ReturnType<typeof preset.starciJestConfig>, name: string): Project {
  const project = config.projects.find((candidate) => candidate.displayName === name);
  assert.ok(project, name);
  return project;
}

/** The `calls` a stand-in function recorded. */
const callsOf = (fn: unknown): unknown[][] => {
  const calls: unknown = Reflect.get(Object(fn), 'calls');
  assert.ok(Array.isArray(calls));
  return calls;
};

// The config is read from a repository root (jest runs there): the default one below has a test world, so all four
// projects exist; `withoutWorld` is a repository whose world is not written yet.
const withWorld = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-world-'));
fs.mkdirSync(path.join(withWorld, 'src', 'tests', 'world'), { recursive: true });
fs.writeFileSync(path.join(withWorld, 'src', 'tests', 'world', 'global-setup.ts'), 'export default async () => {}\n');
const withoutWorld = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-noworld-'));
const home = process.cwd();
process.chdir(withWorld);
test.after(() => { process.chdir(home); fs.rmSync(withWorld, { recursive: true, force: true }); fs.rmSync(withoutWorld, { recursive: true, force: true }); });

test('a repository without a test world and without proof specs gets the unit project only', () => {
  process.chdir(withoutWorld);
  try {
    assert.deepEqual(preset.starciJestConfig(OPTIONS).projects.map((p) => p.displayName), ['unit']);
  } finally {
    process.chdir(withWorld);
  }
  assert.deepEqual(preset.starciJestConfig(OPTIONS).projects.map((p) => p.displayName), ['unit', 'integration', 'e2e', 'contract']);
});

test('every project keeps its cache inside the checkout, so it goes when the checkout goes', () => {
  for (const project of preset.starciJestConfig(OPTIONS).projects) assert.equal(project.cacheDirectory, path.join(process.cwd(), 'node_modules', '.cache', 'jest'), String(project.displayName));
});

function proofConfig(be: string): ReturnType<typeof preset.starciJestConfig> {
  const previous = process.cwd();
  process.chdir(be);
  try {
    return preset.starciJestConfig(OPTIONS);
  } finally {
    process.chdir(previous);
  }
}

test('an app without a world creates integration, e2e and contract projects only for matching specs; all three use the serial runner', () => {
  const { root, be, put } = proofRepo();
  try {
    for (const name of ['integration', 'contract']) fs.mkdirSync(path.join(be, 'src/tests', name), { recursive: true });
    assert.deepEqual(proofConfig(be).projects.map((project) => project.displayName), ['unit']);
    put('src/tests/integration/queue/helper.spec.ts', '');
    put('src/tests/contract/provider/helper.integration-spec.ts', '');
    put('src/tests/e2e/api/helper.spec.ts', '');
    assert.deepEqual(proofConfig(be).projects.map((project) => project.displayName), ['unit']);
    put('src/tests/integration/queue/delivery.integration-spec.ts', '');
    assert.deepEqual(proofConfig(be).projects.map((project) => project.displayName), ['unit', 'integration']);
    put('src/tests/e2e/api/boot.e2e-spec.ts', '');
    put('src/tests/contract/provider/nested/payload.contract-spec.ts', '');
    const config = proofConfig(be);
    assert.deepEqual(config.projects.map((project) => project.displayName), ['unit', 'integration', 'e2e', 'contract']);
    for (const project of config.projects.slice(1)) {
      assert.deepEqual(project.testMatch, [`**/src/tests/${String(project.displayName)}/**/*.${String(project.displayName)}-spec.ts`]);
      assert.equal(transformOf(project)[1].tsconfig, 'src/tests/tsconfig.json');
      for (const option of ['globalSetup', 'globalTeardown', 'setupFilesAfterEnv']) assert.equal(option in project, false, option);
      assert.equal(project.runner, preset.SERIAL_RUNNER, `${String(project.displayName)}: the three kinds run in sequence`);
    }
  } finally {
    removeTree(root);
  }
});

const { createMock }: typeof import('../src/mock.ts') = require('../dist/mock.js');

/** A stand-in for jest.fn(): a callable that records calls. mock<T>() must work with any factory. */
interface FakeFn {
  (...args: unknown[]): unknown;
  calls: unknown[][];
  impl?: (...args: unknown[]) => unknown;
  mockReturnValue(value: unknown): FakeFn;
}
function fakeFn(): FakeFn {
  const fn: FakeFn = Object.assign((...args: unknown[]): unknown => { fn.calls.push(args); return fn.impl?.(...args); }, {
    calls: [] as unknown[][],
    mockReturnValue(value: unknown): FakeFn { fn.impl = () => value; return fn; },
  });
  return fn;
}
const mock = createMock(fakeFn);

test('mock<T>() yields one stable function per property, created on first read', () => {
  interface Repo { find(id: string): unknown; save(): unknown }
  const repo = mock<Repo>();
  assert.equal(typeof repo.find, 'function');
  assert.equal(repo.find, repo.find);
  assert.notEqual(repo.find, repo.save);
  repo.find.mockReturnValue(42);
  assert.equal(repo.find('a'), 42);
  assert.deepEqual(callsOf(repo.find), [['a']]);
});

test('mock<T>(overrides) lets a provided value win over a generated function', () => {
  interface Clock { now(): number; name: string; other(): void }
  const clock = mock<Clock>({ now: () => 7, name: 'utc' });
  assert.equal(clock.now(), 7);
  assert.equal(clock.name, 'utc');
  assert.equal(typeof clock.other, 'function');
});

test('mock<T>() is not thenable, so awaiting or returning it from an async function does not hang', async () => {
  const service = mock<{ then?: unknown }>();
  assert.equal(service.then, undefined);
  assert.equal(await Promise.resolve(service), service);
  const wrapped = await (async () => service)();
  assert.equal(wrapped, service);
});

test('mock<T>() survives string conversion, JSON, symbols and the `in` operator', () => {
  const service = mock<{ id: number; missing: unknown }>({ id: 1 });
  assert.equal(String(service), '[object Object]');
  assert.equal(JSON.stringify(service), '{"id":1}');
  assert.equal(Reflect.get(service, Symbol.toPrimitive), undefined);
  assert.equal('id' in service, true);
  assert.equal('missing' in service, false);
  void service.missing;
  assert.equal('missing' in service, true);
});

test('assigning a property replaces the generated function', () => {
  const service = mock<{ run(): string }>();
  const first = service.run;
  Reflect.set(service, 'run', () => 'real');
  assert.equal(service.run(), 'real');
  assert.notEqual(service.run, first);
});

test('the default mock needs the jest runtime and says so outside it', () => {
  assert.throws(() => preset.mock<{ anything: unknown }>().anything, /needs the jest runtime/);
});

test('starciJestConfig is unit + integration + e2e + contract, ts-jest, diagnostics false (K20), isolatedModules from the tsconfig', () => {
  const config = preset.starciJestConfig(OPTIONS);
  assert.deepEqual(config.projects.map((p) => p.displayName), ['unit', 'integration', 'e2e', 'contract']);
  for (const project of config.projects) {
    const [name, options] = transformOf(project);
    assert.equal(name, project.displayName === 'unit' ? distPath('unit-metadata.js') : 'ts-jest');
    assert.equal(options.diagnostics, false);
    assert.equal(Boolean(options.astTransformers), project.displayName === 'unit');
    assert.equal('isolatedModules' in options, false, 'the deprecated ts-jest option is not set; the tsconfig carries it');
  }
  // The unit project overlays compiler options over the repository tsconfig; the other projects use the file as it is.
  const [, unit] = transformOf(named(config, 'unit'));
  assert.deepEqual(unit.tsconfig, { isolatedModules: true, importHelpers: true, sourceMap: true });
  assert.deepEqual(preset.UNIT_COMPILER_OPTIONS, { isolatedModules: true, importHelpers: true, sourceMap: true });
  for (const project of config.projects.slice(1)) assert.equal(typeof transformOf(project)[1].tsconfig, 'string');
  assert.equal(new RegExp(String.raw`^.+\.ts$`).test('a.ts'), true);
  assert.equal(new RegExp(String.raw`^.+\.ts$`).test('a.tsx'), false);
});

test('starciJestConfig takes ONE option, the coverage scope the managed templates render: it refuses to run without it, and any other option changes nothing', () => {
  assert.equal(preset.starciJestConfig.length, 1);
  assert.throws(() => Reflect.apply(preset.starciJestConfig, undefined, []), /needs the coverage scope the managed templates render/);
  assert.throws(() => preset.starciJestConfig({ coverage: { roots: ['src/'], roles: [], excludes: [], perFile: FLOOR } }), /needs the coverage scope/, 'a scope that measures no role is refused');
  assert.throws(() => configOf({ coverage: { roots: 'src/', roles: ['service'], excludes: [] } }), /needs the coverage scope/);
  const tuned = configOf({ coverage: SCOPE, moduleNameMapper: { '^@x/(.*)$': '<rootDir>/x/$1' }, e2e: { globalSetup: 'x' }, unit: { setupFiles: ['x'] } });
  assert.deepEqual(tuned, preset.starciJestConfig(OPTIONS), 'an argument other than the scope changes nothing');
  assert.notEqual(named(preset.starciJestConfig(OPTIONS), 'unit').moduleNameMapper, named(preset.starciJestConfig(OPTIONS), 'unit').moduleNameMapper);
});

test('every project maps exactly the three aliases the managed tsconfig.json declares', () => {
  const expected = { '^@features/(.*)$': '<rootDir>/src/features/$1', '^@modules/(.*)$': '<rootDir>/src/modules/$1', '^@tests/(.*)$': '<rootDir>/src/tests/$1' };
  assert.deepEqual(preset.MODULE_NAME_MAPPER, expected);
  for (const project of preset.starciJestConfig(OPTIONS).projects) assert.deepEqual(project.moduleNameMapper, expected);
});

test('coverage is measured by v8, not istanbul', () => {
  assert.equal(preset.starciJestConfig(OPTIONS).coverageProvider, 'v8');
});

test('the unit project matches *.spec.ts only and never a file of src/tests/{world,integration,e2e,contract}', () => {
  const unit = named(preset.starciJestConfig(OPTIONS), 'unit');
  assert.deepEqual(unit.testMatch, ['**/*.spec.ts']);
  const ignored = (file: string): boolean => (unit.testPathIgnorePatterns ?? []).some((pattern) => new RegExp(pattern).test(file));
  for (const folder of ['world', 'integration', 'e2e', 'contract']) {
    assert.equal(ignored(`/r/src/tests/${folder}/a/x.spec.ts`), true, folder);
    assert.equal(ignored(`${path.parse(withWorld).root}r\\src\\tests\\${folder}\\a\\x.spec.ts`), true, folder);
  }
  assert.equal(ignored('/r/src/features/x/y.spec.ts'), false);
  assert.equal(ignored('/r/src/tests/fixtures/database.spec.ts'), false);
});

test('a spec file of a layer is matched whatever the checkout path holds, a dot-named folder on a Windows path included', () => {
  const { globsToMatcher, replacePathSepForGlob }: typeof import('jest-util') = require('jest-util');
  const config = preset.starciJestConfig(OPTIONS);
  const file = ['D:', 'Repositories', 'host', '.claude', 'examples', 'app', 'be', 'src', 'tests', 'contract', 'billing', 'events.contract-spec.ts'].join(path.win32.sep);
  const matches = (project: Project, name: string): boolean => globsToMatcher(project.testMatch ?? [])(replacePathSepForGlob(name));
  assert.equal(matches(named(config, 'contract'), file), true, 'the contract spec under a dot-named folder is found');
  assert.equal(matches(named(config, 'e2e'), file), false, 'a contract spec is not an e2e spec');
});

test('each test kind is its own project, matched by folder and suffix together; contract is never unit or e2e', () => {
  const config = preset.starciJestConfig(OPTIONS);
  assert.deepEqual(named(config, 'integration').testMatch, ['**/src/tests/integration/**/*.integration-spec.ts']);
  assert.deepEqual(named(config, 'e2e').testMatch, ['**/src/tests/e2e/**/*.e2e-spec.ts']);
  assert.deepEqual(named(config, 'contract').testMatch, ['**/src/tests/contract/**/*.contract-spec.ts']);
  for (const name of ['integration', 'e2e', 'contract']) {
    const project = named(config, name);
    assert.equal(project.runner, preset.WORLD_RUNNER, `${name} runs every file in a process of its own`);
    assert.equal('maxWorkers' in project, false, `${name}: maxWorkers is a global option, a project never carries it`);
    assert.equal(transformOf(project)[1].tsconfig, 'src/tests/tsconfig.json', name);
    assert.equal(project.globalSetup, distPath('world-setup.js'), `${name}: the app's own setup, called only when a spec has to run`);
    assert.equal(project.globalTeardown, distPath('world-teardown.js'), name);
    assert.equal('setupFilesAfterEnv' in project, false, name);
  }
  const unit = named(config, 'unit');
  assert.deepEqual(transformOf(unit)[1].tsconfig, { isolatedModules: true, importHelpers: true, sourceMap: true });
  assert.equal('globalSetup' in unit, false, 'unit specs need no world');
  assert.equal('runner' in unit, false, 'unit specs run on the stock runner');
  assert.equal(path.basename(preset.WORLD_RUNNER), 'world-runner.js');
  assert.equal(path.basename(preset.SERIAL_RUNNER), 'serial-runner.js');
  assert.deepEqual(preset.TEST_KIND_FOLDERS, ['world', 'integration', 'e2e', 'contract']);
});

test('coverage is measured on the logic roles of the rendered roots only, with the rendered per-file floor', () => {
  const globs = preset.collectCoverageFrom(SCOPE);
  assert.deepEqual(globs.filter((g) => !g.startsWith('!')), ['src/modules/domain/*/**/*.{service,guard}.ts', 'src/modules/platform/*/**/*.{service,guard}.ts']);
  for (const excluded of ['src/modules/domain/*/persistence/**', '**/dist/**', '**/coverage/**']) {
    assert.ok(globs.includes(`!${excluded}`), `${excluded} is outside the denominator`);
  }
  assert.equal(preset.rootGlob('src/', ['service']), 'src/**/*.service.ts', 'one role needs no braces');
  const coverageThreshold = preset.starciJestConfig(OPTIONS).coverageThreshold ?? {};
  assert.ok(Object.keys(coverageThreshold).length <= 1, 'the measured roots share one glob threshold group');
  assert.equal('global' in coverageThreshold, false, 'coverage is checked per file, never as a global average');
  for (const glob of Object.keys(coverageThreshold)) assert.deepEqual(coverageThreshold[glob], FLOOR);
});

test('empty roots have no threshold and populated roots share one glob with every metric held at the rendered floor', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-roles-'));
  const previous = process.cwd();
  try {
    process.chdir(root);
    assert.deepEqual(preset.starciJestConfig(OPTIONS).coverageThreshold, {});
    fs.mkdirSync(path.join(root, 'src', 'modules', 'domain', 'a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'domain', 'a', 'a.service.ts'), 'export {};\n');
    assert.deepEqual(preset.starciJestConfig(OPTIONS).coverageThreshold, {
      './src/modules/domain/*/**/*.{service,guard}.ts': FLOOR,
    });
    assert.equal(preset.hasCoverageSubjects(root, 'src/modules/domain/*/**/*.{service,guard}.ts'), true);
    assert.equal(preset.hasCoverageSubjects(root, 'src/modules/domain/*/**/*.guard.ts'), false, 'no guard yet');
    assert.equal(preset.hasCoverageSubjects(root, 'src/modules/platform/*/**/*.{service,guard}.ts'), false, 'no platform capability yet');
    fs.mkdirSync(path.join(root, 'src', 'modules', 'domain', 'a', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'domain', 'a', 'deep', 'auth.guard.ts'), 'export {};\n');
    assert.equal(preset.hasCoverageSubjects(root, 'src/modules/domain/*/**/*.guard.ts'), true, '** spans directories');
    fs.mkdirSync(path.join(root, 'src', 'modules', 'platform', 'node_modules', 'x'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'platform', 'node_modules', 'x', 'x.service.ts'), 'export {};\n');
    assert.equal(preset.hasCoverageSubjects(root, 'src/modules/platform/**/*.service.ts'), false, 'dependencies are never subjects');
    fs.mkdirSync(path.join(root, 'src', 'modules', 'platform', 'a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'platform', 'a', 'a.guard.ts'), 'export {};\n');
    assert.deepEqual(preset.starciJestConfig(OPTIONS).coverageThreshold, {
      './{src/modules/domain/*/**/*.{service,guard}.ts,src/modules/platform/*/**/*.{service,guard}.ts}':
        FLOOR,
    });
    assert.deepEqual(preset.starciJestConfig(OPTIONS).collectCoverageFrom, preset.collectCoverageFrom(SCOPE), 'threshold grouping preserves the full rendered collection scope');
  } finally {
    process.chdir(previous);
    removeTree(root);
  }
});

test('a declared logic file is collected and joins the per-file threshold once it exists; a scope rendered without files still loads', () => {
  const declared = { ...SCOPE, files: ['src/modules/integrations/passport/passport.tokens.ts'] };
  assert.deepEqual(preset.collectCoverageFrom(declared).filter((g) => !g.startsWith('!')), [
    'src/modules/domain/*/**/*.{service,guard}.ts', 'src/modules/platform/*/**/*.{service,guard}.ts', 'src/modules/integrations/passport/passport.tokens.ts',
  ]);
  assert.deepEqual(preset.collectCoverageFrom(SCOPE), preset.collectCoverageFrom({ ...SCOPE, files: [] }), 'files absent reads as none');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-files-'));
  const previous = process.cwd();
  try {
    process.chdir(root);
    assert.deepEqual(preset.starciJestConfig({ coverage: declared }).coverageThreshold, {}, 'no subject yet, no key');
    fs.mkdirSync(path.join(root, 'src', 'modules', 'integrations', 'passport'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'integrations', 'passport', 'passport.tokens.ts'), 'export {};\n');
    fs.mkdirSync(path.join(root, 'src', 'modules', 'domain', 'a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'modules', 'domain', 'a', 'a.service.ts'), 'export {};\n');
    assert.deepEqual(preset.starciJestConfig({ coverage: declared }).coverageThreshold, {
      './{src/modules/domain/*/**/*.{service,guard}.ts,src/modules/integrations/passport/passport.tokens.ts}': FLOOR,
    });
    assert.throws(() => Reflect.apply(preset.starciJestConfig, undefined, [{ coverage: { ...SCOPE, files: 'src/x.ts' } }]), /coverage: \{ roots, roles, files, excludes, perFile \}/, 'files is a list');
    assert.throws(() => Reflect.apply(preset.starciJestConfig, undefined, [{ coverage: { ...SCOPE, perFile: undefined } }]), /per-file floor/, 'a scope rendered without the per-file floor is refused');
    assert.throws(() => Reflect.apply(preset.starciJestConfig, undefined, [{ coverage: { ...SCOPE, perFile: { ...FLOOR, lines: 101 } } }]), /per-file floor/, 'a floor is a percent');
  } finally {
    process.chdir(previous);
    removeTree(root);
  }
});

test('no project sets a test timeout:a unit spec runs under the jest default and a world spec sets its own through useTestWorld', () => {
  const config = preset.starciJestConfig(OPTIONS);
  assert.equal(config.testTimeout, undefined);
  for (const project of config.projects) assert.equal(Reflect.get(project, 'testTimeout'), undefined, `${String(project.displayName)} keeps the jest default`);
});

test('the unit run writes the lcov Sonar imports, keeps the text summary, and renders no coverage exclusion', () => {
  assert.equal(Reflect.get(preset, 'sonarCoverageExclusions'), undefined);
  assert.equal(preset.sonarExclusions(), '**/*.spec.ts,**/*.e2e-spec.ts,**/dist/**,**/coverage/**');
  const config = preset.starciJestConfig(OPTIONS);
  assert.ok(config.coverageReporters.some((reporter) => Array.isArray(reporter) && reporter[0] === distPath('lcov.js')), 'lcov is the report Sonar imports (sonar.javascript.lcov.reportPaths)');
  assert.ok(config.coverageReporters.includes('text-summary'));
  assert.equal(config.coverageDirectory, 'coverage');
  // The scope is NOT a constant of the preset: the managed template derives it from the slot manifest (scripts/hfs/ci/coverage-scope.mjs) into the repository's jest.config.js.
  assert.equal(Reflect.get(preset, 'COVERAGE_SOURCES'), undefined);
});

const { FakeClock }: typeof import('../src/clock.ts') = require('../dist/clock.js');

test('FakeClock starts at a chosen instant and holds still until moved', () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:00.000Z');
});

test('FakeClock.advance moves the clock by a duration, forward or back', () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  clock.advance(1000);
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:01.000Z');
  clock.advance(-500);
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:00.500Z');
});

test('FakeClock.set moves the clock to a new instant', () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  clock.set('2030-06-15T12:00:00.000Z');
  assert.equal(clock.now().toISOString(), '2030-06-15T12:00:00.000Z');
});

test('FakeClock with no argument starts at the real now, once, at construction', () => {
  const before = Date.now();
  const clock = new FakeClock();
  const after = Date.now();
  const started = clock.now().getTime();
  assert.ok(started >= before && started <= after);
});

// ---- the double kit -------------------------------------------------------------------------------------------------

const { createEntityManagerKit }: typeof import('../src/entity-manager.ts') = require('../dist/entity-manager.js');
require('../dist/matchers.js'); // loads without a jest runtime

// A jest.fn stand-in with mockResolvedValue and a default implementation, enough to drive the kit outside jest.
function stubFn(implementation?: (...args: never[]) => unknown): unknown {
  const body: (...args: unknown[]) => unknown = implementation === undefined ? () => undefined : (...args) => Reflect.apply(implementation, undefined, args);
  const fn = Object.assign((...args: unknown[]): unknown => { fn.calls.push(args); return fn.impl(...args); }, {
    calls: [] as unknown[][],
    impl: body,
    mockResolvedValue(value: unknown) { fn.impl = async () => value; return fn; },
    mockImplementation(impl: (...args: unknown[]) => unknown) { fn.impl = impl; return fn; },
  });
  return fn;
}
const { mockEntityManager, fakeTransaction } = createEntityManagerKit(stubFn);

class Order { id = ''; }
class Payment { id = ''; }

test('mockEntityManager: a stubbed method answers for its entity, and an unstubbed one throws an error naming the method', async () => {
  const order = new Order();
  const em = mockEntityManager({ findOne: [Order, order] });
  assert.equal(await em.findOne(Order, { where: { id: 'a' } }), order);
  assert.deepEqual(callsOf(em.findOne), [[Order, { where: { id: 'a' } }]]);
  assert.throws(() => em.save({}), /mockEntityManager: em\.save\(\) was called but this spec did not stub it/);
  assert.throws(() => em.query('select 1'), /em\.query\(\)/);
  await assert.rejects(em.findOne(Payment, {}), /em\.findOne\(Payment\) was called but this spec stubbed em\.findOne only for Order/);
});

test('mockEntityManager: pairs of one method answer per entity, in order, and the last answer repeats; query matches its sql', async () => {
  const first = new Order();
  const second = new Order();
  const em = mockEntityManager({ findOne: [[Order, first], [Order, second], [Payment, null]], query: ['select 1', [{ n: 1 }]] });
  assert.equal(await em.findOne(Order, {}), first);
  assert.equal(await em.findOne(Order, {}), second);
  assert.equal(await em.findOne(Order, {}), second);
  assert.equal(await em.findOne(Payment, {}), null);
  assert.deepEqual(await em.query('select 1'), [{ n: 1 }]);
  await assert.rejects(em.query('select 2'), /em\.query\("select 2"\)/);
});

test('mockEntityManager: create builds an entity without a stub, the double is not thenable, a malformed stub is refused', async () => {
  const em = mockEntityManager();
  const built = em.create(Order, { id: 'o-1' });
  assert.ok(built instanceof Order);
  assert.equal(built.id, 'o-1');
  assert.equal(await Promise.resolve(em), em);
  assert.throws(() => Reflect.apply(mockEntityManager, undefined, [{ count: 3 }]), /must be \[Entity, result\]/);
});

test('fakeTransaction: runs the callback with a scoped view, records a commit and the writes it made', async () => {
  const tx = fakeTransaction(mockEntityManager({ save: [Order, new Order()], query: ['update t set a = 1', []] }));
  const seen: EntityManager[] = [];
  const result = await tx.em.transaction(async (manager) => { seen.push(manager); await manager.query('update t set a = 1'); return manager.save(Order, {}); });
  assert.ok(result instanceof Order);
  assert.notEqual(seen[0], tx.em);
  assert.deepEqual(tx.outcomes, ['commit']);
  assert.equal(tx.commits, 1);
  assert.equal(tx.rollbacks, 0);
  assert.deepEqual(tx.committedWrites.map((write) => write.method), ['query', 'save']);
  assert.deepEqual(tx.rolledBackWrites, []);
});

test('fakeTransaction: a throwing callback is rolled back, its writes are reported as discarded and the error is rethrown', async () => {
  const tx = fakeTransaction(mockEntityManager({ insert: [Order, {}], query: ['select 1', []] }));
  await assert.rejects(tx.em.transaction('SERIALIZABLE', async (manager) => { await manager.insert(Order, {}); await manager.query('select 1'); throw new Error('boom'); }), /boom/);
  await tx.em.transaction(async (manager) => manager.query('select 1'));
  assert.deepEqual(tx.outcomes, ['rollback', 'commit']);
  assert.equal(tx.rollbacks, 1);
  assert.deepEqual(tx.rolledBackWrites.map((write) => write.method), ['insert']);
  assert.deepEqual(tx.committedWrites, []);
  await assert.rejects(Reflect.apply(tx.em.transaction, tx.em, []), /needs a callback/);
});

test('fakeTransaction: a call of a migration database function is a write, a pg_catalog built-in or a plain select is a read', async () => {
  const claim = 'SELECT * FROM "public"."inbox_claim_event"($1, $2)';
  const builtin = 'SELECT * FROM "pg_catalog"."pg_notify"($1, $2)';
  const tx = fakeTransaction(mockEntityManager({ query: [[claim, [{ event_id: 'delivery-1' }]], [builtin, []], ['select 1', []]] }));
  await assert.rejects(tx.em.transaction(async (manager) => {
    await manager.query(claim, ['webhook:spec', 'delivery-1']);
    await manager.query(builtin, ['channel', 'payload']);
    await manager.query('select 1');
    throw new Error('later work failed');
  }), /later work failed/);
  assert.deepEqual(tx.rolledBackWrites, [{ method: 'query', args: [claim, ['webhook:spec', 'delivery-1']] }]);
  assert.deepEqual(tx.committedWrites, []);
});

test('fakeTransaction: a nested transaction reuses the same scoped view', async () => {
  const tx = fakeTransaction();
  const nested = await tx.em.transaction(async (outer) => outer.transaction(async (inner) => inner === outer));
  assert.equal(nested, true);
});

// ---- behavioural fakes ------------------------------------------------------------------------------------------------

const { fakeCache }: typeof import('../src/cache.ts') = require('../dist/cache.js');
const { fakeLock }: typeof import('../src/lock.ts') = require('../dist/lock.js');
const { recordingEventBus }: typeof import('../src/event-bus.ts') = require('../dist/event-bus.js');
const { recordingQueueOutbox }: typeof import('../src/queue.ts') = require('../dist/queue.js');

const PROFILE: FakeCacheKey = { name: 'member.profile', ttl: { seconds: 300 }, parse: (stored) => (typeof stored === 'object' && stored !== null ? stored : null) };

test('fakeCache: a typed entry round-trips as JSON, has a ttl, and expires when the clock advances', async () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  const cache = fakeCache(clock);
  assert.equal(await cache.get({ key: PROFILE, args: ['m-1'] }), null);
  await cache.set({ key: PROFILE, args: ['m-1'], value: { name: 'An', at: new Date('2026-01-01T00:00:00.000Z') } });
  assert.deepEqual(await cache.get({ key: PROFILE, args: ['m-1'] }), { name: 'An', at: '2026-01-01T00:00:00.000Z' });
  assert.equal(cache.has('member.profile:m-1'), true);
  assert.equal(cache.ttlOf('member.profile:m-1'), 300);
  clock.advance(299_500);
  assert.equal(cache.ttlOf({ key: PROFILE, args: ['m-1'] }), 1);
  clock.advance(500);
  assert.equal(cache.has({ key: PROFILE, args: ['m-1'] }), false);
  assert.equal(cache.ttlOf('member.profile:m-1'), null);
  assert.equal(await cache.get({ key: PROFILE, args: ['m-1'] }), null);
  assert.deepEqual(cache.keys(), []);
});

test('fakeCache: parse narrows a stored value; del and clear remove; the cache-manager shape works; a bad ttl or clock is refused', async () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  const cache = fakeCache(clock);
  await cache.set({ key: PROFILE, args: ['m-2'], value: 'not an object' });
  assert.equal(await cache.get({ key: PROFILE, args: ['m-2'] }), null);
  await cache.set('plain', { a: 1 }, 1000);
  await cache.set('forever', 1);
  assert.deepEqual(await cache.get('plain'), { a: 1 });
  assert.equal(cache.ttlOf('forever'), null);
  assert.equal(cache.has('forever'), true);
  assert.equal(await cache.get('absent'), null);
  clock.advance(1000);
  assert.equal(cache.has('plain'), false);
  await cache.del('forever');
  assert.equal(cache.has('forever'), false);
  await cache.set('x', 1, 5000);
  cache.clear();
  assert.deepEqual(cache.keys(), []);
  await assert.rejects(cache.set('bad', 1, 0), /ttl of bad must be positive/);
  assert.throws(() => Reflect.apply(fakeCache, undefined, [undefined]), /pass the FakeClock/);
});

test('fakeLock: grants, refuses a second holder, renews for the same holder, releases only the current grant, frees on ttl expiry', async () => {
  const clock = new FakeClock('2026-01-01T00:00:00.000Z');
  const lock = fakeLock(clock);
  const first = await lock.acquire({ name: 'job', holder: 'a', ttlMs: 1000 });
  assert.deepEqual(first, { name: 'job', holder: 'a', fence: 1 });
  assert.ok(first);
  assert.equal(await lock.acquire({ name: 'job', holder: 'b', ttlMs: 1000 }), null);
  assert.deepEqual(await lock.acquire({ name: 'job', holder: 'a', ttlMs: 1000 }), { name: 'job', holder: 'a', fence: 1 });
  assert.equal(lock.isHeld('job'), true);
  assert.equal(lock.holderOf('job'), 'a');
  await lock.release({ grant: { name: 'job', holder: 'b', fence: 1 } });
  assert.equal(lock.isHeld('job'), true);
  await lock.release({ grant: first });
  assert.equal(lock.isHeld('job'), false);
  assert.equal(lock.holderOf('job'), null);
  const second = await lock.acquire({ name: 'job', holder: 'b', ttlMs: 1000 });
  assert.equal(second?.fence, 2);
  clock.advance(1000);
  assert.equal(lock.isHeld('job'), false);
  assert.equal((await lock.acquire({ name: 'job', holder: 'a', ttlMs: 1000 }))?.fence, 3);
  assert.equal(lock.fenceOf('job'), 3);
  assert.equal(lock.fenceOf('other'), null);
});

test('fakeLock: an explicit `at` wins and no clock is refused without one', async () => {
  const lock = fakeLock();
  const at = new Date('2026-01-01T00:00:00.000Z');
  assert.ok(await lock.acquire({ name: 'n', holder: 'a', ttlMs: 10, at }));
  assert.equal(await lock.acquire({ name: 'n', holder: 'b', ttlMs: 10, at: new Date(at.getTime() + 5) }), null);
  assert.ok(await lock.acquire({ name: 'n', holder: 'b', ttlMs: 10, at: new Date(at.getTime() + 10) }));
  assert.equal(lock.isHeld('n'), true);
  await assert.rejects(lock.acquire({ name: 'x', holder: 'a', ttlMs: 1 }), /pass the FakeClock/);
});

class PlacedEvent { static eventName = 'order.placed'; readonly eventId: string; constructor(eventId: string) { this.eventId = eventId; } }
class ShippedEvent { static eventName = 'order.shipped'; readonly eventId: string; constructor(eventId: string) { this.eventId = eventId; } }

test('recordingEventBus: keeps one event per (name, id), remembers every publication and whether it was inside a transaction', async () => {
  const bus = recordingEventBus();
  assert.equal(bus.allInTransaction, false);
  const tx = fakeTransaction(mockEntityManager());
  const placed = new PlacedEvent('e-1');
  await tx.em.transaction(async (manager) => { await bus.publish(placed, manager); await bus.publish(placed, manager); });
  await bus.publish(new ShippedEvent('e-1'), tx.em);
  assert.equal(bus.writes.length, 3);
  assert.deepEqual(bus.events.map((event) => Reflect.get(event.constructor, 'eventName')), ['order.placed', 'order.shipped']);
  assert.deepEqual(bus.eventsOf(PlacedEvent), [placed]);
  assert.deepEqual(bus.entries.map((entry) => entry.inTransaction), [true, true, false]);
  assert.equal(bus.allInTransaction, false);
  bus.clear();
  assert.deepEqual(bus.events, []);
});

test('recordingEventBus read side: scripted pending retries, dead letters, requeue and one-shot failures', async () => {
  const bus = recordingEventBus();
  assert.equal(await bus.pendingRetries(PlacedEvent), 0);
  bus.setPendingRetries(2);
  assert.equal(await bus.pendingRetries(PlacedEvent), 2);
  const letter = { id: 'd-1', eventName: 'order.placed', eventId: 'e-1', reason: 'boom', attempts: 3 };
  bus.queueDeadLetters(letter, { ...letter, id: 'd-2', eventName: 'order.shipped' });
  assert.deepEqual(await bus.deadLetters(PlacedEvent), [letter]);
  await bus.requeue('d-1');
  assert.deepEqual(bus.requeued, ['d-1']);
  const boom = new Error('down');
  const calls: Array<[EventBusOperation, () => Promise<unknown>]> = [
    ['publish', () => bus.publish(new PlacedEvent('z'), {})],
    ['pendingRetries', () => bus.pendingRetries(PlacedEvent)],
    ['deadLetters', () => bus.deadLetters(PlacedEvent)],
    ['requeue', () => bus.requeue('d-1')],
  ];
  await Promise.all(calls.map(async ([operation, call]) => {
    bus.failNext(operation, boom);
    await assert.rejects(call(), /down/, operation);
    await call();
  }));
  bus.failNext('requeue', boom);
  bus.clear();
  assert.deepEqual([bus.requeued, bus.writes], [[], []]);
  assert.equal(await bus.pendingRetries(PlacedEvent), 0);
  await bus.requeue('after-clear');
});

const { fakeInbox }: typeof import('../src/inbox.ts') = require('../dist/inbox.js');
test('fakeInbox: the first claim of a pair wins, a repeat loses until the claim is released, a seen pair is a redelivery, one-shot failures reject once', async () => {
  const inbox = fakeInbox();
  assert.equal(await inbox.claim('acme-pay', 'e-1'), true);
  assert.equal(await inbox.claim('acme-pay', 'e-1'), false);
  assert.equal(await inbox.claim('mail', 'e-1'), true, 'the pair is (source, eventId), not the event id alone');
  assert.deepEqual(inbox.claims, [{ source: 'acme-pay', eventId: 'e-1' }, { source: 'acme-pay', eventId: 'e-1' }, { source: 'mail', eventId: 'e-1' }]);
  assert.deepEqual(inbox.claimed, [{ source: 'acme-pay', eventId: 'e-1' }, { source: 'mail', eventId: 'e-1' }]);
  await inbox.release('acme-pay', 'e-1');
  assert.deepEqual(inbox.released, [{ source: 'acme-pay', eventId: 'e-1' }]);
  assert.equal(await inbox.claim('acme-pay', 'e-1'), true, 'a released claim is processed again');
  inbox.seen('acme-pay', 'e-2');
  assert.equal(await inbox.claim('acme-pay', 'e-2'), false);
  inbox.failNext('claim', new Error('db down'));
  await assert.rejects(() => inbox.claim('acme-pay', 'e-3'), /db down/);
  assert.equal(await inbox.claim('acme-pay', 'e-3'), true, 'the failure is one-shot and the failed call claimed nothing');
  inbox.failNext('release', new Error('db down'));
  await assert.rejects(() => inbox.release('acme-pay', 'e-3'), /db down/);
  inbox.clear();
  assert.deepEqual([inbox.claims, inbox.claimed, inbox.released], [[], [], []]);
  assert.equal(await inbox.claim('acme-pay', 'e-1'), true);
});

test('recordingQueueOutbox: records every job with its manager, by queue, and fails once when scripted', async () => {
  const outbox = recordingQueueOutbox();
  assert.equal(outbox.allInTransaction, false);
  const tx = fakeTransaction(mockEntityManager());
  await tx.em.transaction(async (manager) => { await outbox.write(manager, 'mail', { to: 'a' }); });
  await outbox.write(tx.em, 'sms', { to: 'b' });
  assert.deepEqual(outbox.jobs, [{ queue: 'mail', payload: { to: 'a' } }, { queue: 'sms', payload: { to: 'b' } }]);
  assert.deepEqual(outbox.jobsOf('mail'), [{ queue: 'mail', payload: { to: 'a' } }]);
  assert.deepEqual(outbox.entries.map((entry) => entry.inTransaction), [true, false]);
  assert.equal(outbox.allInTransaction, false);
  const boom = new Error('down');
  outbox.failNext('write', boom);
  await assert.rejects(outbox.write({}, 'mail', {}), /down/);
  await outbox.write({}, 'mail', {});
  outbox.clear();
  assert.deepEqual(outbox.jobs, []);
});

test('the index exports the whole kit and the package.json declares typeorm as an optional peer only', () => {
  for (const name of ['mock', 'mockEntityManager', 'fakeTransaction', 'FakeClock', 'fakeIds', 'fakeCache', 'fakeLock', 'recordingEventBus', 'recordingQueueOutbox', 'builder']) assert.equal(typeof Reflect.get(preset, name), 'function', name);
  const pkg: { peerDependenciesMeta: { typeorm: { optional: boolean } }; dependencies?: Record<string, string> } = require('../package.json');
  assert.equal(pkg.peerDependenciesMeta.typeorm.optional, true);
  assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0);
  for (const file of ['entity-manager.js', 'ids.js', 'matchers.js', 'mock.js', 'clock.js', 'cache.js', 'lock.js', 'event-bus.js', 'queue.js', 'builders.js', 'world-runner.js', 'serial-runner.js', 'world-report.js']) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8'), /require\(["'](typeorm|@nestjs)/, `${file} pulls in no infra`);
  }
});

test('the unit metadata transformer preserves emitted JavaScript and leaves source metadata calls mapped', () => {
  const ts: typeof import('typescript') = require('typescript');
  const transformer: typeof import('../src/unit-metadata.ts') = require('../dist/unit-metadata.js');
  const source = `import { Dep } from "./dep"
declare function decorate(target: Function): void
@decorate
export class Service { constructor(readonly dep: Dep) {} }
function __metadata(_key: string, value: unknown) { return value }
__metadata("design:paramtypes", [Math.random() ? Object : String])
`;
  const options = { fileName: 'service.ts', compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true, emitDecoratorMetadata: true, isolatedModules: true, importHelpers: true, sourceMap: true } };
  const original = ts.transpileModule(source, options);
  const transformed = ts.transpileModule(source, { ...options, transformers: { after: [transformer.factory({ configSet: { compilerModule: ts } })] } });
  assert.equal(transformed.outputText, original.outputText, 'runtime behavior is byte-for-byte unchanged');
  assert.notEqual(transformed.sourceMapText, original.sourceMapText);
  assert.match(transformed.outputText, /typeof .*Dep/);
  const sourceCall = 'function __metadata(_key: string, value: unknown) { return value }; __metadata("design:paramtypes", [Math.random() ? Object : String])';
  const sourceOriginal = ts.transpileModule(sourceCall, options);
  const sourceTransformed = ts.transpileModule(sourceCall, { ...options, transformers: { after: [transformer.factory({ configSet: { compilerModule: ts } })] } });
  assert.equal(sourceTransformed.sourceMapText, sourceOriginal.sourceMapText, 'source metadata calls keep every mapping');
});

test('no file the package ships or compiles as a fixture carries an inline suppression: a type probe asserts its error from the compiler output', () => {
  const directive = new RegExp(['@ts-(expect-error|ignore|nocheck)', 'eslint-disable', '(c8|v8|istanbul) ignore', 'NOSONAR'].join('|'));
  const root = path.join(import.meta.dirname, '..');
  // the sources the build ships, the data it copies and the fixtures a type probe compiles
  const files = ['src', 'assets', 'test']
    .flatMap((folder) => fs.readdirSync(path.join(root, folder), { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.spec.ts') && entry.name !== 'package.json')
      .map((entry) => path.join(folder, entry.name)));
  assert.ok(files.includes(path.join('test', 'probe-kit.fixture')) && files.includes(path.join('assets', 'unit-metadata.generated.js')), 'the scan reaches the fixtures and the generated anchor');
  for (const name of files) assert.doesNotMatch(fs.readFileSync(path.join(root, name), 'utf8'), directive, `${name} suppresses nothing`);
});
