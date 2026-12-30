// proves: HFS_ROOT_ENTRY_FORBIDDEN
// proves: HFS_ROOT_ENTRY_FORBIDDEN
// proves: HFS_ROOT_MARKDOWN_FORBIDDEN
// proves: HFS_ROOT_MARKDOWN_FORBIDDEN
// proves: HFS_ROOT_SRC_FORBIDDEN_FE
// proves: HFS_ROOT_SRC_FORBIDDEN_FE
// proves: HFS_SRC_LAYOUT_INVALID
// proves: HFS_SRC_LAYOUT_INVALID
// proves: HFS_MODULE_TIER_INVALID
// proves: HFS_MODULE_TIER_INVALID
// proves: HFS_WORK_IN_FE
// proves: HFS_WORK_IN_FE
// proves: HFS_STACKS_IN_SIDE
// proves: HFS_STACKS_IN_SIDE
// `slot-undeclared`, the repository tree layout of the architecture machine (scripts/hfs/architecture/hfs.mts): the root entries of a side and of the app, the back-end
// src/ and its module tiers, and the trees that belong to the app root alone (.starcistacks). Each case lets the
// machine judge a hermetic app and compares the paths it names with the clean tree.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { FileMap, Side } from './helpers/hfs-arch-fixture.mjs';
import type { ArchitectureCheckResult } from '../runtime/scripts/hfs/architecture/index.mjs';
import { archFixture, appDeclaration, runArch } from './helpers/hfs-arch-fixture.mjs';
import { checkHfsWithoutConfig } from '../runtime/scripts/hfs/architecture/hfs.mjs';
import { byCodeUnit } from '../runtime/scripts/lib/list.mjs';
import { LEGACY_WORK_DIR } from '../runtime/scripts/lib/legacy-work.mjs';

const APP_ROOT = {
  '../.gitattributes': '* text=auto\n', '../.gitignore': 'node_modules\n', '../.github/workflows/ci.yml': 'name: ci\non: workflow_dispatch\n', '../.husky/pre-commit': 'npm run lint\n',
  '../package-lock.json': '{}\n', '../README.md': '# fixture\n', '../sonar-project.properties': 'sonar.projectKey=x\n',
};
const ROOT_FE = { ...APP_ROOT, 'eslint.config.mjs': 'export default [];\n', 'stylelint.config.mjs': 'export default {};\n' };
const APP_FE = Object.fromEntries(['next.config.ts', 'tsconfig.json', 'postcss.config.mjs'].map((name) => [`apps/web/${name}`, name.endsWith('.json') ? '{}\n' : 'export default {};\n']));
const ROOT_BE = { ...APP_ROOT, 'eslint.config.mjs': 'export default [];\n', 'tsconfig.build.json': '{}\n', '../.sops.yaml': 'creation_rules: []\n', '../.starcistacks/application-stacks.yaml': 'services: {}\n', 'jest.config.js': 'module.exports = {};\n', 'nest-cli.json': '{}\n' };
const SOURCE = 'export const value = 1;\n';

/** The files of a fixture: the app hfs.json is written beside them. */
const declared = (profile: Side, files: FileMap) => ({ '../hfs.json': `${JSON.stringify({ ...appDeclaration(profile, { apps: profile === 'be' ? [{ name: 'core', kind: 'api' }] : [{ name: 'web', kind: 'next' }] }) }, null, 2)}\n`, ...files });
const sideRun = (context: TestContext, profile: Side, files: FileMap) => runArch(archFixture(context, { profile, files: declared(profile, files) }));
/** The app-root tree findings of the app whose fe side folder the fixture is. */
const rootRun = (context: TestContext, files: FileMap) => checkHfsWithoutConfig(path.dirname(archFixture(context, { profile: 'fe', files: declared('fe', files) })));
const paths = (report: Pick<ArchitectureCheckResult, 'violations'>, code: string) => report.violations.filter((item) => item.ruleId === code).map((item) => item.path).sort(byCodeUnit);

test(`a root entry of a side that no slot names is refused, a clean side is accepted`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'stray.txt': 'x\n' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), ['stray.txt']);
  assert.deepEqual(paths(sideRun(context, 'be', ROOT_BE), 'HFS_ROOT_ENTRY_FORBIDDEN'), []);
});

test(`Markdown at the app root other than the README and AGENTS.md is refused, docs Markdown is accepted`, (context) => {
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../NOTES.md': '# notes\n' }), 'HFS_ROOT_MARKDOWN_FORBIDDEN'), ['NOTES.md']);
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, 'docs/notes.md': '# notes\n' }), 'HFS_ROOT_MARKDOWN_FORBIDDEN'), []);
});

test(`an app without AGENTS.md is refused, one that has it is accepted`, (context) => {
  const missing = (files: FileMap) => paths(rootRun(context, { ...ROOT_FE, ...APP_FE, ...files }), 'HFS_ROOT_ENTRY_MISSING').filter((entry) => entry === 'AGENTS.md');
  assert.deepEqual(missing({}), ['AGENTS.md']);
  assert.deepEqual(missing({ '../AGENTS.md': '# fixture\n' }), []);
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../AGENTS.md': '# fixture\n', '../CLAUDE.md': '# fixture\n' }), 'HFS_ROOT_MARKDOWN_FORBIDDEN'), ['CLAUDE.md']);
});

test(`the LICENSE of an app lies at its root, no side holds one and no other name is taken`, (context) => {
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../LICENSE': 'MIT License\n' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), []);
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../LICENSE.txt': 'MIT License\n' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), ['LICENSE.txt']);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, LICENSE: 'MIT License\n' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), ['LICENSE']);
});

test(`a src tree at the root of the front-end side is refused, the back-end side keeps one`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'fe', { ...ROOT_FE, ...APP_FE, 'src/shared/util.ts': SOURCE }), 'HFS_ROOT_SRC_FORBIDDEN_FE'), ['src']);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/modules/domain/alpha/alpha.service.ts': SOURCE }), 'HFS_ROOT_SRC_FORBIDDEN_FE'), []);
});

test(`a back-end src child no slot knows is refused, the known children are accepted`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/utils/x.ts': SOURCE, 'src/tests/helpers/y.ts': SOURCE }), 'HFS_SRC_LAYOUT_INVALID'), ['src/tests/helpers', 'src/utils']);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/features/api/f/.keep': '', 'src/modules/domain/.keep': '', 'src/tests/world/.keep': '' }), 'HFS_SRC_LAYOUT_INVALID'), []);
});

test(`a module tier no slot names is refused, the known tiers are accepted`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/modules/bogus/alpha/index.ts': SOURCE }), 'HFS_MODULE_TIER_INVALID'), ['src/modules/bogus']);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/modules/domain/alpha/index.ts': SOURCE, 'src/modules/platform/clock/index.ts': SOURCE }), 'HFS_MODULE_TIER_INVALID'), []);
});

test(`a Work tree inside the front-end side is refused, the app root keeps it`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'fe', { ...ROOT_FE, ...APP_FE, [`${LEGACY_WORK_DIR}/master-plan.yaml`]: 'schema: starci/master-plan\n' }), 'HFS_WORK_IN_FE'), [LEGACY_WORK_DIR]);
  assert.deepEqual(paths(sideRun(context, 'fe', { ...ROOT_FE, ...APP_FE }), 'HFS_WORK_IN_FE'), []);
});

test(`a stack declaration inside a side is refused, the app root keeps it`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, '.starcistacks/application-stacks.yaml': 'services: {}\n' }), 'HFS_STACKS_IN_SIDE'), ['.starcistacks']);
  assert.deepEqual(paths(sideRun(context, 'be', ROOT_BE), 'HFS_STACKS_IN_SIDE'), []);
});

test(`statics/ is an app-root entry (slot app.statics) and is refused inside a side`, (context) => {
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../statics/illustrations/empty/customers.png': 'x' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), []);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'statics/customers.png': 'x' }), 'HFS_ROOT_ENTRY_FORBIDDEN'), ['statics']);
});
