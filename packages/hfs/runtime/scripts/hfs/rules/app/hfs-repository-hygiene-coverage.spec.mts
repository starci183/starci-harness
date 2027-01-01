// proves: HFS_REPO_LOCAL_CHECK
// proves: HFS_REPO_LOCAL_CHECK
// proves: HFS_LINT_SUPPRESSION_FILE
// proves: HFS_LINT_SUPPRESSION_FILE
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoLocalCheckFindings } from './repo-local-checks.mjs';
import { lintSuppressionFindings } from '../ci/lint-suppression.mjs';

function repository(t: TestContext, entries: Record<string, string>) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-repository-hygiene-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(entries)) {
    const target = path.join(repoRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return { repoRoot, files: Object.keys(entries), repo: {} };
}

test(`invalid repository-local checks and lint plugins are refused`, (t) => {
  const context = repository(t, {
    'scripts/check-schema.mjs': 'export {};\n',
    'tools/check-flow.cjs': 'module.exports = {};\n',
    'be/eslint-plugin-private/index.mjs': 'export default {};\n',
    'fe/lint-rules/readonly.mjs': 'export default {};\n',
    'eslint-local-plugin/index.mjs': 'export default {};\n',
    'eslint-local-rules.mjs': 'export default {};\n',
    'package.json': JSON.stringify({ scripts: { check: 'node scripts/check-schema.mjs' } }),
  });
  const findings = repoLocalCheckFindings(context);
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), [
    ['HFS_REPO_LOCAL_CHECK', 'scripts/check-schema.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'tools/check-flow.cjs'],
    ['HFS_REPO_LOCAL_CHECK', 'be/eslint-plugin-private/index.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'fe/lint-rules/readonly.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'eslint-local-plugin/index.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'eslint-local-rules.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'package.json'],
  ]);
});

test(`a check under any name that says so is refused outside ext/rules/project, and an undeclared file of it is refused`, (t) => {
  const context = repository(t, {
    'ext/manifest.json': JSON.stringify({ schema: 'starci/project-ext', api: 1, checks: [{ id: 'tool-names', run: 'ext/rules/project/tool-names.mts', why: 'no retired tool id' }] }),
    'scripts/tool-names-check.mjs': 'export {};\n',
    'scripts/flow_check.cjs': 'module.exports = {};\n',
    'scripts/ids.check.mjs': 'export {};\n',
    'scripts/checks-all.sh': 'exit 0\n',
    'tools/seed-checker.ts': 'export {};\n',
    'scripts/integration/schema-check.mjs': 'export {};\n',
    'ext/rules/project/orphan.mts': 'export {};\n',
    'ext/rules/project/tool-names.mts': 'export {};\n',
    'package.json': JSON.stringify({ scripts: { 'tool-names:check': 'node ext/rules/project/tool-names.mts', 'ids:check': 'node ./scripts/ids.check.mjs --all', 'orphan': 'node ext/rules/project/orphan.mts' } }),
  });
  assert.deepEqual(repoLocalCheckFindings(context).map((finding) => [finding.code, finding.path]), [
    ['HFS_REPO_LOCAL_CHECK', 'scripts/tool-names-check.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'scripts/flow_check.cjs'],
    ['HFS_REPO_LOCAL_CHECK', 'scripts/ids.check.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'scripts/checks-all.sh'],
    ['HFS_REPO_LOCAL_CHECK', 'tools/seed-checker.ts'],
    ['HFS_REPO_LOCAL_CHECK', 'scripts/integration/schema-check.mjs'],
    ['HFS_REPO_LOCAL_CHECK', 'ext/rules/project/orphan.mts'],
    ['HFS_REPO_LOCAL_CHECK', 'package.json'],
    ['HFS_REPO_LOCAL_CHECK', 'package.json'],
  ]);
  const messages = repoLocalCheckFindings(context).map((finding) => String(finding.message));
  assert.match(messages[0] ?? '', /a project check is a file of ext\/rules\/project\/ that ext\/manifest\.json checks declares/u);
  assert.match(messages[6] ?? '', /ext\/rules\/project\/orphan\.mts is a project program but ext\/manifest\.json checks does not declare it/u);
  assert.match(messages[7] ?? '', /script ids:check runs a repository-local check/u);
  assert.match(messages[8] ?? '', /script orphan runs a repository-local check/u);
});

test('`repo-local-check` distinguishes program paths from HFS rules and flags a stray program and its shortcut', (t) => {
  const context = repository(t, {
    'ext/manifest.json': JSON.stringify({ schema: 'starci/project-ext', api: 1, checks: [{ id: 'shape', run: 'ext/rules/project/shape.mts', why: 'shape' }] }),
    'ext/rules/project/shape.mts': '',
    'ext/rules/hfs/shape.mts': '',
    'ext/rules/project/loose.mts': '',
    'package.json': JSON.stringify({ scripts: { shape: 'node ext/rules/project/shape.mts', loose: 'node ./ext/rules/project/loose.mts' } }),
  });
  assert.deepEqual(repoLocalCheckFindings(context).map((finding) => finding.path), ['ext/rules/project/loose.mts', 'package.json']);
});

test(`a declared project check, the script that runs it and names that only start with check are lawful`, (t) => {
  const context = repository(t, {
    'ext/manifest.json': JSON.stringify({ schema: 'starci/project-ext', api: 1, checks: [{ id: 'tool-names', run: 'ext/rules/project/tool-names.mts', why: 'no retired tool id' }] }),
    'ext/rules/project/tool-names.mts': 'export {};\n',
    'scripts/checkout.mjs': 'export {};\n',
    'scripts/checkpoint-sync.mjs': 'export {};\n',
    'tools/check-box.md': '# notes\n',
    'fe/src/check-box.tsx': 'export {};\n',
    'package.json': JSON.stringify({ scripts: { 'tool-names:check': 'node ext/rules/project/tool-names.mts', checkout: 'node scripts/checkout.mjs' } }),
  });
  assert.deepEqual(repoLocalCheckFindings(context), []);
});

test(`valid operational scripts delegate checks to the runtime`, (t) => {
  const context = repository(t, {
    'scripts/rotate-logs.mjs': 'export {};\n',
    'tools/seed.mjs': 'export {};\n',
    'package.json': JSON.stringify({ scripts: { check: 'starci app check', 'logs:rotate': 'node scripts/rotate-logs.mjs' } }),
    'node_modules/eslint-plugin-third-party/index.mjs': 'export default {};\n',
  });
  assert.deepEqual(repoLocalCheckFindings(context).filter((finding) => finding.code === 'HFS_REPO_LOCAL_CHECK'), []);
  assert.deepEqual(repoLocalCheckFindings(context), []);
});

test(`invalid lint suppression files, scripts, flags and config are refused`, (t) => {
  const context = repository(t, {
    'eslint.suppressions.json': '{}\n',
    'be/eslint-suppressions.json': '{}\n',
    'fe/eslint.suppressions.config.mjs': 'export default {};\n',
    'eslint.config.mjs': "export default [{ linterOptions: { suppressions: './eslint.suppressions.json' } }];\n",
    'package.json': JSON.stringify({ scripts: {
      'lint:suppressions': 'eslint .',
      'lint:all': 'eslint --suppress-all .',
      'lint:rule': 'eslint --suppress-rule example .',
      'lint:location': 'eslint --suppressions-location cache.json .',
      'lint:prune': 'eslint --prune-suppressions .',
    } }),
  });
  const findings = lintSuppressionFindings(context);
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), [
    ['HFS_LINT_SUPPRESSION_FILE', 'eslint.suppressions.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'be/eslint-suppressions.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'fe/eslint.suppressions.config.mjs'],
    ['HFS_LINT_SUPPRESSION_FILE', 'eslint.config.mjs'],
    ['HFS_LINT_SUPPRESSION_FILE', 'package.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'package.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'package.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'package.json'],
    ['HFS_LINT_SUPPRESSION_FILE', 'package.json'],
  ]);
});

test(`valid lint config and scripts keep every finding visible`, (t) => {
  const context = repository(t, {
    'eslint.config.mjs': "export default [{ linterOptions: { reportUnusedDisableDirectives: 'error' } }];\n",
    'package.json': JSON.stringify({ scripts: { lint: 'eslint --max-warnings=0 .', 'lint:fix': 'starci app check --gate lint --fix' } }),
    'node_modules/eslint.suppressions.json': '{}\n',
  });
  assert.deepEqual(lintSuppressionFindings(context).filter((finding) => finding.code === 'HFS_LINT_SUPPRESSION_FILE'), []);
  assert.deepEqual(lintSuppressionFindings(context), []);
});
