// The level split by cost (cache/gate-cost.mts, contexts/project/cicd.md "Gate levels"): every static gate (a file read that settles in seconds against the
// committed cache) runs at every level, the fast level of a landing on dev, the pre-push hook and, for the rules a file alone decides, the staged level of the
// commit; heavy gates run once at the main cut. The law: a release check that finds a finding of a static gate the fast level would not have run is a harness
// defect. These specs hold it from the declarations, so a new family, step or per-file rule that is not placed is red here, and they prove that the fast level's
// hfs pass runs no heavy part, serving their committed records when the side they key on is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEV_LEVEL_FAMILIES, FAMILY_COST, FULL_ONLY_FAMILIES, HEAVY_HFS_PARTS, LANE_FAMILIES, STEP_COST } from '../cache/gate-cost.mjs';
import { FAST_FAMILIES, FAST_GATES, FAST_SKIPPED } from '../cache/fast-level.mjs';
import { CHECK_GRAPH } from '../cache/schedule.mjs';
import { FAMILIES } from '../cache/types.mjs';
import { git } from '../cache/git.mjs';
import { silentProgress } from '../cache/progress.mjs';
import { createDiskSession } from '../cache/session.mjs';
import { runStructurePass } from '../cache/hfs-family.mjs';
import { perFileRules, trackedFiles, type MachineFn } from '../runtime/scripts/hfs/check.mjs';
import { STAGED_FILE_RULES } from '../sync/hygiene.mjs';
import { bundledPresets } from '../sync/index.mjs';
import { analysisNode } from './check-cache-structure-support.mjs';

test('every family declares its cost, and the fast level is every static family plus the lane\'s own heavy ones', () => {
  for (const family of FAMILIES) assert.ok(FAMILY_COST[family] !== undefined, `${family} declares a cost in gate-cost.mts`);
  const statics = FAMILIES.filter((family) => FAMILY_COST[family].cost === 'static');
  for (const family of statics) assert.ok(FAST_FAMILIES.includes(family), `the static family ${family} runs at the fast level`);
  assert.deepEqual([...FAST_FAMILIES], [...DEV_LEVEL_FAMILIES]);
  assert.deepEqual([...FAST_FAMILIES].sort(), [...new Set([...statics, ...LANE_FAMILIES])].sort());
  assert.deepEqual([...FAST_FAMILIES].sort(), ['db', 'format', 'hfs', 'lint', 'secrets', 'test', 'types', 'uiaudit']);
  for (const family of FULL_ONLY_FAMILIES) assert.equal(FAMILY_COST[family].cost, 'heavy', `only a heavy family waits for the main cut: ${family}`);
  // The rules the release found red on a green fast level: the plaintext secret scan and the doc paths (hfs family), the sync and the schemas (hfs family).
  for (const family of ['hfs', 'secrets'] as const) assert.equal(FAMILY_COST[family].cost, 'static');
});

test('every step of the check graph is a family step or declares its cost; a static step runs wherever its family runs', () => {
  const familySteps = new Set<string>(FAMILIES);
  for (const spec of CHECK_GRAPH) assert.ok(familySteps.has(spec.id) || STEP_COST[spec.id] !== undefined, `the step ${spec.id} declares a cost in gate-cost.mts STEP_COST`);
  for (const [step, entry] of Object.entries(STEP_COST)) assert.ok(entry?.cost === 'heavy', `${step}: a static step would run at the fast level and must be wired there`);
});

test('the fast level\'s start line names what it runs and what it leaves to the main cut, the heavy hfs parts by name', () => {
  for (const name of ['hfs rules', 'secrets', 'format', 'db', 'types (package builds, codegen, tsc)', "the lane's own lint", "the lane's own tests (changed and related unit specs)", 'deps (the CLI)']) assert.ok(FAST_GATES.some((gate) => gate.startsWith(name)), name);
  const skipped = FAST_SKIPPED.join(', ');
  for (const part of Object.keys(HEAVY_HFS_PARTS)) assert.match(skipped, new RegExp(part, 'u'));
  for (const family of ['lint', 'wiring', 'sonar', 'build', 'audit']) assert.match(skipped, new RegExp(`\\b${family}\\b`, 'u'));
  assert.doesNotMatch(skipped, /hfs rule sweep|secrets\b|format\b/u, 'no static gate is skipped');
});

test('the staged level of the commit runs every rule a file alone decides (perFileRules) over the staged files', () => {
  const repo = { kind: 'app', profile: 'app' } as never;
  const ids = perFileRules({ repoRoot: os.tmpdir(), repo, resolver: {} as never, inScope: () => true }).map((rule) => rule.id);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.ok(Object.hasOwn(STAGED_FILE_RULES, id), `the per-file rule ${id} has its staged judgement in sync/hygiene.mts STAGED_FILE_RULES`);
});

// --- the hfs pass at the fast level ----------------------------------------------------------------------------------------------------------------------

const PORTABLE = { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] };
const declaration = { hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] } } };
const FILES: Readonly<Record<string, string>> = {
  'hfs.json': JSON.stringify(declaration),
  '.gitattributes': '* text=auto eol=lf\n',
  '.gitignore': 'node_modules/\n',
  'be/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true }, include: ['src/**/*.ts'] }),
  'be/src/notes.ts': 'export const notes = 1;\n',
  'fe/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, types: [] } }),
  'fe/apps/web/src/page.ts': 'export const page = 1;\n',
};

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-static-level-'));
  for (const [file, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['add', '-A']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'app']);
  return root;
}

/** One structure pass, `heavy` as the level sets it; counts the machine runs and the contract emits it started. */
async function pass(root: string, heavy: boolean) {
  const tracked = trackedFiles(root);
  const env = { STARCI_CACHE_HOME: path.join(root, 'node_modules', '.tool-cache') };
  const session = createDiskSession({ root, tracked, env, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  let machines = 0;
  let emits = 0;
  const machine: MachineFn = () => { machines += 1; return { ok: true, files: 1, kinds: [], violations: [], errors: [] }; };
  const emit = async () => { emits += 1; return { status: 0, signal: null, stdout: '', stderr: '' }; };
  const result = await runStructurePass(session, { repoRoot: root, tracked, hfs: true, secrets: true, presets: bundledPresets(), machine, execute: analysisNode(emit), harness: { version: '0.0.0' }, heavy });
  session.flush();
  return { machines, emits, skipped: result.heavySkipped, secrets: result.secretsReport !== null };
}

test('the fast level\'s hfs pass runs the file rules and no heavy part: it serves their committed records while they hold and leaves the rest to the main cut', { timeout: 300000 }, async (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cold = await pass(root, false);
  assert.equal(cold.machines, 0, 'no architecture machine at the fast level');
  assert.ok(cold.skipped.includes('machine (be)') && cold.skipped.includes('machine (fe)'), cold.skipped.join(', '));
  assert.ok(cold.secrets, 'the secret scan ran');
  const full = await pass(root, true);
  assert.ok(full.machines > 0, 'the full level computes the machine');
  assert.deepEqual(full.skipped, []);
  const warm = await pass(root, false);
  assert.equal(warm.machines, 0);
  assert.equal(warm.emits, 0);
  assert.deepEqual(warm.skipped, [], 'every heavy record the full level wrote still holds and is served');
  fs.appendFileSync(path.join(root, 'be/src/notes.ts'), 'export const more = 2;\n');
  git(root, ['add', '-A']);
  const moved = await pass(root, false);
  assert.equal(moved.machines, 0);
  assert.ok(moved.skipped.includes('machine (be)'), 'a changed side leaves its machine to the main cut');
  assert.ok(!moved.skipped.includes('machine (fe)'), 'the unchanged side is served from its record');
});
