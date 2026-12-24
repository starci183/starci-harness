import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { conceptConventionsFindings } from '../runtime/scripts/hfs/rules/concepts-conventions.mjs';
import { docFreshFindings } from '../runtime/scripts/hfs/rules/doc-fresh.mjs';
import { masterPlanFindings } from '../runtime/scripts/hfs/rules/master-plan.mjs';

// proves: HFS_CONCEPT_CONVENTIONS_MISSING
// proves: HFS_MASTER_PLAN_MISSING
// proves: HFS_DOC_PATH_MISSING

/** An app whose root .gitignore does not admit the Work files moved into .starcistacks. */
function ignoredWork(t: TestContext): string {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-ignored-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const files = {
    '.gitignore': '.starcistacks/**\n!.starcistacks/**/\n',
    '.starcistacks/concepts/README.md': '| [conventions](conventions.md) | `be/` | names |\n',
    '.starcistacks/concepts/conventions.md': '# conventions\n',
    '.starcistacks/master-plan.yaml': 'schema: starci/master-plan\n',
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: repoRoot });
  return repoRoot;
}

const says = (message: string | undefined, file: string): void => {
  assert.equal(message, `\`${file}\` exists and \`.gitignore\` ignores it (\`.gitignore:1: .starcistacks/**\`): apply the managed block, then add the file.`);
};

test('HFS_CONCEPT_CONVENTIONS_MISSING: a concept and a catalog that are on disk and ignored are named as ignored, not to be written', (t) => {
  const findings = conceptConventionsFindings({ repoRoot: ignoredWork(t), files: ['.gitignore'] });
  says(findings.find((finding) => finding.path === '.starcistacks/concepts/conventions.md')?.message, '.starcistacks/concepts/conventions.md');
  says(findings.find((finding) => finding.path === '.starcistacks/concepts/README.md')?.message, '.starcistacks/concepts/README.md');
});

test('HFS_MASTER_PLAN_MISSING: a Master Plan that is on disk and ignored is named as ignored', (t) => {
  const [finding] = masterPlanFindings({ repoRoot: ignoredWork(t), repo: { kind: 'app' }, isRoot: true, files: ['.gitignore'] });
  assert.equal(finding?.code, 'HFS_MASTER_PLAN_MISSING');
  says(finding?.message, '.starcistacks/master-plan.yaml');
});

test('HFS_DOC_PATH_MISSING: a cited file or folder that is on disk and ignored is named as ignored, an absent one stays missing', (t) => {
  const repoRoot = ignoredWork(t);
  fs.writeFileSync(path.join(repoRoot, 'README.md'), 'See `.starcistacks/master-plan.yaml`, `.starcistacks/concepts/` and `.starcistacks/gone.md`.\n');
  const findings = docFreshFindings({ repoRoot, files: ['.gitignore', 'README.md'], repo: { profile: 'app' } });
  says(findings[0]?.message, '.starcistacks/master-plan.yaml');
  says(findings[1]?.message, '.starcistacks/concepts/README.md');
  assert.match(findings[2]?.message ?? '', /cites a missing repository path \.starcistacks\/gone\.md/);
});
