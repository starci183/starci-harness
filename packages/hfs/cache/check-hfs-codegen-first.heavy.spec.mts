// The app's wire types are generated before the hfs rules judge them (FE_WIRE_GENERATED, `fe-wire-generated`): the generated output is gitignored, so the first check in a fresh worktree
// would be red for a tree whose code is right. The `prepare` step (cache/prepare.mts) runs the declared `codegen` when its stamp is
// stale or an output is absent, skips it otherwise, and leaves a failed generation to the `types` step.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { silentProgress } from './progress.mjs';
import { generatedFilesOf } from './codegen.mjs';
import { createDiskSession } from './session.mjs';
import { prepareInputs } from './prepare.mjs';
import { runAnalysesStep, runStructureStep, type AppPassParts, type AppRunInput } from './run.mjs';
import type { CommandRun } from './steps.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { nodeApart } from '../test/fixtures/node-apart.mts';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { appRepo, FILES, GENERATED, PORTABLE } from '../test/helpers/check-cache-structure-support.mjs';

const WITH_CODEGEN: Record<string, string> = { ...FILES, 'package.json': `${JSON.stringify({ name: 'demo', scripts: { codegen: 'node codegen.mjs' } })}\n` };

/** The analyses of a side and the rules run in their real child without blocking, so both sides and the tests below run side by side; the pass starts nothing else that is under test. */
const analyses: HeavyNodeRun = async (request) => (/(?:side-analysis|structure-judge)-worker\.mjs$/u.test(request.args[0] ?? '') ? nodeApart(request) : { status: 0, signal: null, stdout: '', stderr: '' });

/** One structure step over `root`; the command port writes the generated file (or fails) and logs when it ran relative to the pass. */
async function step(root: string, home: string, options: { fail?: boolean } = {}): Promise<{ calls: string[]; before: boolean[]; parts: AppPassParts }> {
  const tracked = trackedFiles(root);
  const session = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const parts: AppPassParts = {};
  const calls: string[] = [];
  const before: boolean[] = [];
  const command: CommandRun = async () => {
    calls.push('codegen');
    before.push(parts.pass === undefined);
    if (options.fail) return { status: 1, stdout: '', stderr: 'schema unreadable\n' };
    fs.mkdirSync(path.dirname(path.join(root, GENERATED)), { recursive: true });
    fs.writeFileSync(path.join(root, GENERATED), 'export const generated = 1;\n');
    return { status: 0, stdout: '', stderr: '' };
  };
  const input: AppRunInput = { repoRoot: root, tracked, session, selected: new Set(['hfs']), presets: bundledPresets(), harness: { version: '0.0.0' }, execute: analyses, prepared: await prepareInputs({ session, repoRoot: root, tracked, env: { STARCI_CACHE_HOME: home }, run: command }) };
  await runStructureStep(input, await runAnalysesStep(input), parts);
  return { calls, before, parts };
}

// Each test has an app of its own.
describe('the codegen before the structure pass', { concurrency: 3 }, () => {
  test('the structure step runs the app codegen first when the generated output is absent, and not again while stamp and outputs hold', async (t) => {
    const root = appRepo(t, WITH_CODEGEN);
    const home = path.join(root, '.home');
    fs.rmSync(path.join(root, GENERATED));
    const first = await step(root, home);
    assert.deepEqual(first.calls, ['codegen'], 'a fresh tree has no generated types: codegen runs');
    assert.deepEqual(first.before, [true], 'it ran before the structure pass produced anything');
    assert.ok(fs.existsSync(path.join(root, GENERATED)), 'the rules then judge the real disk, which holds the output');
    assert.ok(first.parts.pass !== undefined);
    const second = await step(root, home);
    assert.deepEqual(second.calls, [], 'a fresh stamp and present outputs skip it');
    fs.rmSync(path.join(root, GENERATED));
    assert.deepEqual((await step(root, home)).calls, ['codegen'], 'an absent output runs it again');
  });

  test('a stale stamp (a changed schema input) runs the codegen again; a failed one does not stop the pass', async (t) => {
    const root = appRepo(t, WITH_CODEGEN);
    const home = path.join(root, '.home');
    await step(root, home);
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'demo', scripts: { codegen: 'node codegen.mjs --changed' } })}\n`);
    const stale = await step(root, home, { fail: true });
    assert.deepEqual(stale.calls, ['codegen'], 'a changed input re-runs the generation');
    assert.ok(stale.parts.pass !== undefined, 'a failed generation is the types step to report; the structure pass still ran');
  });

  test('an app that declares no codegen runs none', async (t) => {
    const root = appRepo(t);
    const run = await step(root, path.join(root, '.home'));
    assert.deepEqual(run.calls, []);
  });
});

test('the steps of one run share one list of the generated files, and the next run takes its own', (t) => {
  const root = appRepo(t);
  const session = () => createDiskSession({ root, tracked: trackedFiles(root), env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const one = session(), other = path.posix.join(path.posix.dirname(GENERATED), 'later.ts');
  assert.deepEqual(generatedFilesOf(one, root), [GENERATED]);
  fs.writeFileSync(path.join(root, other), 'export const later = 1;\n');
  assert.deepEqual(generatedFilesOf(one, root), [GENERATED]);
  assert.deepEqual(generatedFilesOf(session(), root), [GENERATED, other].sort());
});
