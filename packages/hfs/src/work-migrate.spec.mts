// proves: STACKS_MIGRATE_COLLISION, STACKS_MIGRATE_WORK_UNKNOWN
// `starci app stacks migrate` moves the retired Work folder into .starcistacks/: dry by default, byte for byte, nothing overwritten, nothing left out in
// silence, references rewritten, and a second run finds nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';
import { LEGACY_WORK_DIR as OLD } from '../runtime/scripts/lib/legacy-work.mjs';
import { gitIn } from '../stack/migrate-git.mjs';
import { applyWorkMigration, planWorkMigration, rewriteWorkReferences } from '../stack/work-migrate.mjs';
import { stacksMain } from '../stack/units-migrate.mjs';

const WORKSPACE = 'schema: work/workspace\nid: demo\nproject: demo\ndescription: The demo.\nrepositories:\n  - {role: be, name: be}\n  - {role: fe, name: fe}\n';
const BASE: Record<string, string> = {
  'hfs.json': '{"hfs": 3, "kind": "app", "project": "demo", "sides": {"be": {"apps": []}, "fe": {"apps": []}}}\n',
  '.gitignore': `node_modules/\nreports/\n.starcistacks/**\n!.starcistacks/**/\n!.starcistacks/application-stacks.yaml\n!.starcistacks/brand/**\n`,
  '.starcistacks/application-stacks.yaml': 'schema: starci/application-stacks\nstacks: {}\nenvironments: {}\n',
  '.starcistacks/brand/brand.md': `# Brand\n\nThe record is \`${OLD}/brand/index.yaml\`.\n`,
  [`${OLD}/.gitignore`]: '# managed\n/*\n!/.gitignore\n!/brand/\n!/concepts/\n!/prompts/\n',
  [`${OLD}/workspace.yaml`]: WORKSPACE,
  [`${OLD}/master-plan.yaml`]: 'schema: starci/master-plan\n',
  [`${OLD}/brand/index.yaml`]: 'schema: work/brand\n',
  [`${OLD}/concepts/README.md`]: '| [orders](orders.md) | `be/` | Orders. |\n',
  [`${OLD}/concepts/orders.md`]: '# Orders\n\nSee [voice](../prompts/shared/voice.md) and [plan](../master-plan.yaml).\n',
  [`${OLD}/prompts/shared/voice.md`]: '# Voice\n\nSee [orders](../../concepts/orders.md).\n',
  'README.md': `Concepts: \`${OLD}/concepts/\`, writing: [rules](${OLD}/prompts/README.md).\n`,
  'ext/rule.mts': `export const IN = /^\\${OLD}\\/prompts\\//u; export const NEAR = '${OLD}-old';\n`,
  'db/migrations/20260101000000_init.sql': `-- ${OLD}/concepts/orders.md\nselect 1;\n`,
};

function appOf(t: { after: (fn: () => void) => void }, extra: Record<string, string | null> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-work-migrate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ ...BASE, ...extra })) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const env = withoutGitLocalEnv(process.env);
  for (const args of [['init', '-q'], ['config', 'core.autocrlf', 'false'], ['add', '-f', '-A']]) assert.equal(spawnSync('git', args, { cwd: root, env }).status, 0, args.join(' '));
  return root;
}
const read = (root: string, file: string): string => fs.readFileSync(path.join(root, file), 'utf8');
const apply = (root: string): void => { const { plan, texts } = planWorkMigration(root); applyWorkMigration(root, plan, texts, gitIn(root)); };

test('the dry run lists every move, removal and rewritten file and changes nothing', async (t) => {
  const root = appOf(t);
  let out = '';
  assert.equal(await stacksMain(['migrate'], { cwd: root, stdout: (text: string) => { out += text; }, stderr: (text: string) => { out += text; } }), 0, out);
  for (const line of [`${OLD}/prompts/shared/voice.md -> .starcistacks/writing/shared/voice.md`, `${OLD}/concepts/orders.md -> .starcistacks/concepts/orders.md`, `${OLD}/master-plan.yaml -> .starcistacks/master-plan.yaml`,
    `${OLD}/brand/index.yaml -> .starcistacks/brand/index.yaml`, `remove   ${OLD}/workspace.yaml`, 'rewrite  README.md', 'starci app sync --execute', '20260101000000_init.sql']) assert.ok(out.includes(line), `${line}\n${out}`);
  assert.ok(fs.existsSync(path.join(root, OLD, 'concepts/orders.md')) && !fs.existsSync(path.join(root, '.starcistacks/concepts')));
  assert.equal(read(root, 'README.md'), BASE['README.md']);
});

test('--execute moves every file, rewrites the references, leaves a landed migration alone, and a second run finds nothing', (t) => {
  const root = appOf(t);
  apply(root);
  assert.ok(!fs.existsSync(path.join(root, OLD)));
  assert.equal(read(root, '.starcistacks/master-plan.yaml'), BASE[`${OLD}/master-plan.yaml`]);
  assert.equal(read(root, '.starcistacks/concepts/orders.md'), '# Orders\n\nSee [voice](../writing/shared/voice.md) and [plan](../master-plan.yaml).\n');
  assert.equal(read(root, '.starcistacks/writing/shared/voice.md'), BASE[`${OLD}/prompts/shared/voice.md`]);
  assert.equal(read(root, 'README.md'), 'Concepts: `.starcistacks/concepts/`, writing: [rules](.starcistacks/writing/README.md).\n');
  assert.equal(read(root, 'ext/rule.mts'), `export const IN = /^\\.starcistacks\\/writing\\//u; export const NEAR = '${OLD}-old';\n`);
  assert.equal(read(root, 'db/migrations/20260101000000_init.sql'), BASE['db/migrations/20260101000000_init.sql']);
  const tracked = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  assert.deepEqual(tracked.filter((file) => file.startsWith(OLD)), []);
  for (const file of ['.starcistacks/concepts/orders.md', '.starcistacks/writing/shared/voice.md', '.starcistacks/master-plan.yaml']) assert.ok(tracked.includes(file), file);
  assert.equal(spawnSync('git', ['diff', '--name-only'], { cwd: root, encoding: 'utf8' }).stdout, '', 'everything the move changed is staged');
  assert.deepEqual(planWorkMigration(root).plan, { present: false, moves: [], drops: [], rewrites: [], notes: [] });
});

test('a target with other content refuses the whole run; the same bytes are one file', (t) => {
  const clash = appOf(t, { '.starcistacks/brand/index.yaml': 'schema: other\n' });
  assert.throws(() => planWorkMigration(clash), { code: 'STACKS_MIGRATE_COLLISION' });
  assert.ok(fs.existsSync(path.join(clash, OLD, 'brand/index.yaml')));
  const same = appOf(t, { '.starcistacks/brand/index.yaml': BASE[`${OLD}/brand/index.yaml`] as string });
  apply(same);
  assert.ok(!fs.existsSync(path.join(same, OLD)));
  assert.equal(read(same, '.starcistacks/brand/index.yaml'), BASE[`${OLD}/brand/index.yaml`]);
});

test('a file with no place, a workspace.yaml that says more and an ignore file with rules of its own are each refused by name', (t) => {
  for (const [file, text, said] of [[`${OLD}/features/orders/index.yaml`, 'a: 1\n', /features\/orders/u], [`${OLD}/workspace.yaml`, `${WORKSPACE}owner: someone\n`, /`owner`/u],
    [`${OLD}/workspace.yaml`, WORKSPACE.replace('id: demo', 'id: other'), /its id is "other"/u], [`${OLD}/.gitignore`, '/*\n*.bak\n', /\*\.bak/u]] as const) {
    assert.throws(() => planWorkMigration(appOf(t, { [file]: text })), (error: { code?: string; message: string }) => error.code === 'STACKS_MIGRATE_WORK_UNKNOWN' && said.test(error.message), file);
  }
});

test('an untracked shot of the old evidence folder moves to the ignored reports/look/', (t) => {
  const root = appOf(t);
  for (const [file, text] of [['evidence/.gitignore', '*\n'], ['evidence/look/s1/a.png', 'png']] as const) {
    fs.mkdirSync(path.dirname(path.join(root, OLD, file)), { recursive: true });
    fs.writeFileSync(path.join(root, OLD, file), text);
  }
  apply(root);
  assert.equal(read(root, 'reports/look/s1/a.png'), 'png');
  assert.ok(!fs.existsSync(path.join(root, OLD)));
});

test('the sentences the scaffold wrote about the folder say what holds now', () => {
  const said = rewriteWorkReferences(`# at the app root beside be/, fe/ and ${OLD}.\n- \`${OLD}/\`: \`.gitignore\`, \`${OLD}/workspace.yaml\` project metadata and repo roles.\nBrand records live in \`${OLD}/brand/\`. \`${OLD}/workspace.yaml\` supplies\nthe id; workspace metadata remains optional.\n`);
  assert.equal(said, "# at the app root beside be/ and fe/.\n- `.starcistacks/concepts/`, `.starcistacks/master-plan.yaml`, `.starcistacks/brand/`: the product's Work (see [Work](#work)).\nThe product's Work lives in `.starcistacks/concepts/`, `.starcistacks/master-plan.yaml` and `.starcistacks/brand/`, beside the stacks. `hfs.json` names the project and its sides.\n");
});

test('a reference keeps its separators, a longer name is another folder, and a path that did not move stays as history', () => {
  const lines: number[] = [];
  const text = [`${OLD}\\prompts\\a ${OLD}/workspace.yaml ../../${OLD}/concepts. ${OLD}/ ${OLD}. ${OLD}2`, `D:/Repositories/other/${OLD}/brand/a.yaml`, `see ${OLD}/kernel-evidence/x.json`, `${OLD}/prompts-old`].join('\n');
  assert.equal(rewriteWorkReferences(text, (line) => lines.push(line)), [`.starcistacks\\writing\\a hfs.json ../../.starcistacks/concepts. .starcistacks/ .starcistacks. ${OLD}2`,
    `D:/Repositories/other/${OLD}/brand/a.yaml`, `see ${OLD}/kernel-evidence/x.json`, `${OLD}/prompts-old`].join('\n'));
  assert.deepEqual(lines, [2, 3, 4]);
});
