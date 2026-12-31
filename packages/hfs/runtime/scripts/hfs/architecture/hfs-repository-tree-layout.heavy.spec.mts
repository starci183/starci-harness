// proves: HFS_ROOT_MARKDOWN_FORBIDDEN
// proves: HFS_ROOT_MARKDOWN_FORBIDDEN
// proves: HFS_ROOT_SRC_FORBIDDEN_FE
// proves: HFS_ROOT_SRC_FORBIDDEN_FE
// proves: HFS_STACKS_IN_SIDE
// proves: HFS_STACKS_IN_SIDE
// `slot-undeclared`, the repository tree layout of the architecture machine (scripts/hfs/architecture/hfs.mts): the Markdown of the app root, the src tree of a side, and the trees that belong to the app root alone (.starcistacks). Each case judges
// a hermetic app and compares the paths it names with the clean tree.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { FileMap, Side } from '../../../../test/helpers/side-fixture.mjs';
import { sideFixture, appDeclaration, judged } from '../../../../test/helpers/side-fixture.mjs';
import { checkHfsWithoutConfig } from './hfs.mjs';
import { byCodeUnit } from '../../lib/list.mjs';

const APP_ROOT = {
  '../.gitattributes': '* text=auto\n', '../.gitignore': 'node_modules\n', '../.github/workflows/ci.yml': 'name: ci\non: workflow_dispatch\n', '../.husky/pre-commit': 'npm run lint\n',
  '../package-lock.json': '{}\n', '../README.md': '# fixture\n', '../sonar-project.properties': 'sonar.projectKey=x\n',
};
const ROOT_FE = { ...APP_ROOT, 'eslint.config.mjs': 'export default [];\n', 'stylelint.config.mjs': 'export default {};\n' };
const APP_FE = Object.fromEntries(['next.config.ts', 'tsconfig.json', 'postcss.config.mjs'].map((name) => [`apps/web/${name}`, name.endsWith('.json') ? '{}\n' : 'export default {};\n']));
const ROOT_BE = { ...APP_ROOT, 'eslint.config.mjs': 'export default [];\n', 'tsconfig.build.json': '{}\n', '../.sops.yaml': 'creation_rules: []\n', '../.starcistacks/application-stacks.yaml': 'services: {}\n', 'jest.config.js': 'module.exports = {};\n', 'nest-cli.json': '{}\n' };
// A root entry or a folder no slot knows is check-structure's one line (HFS_SLOT_UNDECLARED), proven by its specs.
const SOURCE = 'export const value = 1;\n';

/** The files of a fixture: the app hfs.json is written beside them. */
const declared = (profile: Side, files: FileMap) => ({ '../hfs.json': `${JSON.stringify({ ...appDeclaration(profile, { apps: profile === 'be' ? [{ name: 'core', kind: 'api' }] : [{ name: 'web', kind: 'next' }] }) }, null, 2)}\n`, ...files });
const sideRun = (context: TestContext, profile: Side, files: FileMap) => judged(sideFixture(context, { profile, files: declared(profile, files) }));
/** The app-root tree findings of the app whose fe side folder the fixture is. */
const rootRun = (context: TestContext, files: FileMap) => checkHfsWithoutConfig(path.dirname(sideFixture(context, { profile: 'fe', files: declared('fe', files) })));
const paths = (report: { readonly violations: readonly { readonly ruleId: string; readonly path?: string | null | undefined }[] }, code: string) => report.violations.filter((item) => item.ruleId === code).map((item) => item.path).sort(byCodeUnit);

test(`Markdown at the app root other than the README and AGENTS.md is refused, docs Markdown is accepted`, (context) => {
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, '../NOTES.md': '# notes\n' }), 'HFS_ROOT_MARKDOWN_FORBIDDEN'), ['NOTES.md']);
  assert.deepEqual(paths(rootRun(context, { ...ROOT_FE, ...APP_FE, 'docs/notes.md': '# notes\n' }), 'HFS_ROOT_MARKDOWN_FORBIDDEN'), []);
});

test(`a src tree at the root of the front-end side is refused, the back-end side keeps one`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'fe', { ...ROOT_FE, ...APP_FE, 'src/shared/util.ts': SOURCE }), 'HFS_ROOT_SRC_FORBIDDEN_FE'), ['src']);
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, 'src/modules/domain/alpha/alpha.service.ts': SOURCE }), 'HFS_ROOT_SRC_FORBIDDEN_FE'), []);
});

test(`a stack declaration inside a side is refused, the app root keeps it`, (context) => {
  assert.deepEqual(paths(sideRun(context, 'be', { ...ROOT_BE, '.starcistacks/application-stacks.yaml': 'services: {}\n' }), 'HFS_STACKS_IN_SIDE'), ['.starcistacks']);
  assert.deepEqual(paths(sideRun(context, 'be', ROOT_BE), 'HFS_STACKS_IN_SIDE'), []);
});
