// proves: FE_PACKAGE_SHAPE
// proves: FE_PACKAGE_SHAPE
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { checkPackageShape } from '../runtime/scripts/hfs/architecture/package-shape.mjs';
import { tempSide, writeFiles } from './helpers/hfs-arch-fixture.mjs';

const built = {
  name: '@fixture/shared',
  scripts: { build: 'tsc -p tsconfig.build.json' },
  main: './dist/index.js',
  types: './dist/index.d.ts',
  exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' }, './css': './dist/app.css' },
};

function packageInput(t: TestContext, manifest: object, extraFiles: Record<string, string> = {}) {
  const root = tempSide(t, `a16-package-shape--`, 'fe');
  writeFiles(root, {
    'packages/shared/package.json': JSON.stringify(manifest),
    'packages/shared/src/index.ts': 'export const shared = 1;\n',
    ...extraFiles,
  });
  // Supply the package owner's resolved slot; the real checker reads and judges its manifest.
  const resolver = {
    ownerOf(file: string) {
      return file.startsWith('packages/shared/') ? { slot: 'repo.packages', root: 'packages/shared' } : null;
    },
    slot(id: string) {
      return id === 'repo.packages' ? { tier: 'package' } : null;
    },
  };
  // reason: the checker reads only config.root and graph.resolver.ownerOf/slot; a full ArchitectureConfig and HfsGraph would need a real TypeScript context.
  return { config: { root }, graph: { resolver } } as unknown as Parameters<typeof checkPackageShape>[0];
}

test(`valid package builds to dist with explicit exports`, t => {
  const report = checkPackageShape(packageInput(t, built));
  assert.deepEqual(report.violations, []);
  assert.equal(report.coverage.packages, 1);
});

test(`invalid package without a build emits FE_PACKAGE_SHAPE`, t => {
  const report = checkPackageShape(packageInput(t, { ...built, scripts: {} }));
  assert.deepEqual(report.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE']);
  assert.match(report.violations[0]!.message, /no scripts.build/);
});

test(`invalid package without exports emits FE_PACKAGE_SHAPE`, t => {
  const report = checkPackageShape(packageInput(t, { scripts: built.scripts }));
  assert.deepEqual(report.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE']);
  assert.match(report.violations[0]!.message, /declares no exports map/);
});

test(`invalid package source targets and wildcard exports emit FE_PACKAGE_SHAPE`, t => {
  const report = checkPackageShape(packageInput(t, {
    ...built,
    main: './src/index.ts',
    exports: { '.': './src/index.ts', './*': './dist/*.js' },
  }));
  assert.deepEqual(report.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE', 'FE_PACKAGE_SHAPE', 'FE_PACKAGE_SHAPE']);
});

const withEntry = {
  ...built,
  exports: { ...built.exports, './isomorphic': { types: './dist/entries/isomorphic.d.ts', default: './dist/entries/isomorphic.js' } },
};
const entryFile = { 'packages/shared/src/entries/isomorphic.ts': 'export const shared = 1;\n' };

test(`a declared extra entry built from src/entries/<name>.ts passes (contexts/code/fe/folder/second-entry.yaml)`, t => {
  const report = checkPackageShape(packageInput(t, withEntry, entryFile));
  assert.deepEqual(report.violations, []);
});

test(`a declared extra entry with no src/entries/<name>.ts file emits FE_PACKAGE_SHAPE`, t => {
  const report = checkPackageShape(packageInput(t, withEntry));
  assert.deepEqual(report.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE']);
  assert.match(report.violations[0]!.message, /src\/entries\/isomorphic\.ts does not exist/);
});

test(`an entry key whose targets are not dist/entries/<name> emits FE_PACKAGE_SHAPE`, t => {
  const report = checkPackageShape(packageInput(t, {
    ...built,
    exports: { ...built.exports, './isomorphic': { types: './dist/entries/other.d.ts', default: './dist/entries/other.js' } },
  }, entryFile));
  assert.deepEqual(report.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE', 'FE_PACKAGE_SHAPE']);
  assert.match(report.violations[0]!.message, /built from src\/entries\/isomorphic\.ts/);
});

test(`an entry key that is a nested path emits FE_PACKAGE_SHAPE; a subpath outside dist/entries is not an entry`, t => {
  const nested = checkPackageShape(packageInput(t, {
    ...built,
    exports: { ...built.exports, './deep/entry': { default: './dist/entries/entry.js' } },
  }, entryFile));
  assert.deepEqual(nested.violations.map(item => item.ruleId), ['FE_PACKAGE_SHAPE']);
  assert.match(nested.violations[0]!.message, /single kebab-case subpath/);
  // the existing './css' subpath of `built` points at dist/app.css and passes untouched
  assert.deepEqual(checkPackageShape(packageInput(t, built)).violations, []);
});
