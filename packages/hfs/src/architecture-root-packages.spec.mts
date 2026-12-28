import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { archFixture, runArch, ts } from './helpers/hfs-arch-fixture.mjs';
import type { FileMap, Side } from './helpers/hfs-arch-fixture.mjs';
import fs from "node:fs"
import { canonical, withCanonicalPaths, loadArchitectureConfig } from '../runtime/scripts/hfs/architecture/config.mjs';
import { buildTypeScriptContext } from '../runtime/scripts/hfs/architecture/typescript.mjs';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { withTypeScriptProgramRun } from '../runtime/scripts/hfs/typescript-programs.mjs';

test("a lint graph resolves a file once and the next graph asks the disk again", t => {
    const file = path.resolve("package.json")
    const expected = fs.realpathSync(file)
    const real = t.mock.method(fs, "realpathSync")
    for (const count of [1, 2]) {
        withCanonicalPaths(() => {
            assert.equal(canonical(file), expected)
            assert.equal(canonical(file), expected)
        })
        assert.equal(real.mock.callCount(), count)
    }
    canonical(file)
    assert.equal(real.mock.callCount(), 3)
})

// An app's ROOT workspace packages (packages/<name>, slot app.packages, whatever their name) lie outside both side
// folders, and both sides import them by their package name. The import graph reads them as first-party packages: an import through a
// package entry point (an `exports` subpath) is not an import that leaves the side and never stops the graph; an import into the
// package's source stays refused (ARCH_INTERNAL_IMPORT_OUTSIDE). An app's `@fixture/shared/workbench` crashed the front-end lint run, and
// `@fixture/shared` the back end's, because a tsconfig path alias sends the name to packages/shared/src.

test("app check HFS owns both edges of an owner cycle even on TypeScript lines", t => {
    const root = archFixture(t, { profile: "be", files: {
        "src/modules/domain/alpha/index.ts": "export { b } from '../beta/index.js'\nexport const a = 1\n",
        "src/modules/domain/beta/index.ts": "export { a } from '../alpha/index.js'\nexport const b = 2\n"
    } })
    const cycles = (surface: "all" | "check") => runArch(root, { surface }).violations.filter(item => item.ruleId === "ARCH_OWNER_CYCLE")
    const expected = cycles("all")
    assert.ok(expected.length)
    assert.deepEqual(cycles("check"), expected)
})

const SHARED_EXPORTS = {
  '.': { types: './dist/index.d.ts', default: './dist/index.js' },
  './node': { types: './dist/node/index.d.ts', default: './dist/node/index.js' },
  './workbench': { types: './dist/esm/workbench/index.d.ts', default: './dist/esm/workbench/index.js' },
};

const packageFiles = (name: string, exports: object): FileMap => ({
  [`../packages/${name}/package.json`]: JSON.stringify({ name: `@fixture/${name}`, version: '0.1.0', private: true, exports }),
  [`../packages/${name}/tsconfig.json`]: JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true }, include: ['src'] }),
  [`../packages/${name}/src/index.ts`]: 'export const shared = 1;\n',
  [`../packages/${name}/src/node/index.ts`]: 'export const node = 1;\n',
  [`../packages/${name}/src/workbench/index.ts`]: 'export const SlotView = 1;\n',
  [`../packages/${name}/src/internal/secret.ts`]: 'export const secret = 1;\n',
});

const tsconfig = (extra: object = {}) => JSON.stringify({
  compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', allowJs: true, skipLibCheck: true, noEmit: true, experimentalDecorators: true, baseUrl: '.',
    paths: {
      '@fixture/shared': ['../packages/shared/src/index.ts'],
      '@fixture/shared/*': ['../packages/shared/src/*'],
      '@fixture/widgets/*': ['../packages/widgets/src/*'],
      ...extra,
    },
  },
  include: ['src/**/*', 'apps/**/*'],
});

const WORKSPACES = ['fe/apps/*', 'packages/*'];
const SOURCE: Record<Side, string> = { be: 'apps/core/src/uses.ts', fe: 'apps/web/src/uses.ts' };

/** The graph errors of a side that imports `lines` and sits beside the root packages. */
const graphErrors = (t: Parameters<typeof archFixture>[0], side: Side, lines: string[], files: FileMap = {}, workspaces: string[] | null = WORKSPACES) => {
  const root = archFixture(t, {
    profile: side,
    files: {
      '../package.json': JSON.stringify({ name: 'fixture', private: true, ...(workspaces ? { workspaces } : {}) }),
      'tsconfig.json': tsconfig(),
      ...packageFiles('shared', SHARED_EXPORTS),
      ...packageFiles('widgets', { './workbench': { default: './dist/workbench/index.js' } }),
      [SOURCE[side]]: `${lines.join('\n')}\nexport const used = 1;\n`,
      ...files,
    },
  });
  const config = loadArchitectureConfig(root);
  const context = withTypeScriptProgramRun(() => buildTypeScriptContext(config, ts));
  return { config, errors: context.errors, root };
};

test('the root workspace packages of the app are read as first-party packages from the package.json workspaces', (t) => {
  const { config } = graphErrors(t, 'fe', []);
  assert.deepEqual((config.rootPackages ?? []).map(item => [item.name, item.relative]), [['@fixture/shared', 'packages/shared'], ['@fixture/widgets', 'packages/widgets']]);
});

test('the slot app.packages names root packages that the workspaces forgot to list, packages/modules like any other', (t) => {
  const { config } = graphErrors(t, 'be', [], packageFiles('modules', { '.': { default: './dist/index.js' } }), ['fe/apps/*']);
  assert.deepEqual((config.rootPackages ?? []).map(item => item.name), ['@fixture/modules', '@fixture/shared', '@fixture/widgets']);
  const manifest = loadSlotManifest();
  const resolver = createSlotResolver(manifest, resolveRepoDeclaration(manifest, { hfs: 3, kind: 'app', project: 'fixture', sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } }));
  for (const file of ['packages/modules/package.json', 'packages/modules/src/index.ts', 'packages/modules/src/template/index.ts', 'packages/widgets/src/index.ts']) assert.equal(resolver.classifyPath(file).slot, 'app.packages', file);
});

test('a block library is a root package by any name: the workspaces list it, and app.packages places it when they do not', (t) => {
  const blocks = packageFiles('ui-kit', { '.': { default: './dist/index.js' } });
  const listed = graphErrors(t, 'fe', [], blocks);
  assert.deepEqual((listed.config.rootPackages ?? []).map(item => item.relative), ['packages/shared', 'packages/ui-kit', 'packages/widgets']);
  const placed = graphErrors(t, 'be', [], blocks, ['fe/apps/*']);
  assert.deepEqual((placed.config.rootPackages ?? []).map(item => item.relative), ['packages/shared', 'packages/ui-kit', 'packages/widgets']);
});

test('a front-end import of a package entry point (@scope/pkg/workbench) neither leaves the side nor stops the graph', (t) => {
  const { errors } = graphErrors(t, 'fe', ["import { SlotView } from '@fixture/shared/workbench';", 'void SlotView;']);
  assert.deepEqual(errors, []);
});

test('a back-end import of the package root (@scope/pkg) neither leaves the side nor stops the graph', (t) => {
  const { errors } = graphErrors(t, 'be', ["import { shared } from '@fixture/shared';", "import { node } from '@fixture/shared/node';", 'void shared; void node;']);
  assert.deepEqual(errors, []);
});

test('an entry point is read the same when the package is not an npm workspace of the manifest but a slot places it', (t) => {
  const { errors } = graphErrors(t, 'fe', ["import { SlotView } from '@fixture/shared/workbench';", 'void SlotView;'], {}, null);
  assert.deepEqual(errors, []);
});

test('an import into the package source past its entry points stays refused, whatever alias reaches it', (t) => {
  const { errors } = graphErrors(t, 'fe', ["import { secret } from '@fixture/shared/internal/secret';", 'void secret;']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.ruleId, 'ARCH_INTERNAL_IMPORT_OUTSIDE');
  assert.equal(errors[0]?.specifier, '@fixture/shared/internal/secret');
  assert.match(errors[0]?.message ?? '', /past its package entry points; import @fixture\/shared, @fixture\/shared\/node, @fixture\/shared\/workbench instead/);
});

test('a subpath the package does not export is refused even when a source file of that name exists', (t) => {
  const { errors } = graphErrors(t, 'be', ["import { SlotView } from '@fixture/widgets/workbench';", "import { secret } from '@fixture/widgets/src/index';", 'void SlotView; void secret;']);
  assert.deepEqual(errors.map(item => [item.ruleId, item.specifier]), [['ARCH_INTERNAL_IMPORT_OUTSIDE', '@fixture/widgets/src/index']]);
});

test('a relative import into the package source leaves the side as before', (t) => {
  const { errors } = graphErrors(t, 'fe', ["import { secret } from '../../../../packages/shared/src/internal/secret';", 'void secret;']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.ruleId, 'ARCH_INTERNAL_IMPORT_OUTSIDE');
  assert.match(errors[0]?.message ?? '', /leaves the fe side for packages\/shared\/src\/internal\/secret\.ts/);
});

test('an entry point that a path alias sends outside its package is judged by the ordinary boundary', (t) => {
  const { errors, root } = graphErrors(t, 'fe', ["import { SlotView } from '@fixture/shared/workbench';", 'void SlotView;'], {
    'tsconfig.json': tsconfig({ '@fixture/shared/workbench': ['../elsewhere/workbench.ts'] }),
    '../elsewhere/workbench.ts': 'export const SlotView = 1;\n',
  });
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.ruleId, 'ARCH_INTERNAL_IMPORT_OUTSIDE');
  assert.match(errors[0]?.message ?? '', /leaves the fe side for elsewhere\/workbench\.ts/);
  assert.equal(path.basename(root), 'fe');
});

test('the whole machine builds the graph of a side that imports a package entry point (the build that stopped the lint run)', (t) => {
  const { root } = graphErrors(t, 'fe', ["import { SlotView } from '@fixture/shared/workbench';", 'void SlotView;']);
  const report = runArch(root);
  assert.deepEqual(report.errors, []);
  const refused = graphErrors(t, 'fe', ["import { secret } from '@fixture/shared/internal/secret';", 'void secret;']);
  assert.deepEqual(runArch(refused.root).errors.map(item => item.ruleId), ['ARCH_INTERNAL_IMPORT_OUTSIDE']);
});
