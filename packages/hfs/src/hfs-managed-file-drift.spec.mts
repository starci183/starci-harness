// proves: HFS_MANAGED_FILE_DRIFT
// proves: HFS_MANAGED_FILE_DRIFT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderRepo } from '../managed/index.mjs';
import { writeTargets } from '../scaffold/write-targets.mjs';
import { managedFindings } from '../managed/managed.mjs';
import { APP, PRESETS } from './helpers/hfs-cli-fixture.mjs';

const synced = async (context: TestContext) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = structuredClone(APP);
  
  declaration.sides.be.connections = [
    { name: 'core', envPrefix: 'CORE_DB', owner: 'core', isolation: 'schema', provider: 'postgres' },
  ];
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify(declaration));
  const { targets } = await renderRepo(root, { presets: PRESETS });
  writeTargets(root, targets);
  const tracked = ['hfs.json', ...targets.map(target => target.path)];
  return { root, tracked, findings: () => managedFindings({ repoRoot: root, tracked, presets: PRESETS }) };
};

test(`an edited managed hook fails and restoring its render passes`, async context => {
  const { root, findings } = await synced(context);
  const file = path.join(root, '.husky/pre-push');
  const rendered = fs.readFileSync(file, 'utf8');
  assert.deepEqual(await findings(), []);
  fs.writeFileSync(file, `${rendered}echo additional-step\n`);
  const found = await findings();
  assert.deepEqual(found.map(finding => [finding.code, finding.path, finding.level]), [
    ['HFS_MANAGED_FILE_DRIFT', '.husky/pre-push', 'error'],
  ]);
  assert.equal(found[0]!.message, '.husky/pre-push differs from its template; apply the diff (harness contexts/update/app/take-version.yaml)');
  assert.match(found[0]!['difference'] as string, /^--- a\/\.husky\/pre-push\n[\s\S]*\n-echo additional-step$/);
  fs.writeFileSync(file, rendered);
  assert.deepEqual(await findings(), []);
});

// Direct checker calls also expose these real mutation cases to the coverage proof analysis.
test(`an edited managed formatter ignore file is invalid and restoring its render passes`, async context => {
  const { root, tracked } = await synced(context);
  const input = { repoRoot: root, tracked, presets: PRESETS };
  const file = path.join(root, '.prettierignore');
  const rendered = fs.readFileSync(file, 'utf8');
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), []);
  fs.writeFileSync(file, `${rendered}src/\n`);
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), ['HFS_MANAGED_FILE_DRIFT']);
  fs.writeFileSync(file, rendered);
  assert.deepEqual((await managedFindings(input)).map(finding => finding.code), []);
});

test('a missing managed file shows its whole expected text, and writing that text settles it', async context => {
  const { root, findings } = await synced(context);
  const file = path.join(root, '.husky/pre-push');
  const rendered = fs.readFileSync(file, 'utf8');
  fs.rmSync(file);
  const [missing, ...rest] = await findings();
  assert.deepEqual(rest, []);
  assert.equal(missing!.message, '.husky/pre-push is missing; create it with the text below');
  assert.equal(missing!['difference'], rendered);
  fs.writeFileSync(file, missing!['difference'] as string);
  assert.deepEqual(await findings(), []);
});

test('a managed file whose condition no longer holds is named with its reason, to be deleted', async context => {
  const { root, findings } = await synced(context);
  const file = path.join(root, '.github/workflows/k3s-deploy.yml');
  fs.writeFileSync(file, 'name: k3s-deploy\n');
  const found = await findings();
  assert.deepEqual(found.map(finding => [finding.code, finding.path]), [['HFS_MANAGED_FILE_DRIFT', '.github/workflows/k3s-deploy.yml']]);
  assert.match(found[0]!.message, /is no longer used: .*; delete it$/);
});
