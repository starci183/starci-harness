// proves: HFS_GITIGNORE_BLOCK_DRIFT
// proves: HFS_GITIGNORE_BLOCK_DRIFT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderTargets } from '../managed/index.mjs';
import { writeTargets } from '../scaffold/write-targets.mjs';
import { managedFindings } from '../managed/managed.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';

const synced = (context: TestContext) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = structuredClone(APP);
  
  declaration.sides.be.connections = [
    { name: 'core', envPrefix: 'CORE_DB', owner: 'core', isolation: 'schema', provider: 'postgres' },
  ];
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify(declaration));
  const targets = renderTargets(declaration, PRESETS);
  writeTargets(root, targets);
  const tracked = ['hfs.json', ...targets.map(target => target.path)];
  return { root, tracked, findings: () => managedFindings({ repoRoot: root, tracked, presets: PRESETS }) };
};

test(`a changed managed ignore block fails and its render passes`, async context => {
  const { root, findings } = synced(context);
  const file = path.join(root, '.gitignore');
  const rendered = fs.readFileSync(file, 'utf8');
  assert.deepEqual(await findings(), []);
  const changed = rendered.replace('node_modules/\n', '');
  assert.notEqual(changed, rendered);
  fs.writeFileSync(file, changed);
  const found = await findings();
  assert.deepEqual(found.map(finding => [finding.code, finding.path, finding.level]), [
    ['HFS_GITIGNORE_BLOCK_DRIFT', '.gitignore', 'error'],
  ]);
  assert.match(found[0]?.message ?? '', /managed block of \.gitignore differs from its template/);
  fs.writeFileSync(file, `# application ignores\nlocal-notes/\n${rendered}\n.idea/\n`);
  assert.deepEqual(await findings(), []);
});

// Direct checker calls also expose these real mutation cases to the coverage proof analysis.
test(`a missing managed ignore block is invalid and restoring its render passes`, async context => {
  const { root, tracked } = synced(context);
  const input = { repoRoot: root, tracked, presets: PRESETS };
  const file = path.join(root, '.gitignore');
  const rendered = fs.readFileSync(file, 'utf8');
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), []);
  fs.writeFileSync(file, '# application ignores\nlocal-notes/\n');
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), ['HFS_GITIGNORE_BLOCK_DRIFT']);
  fs.writeFileSync(file, rendered);
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), []);
});

// The AGENTS.md `next dev` writes into an app under fe/apps is ignored; a root AGENTS.md, and one anywhere else, stays tracked.
test(`the managed ignore block ignores fe/apps/*/AGENTS.md and no other AGENTS.md`, context => {
  const { root } = synced(context);
  const rendered = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(rendered, /^fe\/apps\/\*\/AGENTS\.md$/mu);
  assert.doesNotMatch(rendered, /^\/?AGENTS\.md$/mu);
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  const ignored = (file: string): boolean => {
    try {
      execFileSync('git', ['check-ignore', '--quiet', '--no-index', file], { cwd: root });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(ignored('fe/apps/web/AGENTS.md'), true);
  assert.equal(ignored('fe/apps/admin/AGENTS.md'), true);
  assert.equal(ignored('AGENTS.md'), false);
  assert.equal(ignored('fe/AGENTS.md'), false);
  assert.equal(ignored('be/apps/api/AGENTS.md'), false);
});

// The design canvas (contexts/media/canvas/purpose.yaml) is tracked under .starcistacks/canvas/; the rest of .starcistacks stays denied.
test(`the managed ignore block keeps .starcistacks/canvas tracked`, context => {
  const { root } = synced(context);
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  const ignored = (file: string): boolean => {
    try {
      execFileSync('git', ['check-ignore', '--quiet', '--no-index', file], { cwd: root });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(ignored('.starcistacks/canvas/design.json'), false);
  assert.equal(ignored('.starcistacks/canvas/customers/list.html'), false);
  assert.equal(ignored('.starcistacks/canvas/shots/customers-list-1440.png'), false);
  assert.equal(ignored('.starcistacks/local/notes.txt'), true);
});

// The brand sheet (contexts/media/brand/sheet.yaml) and its reference images are tracked under .starcistacks/brand/.
test(`the managed ignore block keeps .starcistacks/brand tracked, references included`, context => {
  const { root } = synced(context);
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  const ignored = (file: string): boolean => {
    try {
      execFileSync('git', ['check-ignore', '--quiet', '--no-index', file], { cwd: root });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(ignored('.starcistacks/brand/brand.md'), false);
  assert.equal(ignored('.starcistacks/brand/illustration.yaml'), false);
  assert.equal(ignored('.starcistacks/brand/references/empty-customers.png'), false);
  assert.equal(ignored('.starcistacks/local/notes.txt'), true);
});
