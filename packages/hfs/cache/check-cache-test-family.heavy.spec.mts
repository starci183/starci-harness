// The `test` family with a real Jest and the preset's runtime: the closure key comes from Jest's own resolver, a warm run runs only the specs whose closure changed, and the
// merged total equals a full run's. What the family makes of a run is proved with a double in check-cache-test-family.spec.mts.
import test, { after } from 'node:test';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createFakeSession } from './fake-session.mjs';
import { createJestEnvironment, installedSpecMerge, runTestFamily, specKey, type JestEnvironment, type JudgeCoverage, type TestFamilyResult } from './test-family.mjs';
import { hashFile } from './hash.mjs';
import { createSpecStore, sourcesOf, type SpecRecord, type SpecStore } from './spec-store.mjs';

const folders: string[] = [];
after(() => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); });
const newStore = (): SpecStore => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-store-'));
  folders.push(folder);
  return createSpecStore(folder);
};

/** The records a store keeps for the state of the files `env` was read from. */
const recordsNow = (env: JestEnvironment, app: string, store: SpecStore): SpecRecord[] => {
  const hashOf = (file: string): string | undefined => hashFile(path.join(app, file));
  return env.specs.flatMap((spec) => [...store.candidates(specKey({ spec, closure: env.closureOf(spec), configHash: env.configHash, imports: env.importsOf?.(spec), hashOf }))]);
};

// ---- the real Jest ---------------------------------------------------------------------------------------------------------------------------------------

const presetRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'jest-preset');
const presetBuilt = fs.existsSync(path.join(presetRoot, 'dist', 'spec-coverage.js')) && fs.existsSync(path.join(presetRoot, 'node_modules', 'jest'));

const SOURCES: Record<string, string> = {
  'be/src/modules/domain/alpha/alpha.service.ts': 'export class AlphaService {\n  pick(value: number): string {\n    if (value > 0) return "positive";\n    return value < 0 ? "negative" : "zero";\n  }\n}\n',
  'be/src/modules/domain/alpha/alpha.service.spec.ts': 'import { AlphaService } from "./alpha.service";\ntest("pick", () => {\n  const alpha = new AlphaService();\n  expect([alpha.pick(1), alpha.pick(-1), alpha.pick(0)]).toEqual(["positive", "negative", "zero"]);\n});\n',
  'be/src/modules/domain/beta/beta.service.ts': 'import { AlphaService } from "@modules/domain/alpha/alpha.service";\nexport class BetaService {\n  private readonly alpha = new AlphaService();\n  run(flag: boolean): string {\n    return flag ? this.alpha.pick(1) : "off";\n  }\n}\n',
  'be/src/modules/domain/beta/beta.service.spec.ts': 'import { BetaService } from "./beta.service";\ntest("run", () => {\n  const beta = new BetaService();\n  expect([beta.run(true), beta.run(false)]).toEqual(["positive", "off"]);\n});\n',
  'be/src/modules/domain/gamma/gamma.service.ts': 'export class GammaService {\n  id(): string {\n    return "gamma";\n  }\n}\n',
  'be/src/modules/domain/gamma/gamma.service.spec.ts': 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("gamma"));\n',
  'be/src/tests/tsconfig.json': JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }),
  'hfs.json': JSON.stringify({}),
};
const SCOPE = { coverage: { roots: ['src/modules/domain/*/'], roles: ['service'], excludes: [], perFile: { lines: 50, branches: 50, functions: 50, statements: 50 } } };

function realApp(scope: object = SCOPE, extra: Record<string, string> = {}): string {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-real-'));
  for (const [file, text] of Object.entries({ ...SOURCES, ...extra })) {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), text);
  }
  fs.mkdirSync(path.join(app, 'be', 'apps'), { recursive: true });
  // the app's own copy of Jest and of the preset, as `npm ci` leaves one: a package of another tree is followed by nothing, so its specs would run every time.
  // The preset's build sits outside node_modules, so that its setup files stay in each spec's closure.
  fs.cpSync(path.join(presetRoot, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
  fs.cpSync(path.join(presetRoot, 'dist'), path.join(app, 'preset', 'dist'), { recursive: true });
  fs.copyFileSync(path.join(presetRoot, 'package.json'), path.join(app, 'preset', 'package.json'));
  // `@starci/jest-preset/straight-imports`, which the family asks the app for, leads to that build.
  fs.mkdirSync(path.join(app, 'node_modules/@starci/jest-preset'), { recursive: true });
  fs.writeFileSync(path.join(app, 'node_modules/@starci/jest-preset/straight-imports.js'), 'module.exports = require("../../../preset/dist/straight-imports.js")\n');
  fs.writeFileSync(path.join(app, 'package.json'), '{}');
  fs.writeFileSync(path.join(app, 'be', 'jest.config.js'), `const config = require(${JSON.stringify(path.join(app, 'preset', 'dist', 'index.js'))}).starciJestConfig(${JSON.stringify(scope)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0], { paths: [${JSON.stringify(path.join(app, 'node_modules'))}] })
}
module.exports = config
`);
  return app;
}

/** The unsharded unit run of the same app, for its lcov. */
function fullRunLcov(app: string): string {
  const jestBin = path.join(app, 'node_modules', 'jest', 'bin', 'jest.js');
  const result = spawnSync(process.execPath, [jestBin, '--selectProjects', 'unit', '--coverage', '--ci', '--runInBand', '--coverageThreshold={}', '--coverageDirectory', path.join(app, 'be', 'coverage-whole')], { cwd: path.join(app, 'be'), encoding: 'utf8', env: { ...process.env, NODE_PATH: path.join(app, 'node_modules') } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return fs.readFileSync(path.join(app, 'be', 'coverage-whole', 'lcov.info'), 'utf8');
}

function totalsOf(lcov: string): Record<string, string> {
  return Object.fromEntries(lcov.split('end_of_record').filter((block) => block.includes('SF:')).map((block) => {
    const name = /SF:(.*)/u.exec(block)?.[1]?.trim().replaceAll('\\', '/') ?? '';
    return [name, ['LF', 'LH', 'FNF', 'FNH', 'BRF', 'BRH'].map((tag) => `${tag}=${new RegExp(`^${tag}:(\\d+)`, 'mu').exec(block)?.[1]}`).join(' ')];
  }));
}

/**
 * Whether `file`, a closure entry (a path relative to the app root, posix), is a file of the domain module `name` of the app: `name` is a whole path segment
 * under `be/src/modules/domain`. An entry that leaves the app (`../..`, the jest-preset's own setup file) is not the app's module whatever the folders above
 * the app are called: a lane worktree named `h-lane-cli-alpha-275` once failed this spec because its path held the text `alpha`.
 */
function inModule(file: string, name: string): boolean {
  const segments = file.split('/');
  return segments[0] !== '..' && !path.isAbsolute(file) && segments.slice(0, 5).join('/') === `be/src/modules/domain/${name}`;
}

test('inModule matches the module folder of the app by path segment, never text of a folder above the app', () => {
  const lane = '../../../h-lane-cli-alpha-275/packages/jest-preset/dist/matchers.js';
  assert.equal(inModule(lane, 'alpha'), false, 'a lane folder named alpha is not the alpha module');
  assert.equal(inModule('../../alpha/node_modules/x/index.js', 'alpha'), false);
  assert.equal(inModule('C:/lanes/alpha/matchers.js', 'alpha'), false);
  assert.equal(inModule('be/src/modules/domain/alpha/alpha.service.ts', 'alpha'), true, 'the real case: a file of the alpha module');
  assert.equal(inModule('be/src/modules/domain/alpha/inner/deep.ts', 'alpha'), true);
  assert.equal(inModule('be/src/modules/domain/alphabet/alpha.service.ts', 'alpha'), false, 'a folder whose name only starts with alpha');
  assert.equal(inModule('be/src/shared/alpha.ts', 'alpha'), false);
  // gamma's closure with a lane folder named alpha passes; the same closure with the alpha module in it fails.
  assert.equal(['be/src/modules/domain/gamma/gamma.service.ts', lane].some((file) => inModule(file, 'alpha')), false);
  assert.equal(['be/src/modules/domain/gamma/gamma.service.ts', lane, 'be/src/modules/domain/alpha/alpha.service.ts'].some((file) => inModule(file, 'alpha')), true);
});

test('with a real Jest: closures come from its resolver and mapper, warm runs re-run only the changed closure, and the merged total equals the full run', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp();
  try {
    const requests: HeavyNodeRequest[] = [];
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: async request => { requests.push(request); return nativeTestNode(request); } });
    assert.equal(requests[0]?.kind, 'test');
    assert.ok(requests[0]?.args.includes('--listTests'));
    assert.deepEqual(env.specs, ['alpha', 'beta', 'gamma'].map((name) => `be/src/modules/domain/${name}/${name}.service.spec.ts`));
    // beta imports alpha through the @modules alias of the project's moduleNameMapper: alpha is in beta's closure.
    assert.ok(env.closureOf(env.specs[1] as string).includes('be/src/modules/domain/alpha/alpha.service.ts'));
    assert.ok(!env.closureOf(env.specs[2] as string).some((file) => inModule(file, 'alpha')));
    assert.ok(env.closureOf(env.specs[0] as string).includes('be/src/modules/domain/alpha/alpha.service.spec.ts') === false);
    assert.ok(env.closureOf(env.specs[0] as string).some((file) => file.endsWith('matchers.js')), 'the setup file of the unit project is in every closure');
    assert.ok(env.closureOf(env.specs[0] as string).every((file) => !file.includes('node_modules')));
    assert.match(env.configHash, /^[0-9a-f]{64}$/u);

    const files = (): Record<string, string> => Object.fromEntries(Object.entries(SOURCES).map(([file]) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const merge = installedSpecMerge(app, path.join(app, 'preset', 'package.json'));
    const proof: JudgeCoverage = (lcov) => {
      const bad = Object.entries(totalsOf(fs.readFileSync(lcov, 'utf8'))).filter(([, line]) => /LF=(\d+) LH=(?!\1\b)/u.test(line));
      return { ok: bad.length === 0, findings: bad.map(([name, line]) => ({ code: 'BE_COVERAGE_BELOW', path: name, message: line })) };
    };
    const store = newStore();
    const runReal = async (): Promise<TestFamilyResult> => runTestFamily({ session: { ...createFakeSession({ files: files() }), root: app }, jest: env, side: 'be', merge, judge: proof, store });

    const first = await runReal();
    assert.ok(requests.some(request => request.kind === 'test' && request.args.includes('--coverage') && typeof request.env?.['STARCI_SPEC_COVERAGE_DIR'] === 'string'));
    assert.deepEqual(first.failed, []);
    assert.deepEqual(first.ran, env.specs);
    const whole = totalsOf(fullRunLcov(app));
    const merged = totalsOf(fs.readFileSync(first.lcov as string, 'utf8'));
    assert.deepEqual(merged, whole, 'the merged total of the per-spec records equals the unsharded run, per file');
    assert.equal(first.threshold?.ok, true, JSON.stringify(first.threshold));

    const warm = await runReal();
    assert.deepEqual(warm.ran, []);
    assert.deepEqual(totalsOf(fs.readFileSync(warm.lcov as string, 'utf8')), whole);

    // Touch alpha's source (a comment): alpha's and beta's specs re-run, gamma's does not.
    fs.appendFileSync(path.join(app, 'be/src/modules/domain/alpha/alpha.service.ts'), '// touched\n');
    const touched = await runReal();
    assert.deepEqual(touched.ran, env.specs.slice(0, 2));
    assert.deepEqual(touched.reused, [env.specs[2]]);
    assert.deepEqual(totalsOf(fs.readFileSync(touched.lcov as string, 'utf8')), totalsOf(fullRunLcov(app)), 'the partial run merged with the kept records equals a full run of the touched tree');

    // A spec that fails stores nothing and the total is not judged.
    fs.writeFileSync(path.join(app, 'be/src/modules/domain/gamma/gamma.service.spec.ts'), 'import { GammaService } from "./gamma.service";\ntest("id", () => expect(new GammaService().id()).toBe("other"));\n');
    const broken = await runReal();
    assert.deepEqual(broken.failed, [env.specs[2]]);
    assert.deepEqual(recordsNow(env, app, store).map((record) => record.spec), env.specs.slice(0, 2));
    assert.equal(broken.threshold, undefined);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

/** A module behind a barrel: the cart asks the barrel for the price alone. */
const BARREL = 'be/src/modules/domain/shop/index.ts';
const BARREL_SOURCES: Record<string, string> = {
  [BARREL]: 'export { priceOf } from "./price";\nexport { report } from "./report";\n',
  'be/src/modules/domain/shop/price.ts': 'export const priceOf = (): number => 1;\n',
  'be/src/modules/domain/shop/report.ts': 'export const report = (): string => "all";\n',
  'be/src/modules/domain/cart/cart.service.ts': 'import { priceOf } from "@modules/domain/shop";\nexport class CartService {\n  total(count: number): number {\n    return count * priceOf();\n  }\n}\n',
  'be/src/modules/domain/cart/cart.service.spec.ts': 'import { CartService } from "./cart.service";\ntest("total", () => expect(new CartService().total(2)).toBeGreaterThan(0));\n',
  'be/src/modules/domain/cart/mocked.spec.ts': 'import { CartService } from "./cart.service";\njest.mock("./cart.helper", () => ({}), { virtual: true });\ntest("total", () => expect(new CartService().total(2)).toBeGreaterThan(0));\n',
};

test('with a real Jest: the key of a spec holds the file a name comes from, not the barrel, and a spec with a mock holds the barrel', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp(SCOPE, BARREL_SOURCES);
  try {
    const keysNow = async (): Promise<string[]> => {
      const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
      const hashOf = (file: string): string | undefined => (fs.existsSync(path.join(app, file)) ? fs.readFileSync(path.join(app, file), 'utf8') : undefined);
      return ['cart.service', 'mocked'].map((name) => {
        const spec = `be/src/modules/domain/cart/${name}.spec.ts`;
        return specKey({ spec, closure: env.closureOf(spec), configHash: env.configHash, imports: env.importsOf?.(spec), hashOf });
      });
    };
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    const shop = (name: string): string[] => env.closureOf(`be/src/modules/domain/cart/${name}.spec.ts`).filter((file) => inModule(file, 'shop')).map((file) => path.posix.basename(file));
    assert.deepEqual(shop('cart.service'), ['price.ts']);
    assert.deepEqual(shop('mocked'), ['index.ts', 'price.ts', 'report.ts']);

    const [plain, mocked] = await keysNow();
    fs.appendFileSync(path.join(app, 'be/src/modules/domain/shop/report.ts'), '// touched\n');
    const [plainAfter, mockedAfter] = await keysNow();
    assert.equal(plainAfter, plain, 'a neighbour behind the barrel is not what the spec loads');
    assert.notEqual(mockedAfter, mocked);

    fs.writeFileSync(path.join(app, 'be/src/modules/domain/shop/other.ts'), 'export const priceOf = (): number => 2;\n');
    fs.writeFileSync(path.join(app, BARREL), 'export { priceOf } from "./other";\nexport { report } from "./report";\n');
    assert.notEqual((await keysNow())[0], plain, 'the barrel hands the name on from another file');

    const files = Object.fromEntries(Object.keys({ ...SOURCES, ...BARREL_SOURCES }).map((file) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const fresh = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    const store = newStore();
    const result = await runTestFamily({ store, session: { ...createFakeSession({ files }), root: app }, jest: fresh, side: 'be', merge: installedSpecMerge(app, path.join(app, 'preset', 'package.json')), judge: () => ({ ok: true, findings: [] }) });
    assert.deepEqual(result.failed, []);
    const record = recordsNow(fresh, app, store).find((entry) => entry.spec.endsWith('cart.service.spec.ts'));
    const loaded = JSON.stringify([record?.reads, record === undefined ? null : sourcesOf(record)]);
    assert.ok(record !== undefined, 'the spec leaves a record');
    assert.doesNotMatch(loaded, /shop\/(?:index|report)\.ts/u, 'and the run itself loaded neither the barrel nor the neighbour');
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

/** A root workspace package (contexts/app/stack.md) beside the back end: its specs run in a second unit project rooted at the app root. */
const PACKAGE_SOURCES: Record<string, string> = {
  'packages/sdk/package.json': JSON.stringify({ name: '@demo/sdk', private: true }),
  'packages/sdk/src/index.ts': 'export { pick } from "./pick";\n',
  'packages/sdk/src/pick.ts': 'export const pick = (flag: boolean): string => (flag ? "yes" : "no");\n',
  'packages/sdk/src/pick.spec.ts': 'import { pick } from "./pick";\ntest("pick", () => expect([pick(true), pick(false)]).toEqual(["yes", "no"]));\n',
};
const PACKAGES_SCOPE = { ...SCOPE, packages: { folders: ['packages/sdk'], files: ['packages/sdk/src/**/*.ts'], excludes: ['packages/sdk/src/**/index.ts'] } };

test('with a real Jest: the specs of a root package are discovered, keyed by their own closure and recorded with app-relative sources beside the back end ones', { skip: presetBuilt ? false : 'jest-preset is not built or installed' }, async () => {
  const app = realApp(PACKAGES_SCOPE, PACKAGE_SOURCES);
  try {
    const env = await createJestEnvironment({ appRoot: app, side: 'be', jestFrom: path.join(app, 'package.json'), execute: nativeTestNode });
    assert.deepEqual(env.specs, [...['alpha', 'beta', 'gamma'].map((name) => `be/src/modules/domain/${name}/${name}.service.spec.ts`), 'packages/sdk/src/pick.spec.ts'].sort());
    const own = env.specs.find((spec) => spec.startsWith('packages/')) as string;
    assert.ok(env.closureOf(own).includes('packages/sdk/src/pick.ts'), 'the closure of the package spec comes from the resolver of its own project');
    assert.ok(env.closureOf(own).some((file) => file.endsWith('matchers.js')), 'the setup file of its project is in its closure');
    const files = (): Record<string, string> => Object.fromEntries(Object.keys({ ...SOURCES, ...PACKAGE_SOURCES }).map((file) => [file, fs.readFileSync(path.join(app, file), 'utf8')]));
    const merge = installedSpecMerge(app, path.join(app, 'preset', 'package.json'));
    const judge: JudgeCoverage = () => ({ ok: true, findings: [] });
    const store = newStore();
    const run = async (): Promise<TestFamilyResult> => runTestFamily({ session: { ...createFakeSession({ files: files() }), root: app }, jest: env, side: 'be', merge, judge, store });
    const first = await run();
    assert.deepEqual(first.failed, []);
    assert.deepEqual(Object.keys(sourcesOf(recordsNow(env, app, store).find((record) => record.spec === own) as SpecRecord)), ['packages/sdk/src/pick.ts']);
    assert.match(fs.readFileSync(first.lcov as string, 'utf8'), /^SF:packages\/sdk\/src\/pick\.ts$/mu, 'the merged lcov names the package file from the repository root, with forward slashes and no leading ..');
    fs.appendFileSync(path.join(app, 'packages/sdk/src/pick.ts'), '// touched\n');
    assert.deepEqual((await run()).ran, [own], 'a change to the package re-runs its spec alone');
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});
