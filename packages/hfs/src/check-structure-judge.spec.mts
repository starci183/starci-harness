// The rules of the structure step run in a process of their own (cache/structure-judge.mts): what they find, what they report and the records they write are those of the same rules
// in this process, the check's session stays the only one that decides and writes, and an error of the rules is the error of the step.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyseStructure, judgeStructure, HFS_FOLDER, SECRETS_FOLDER, type JudgeInput, type PassResult } from '../cache/hfs-family.mjs';
import { sideAnswers } from '../cache/side-analysis.mjs';
import { judgeStructureApart } from '../cache/structure-judge.mjs';
import { silentProgress } from '../cache/progress.mjs';
import { createDiskSession } from '../cache/session.mjs';
import type { CacheRecord, FamilyReport } from '../cache/types.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../sync/index.mjs';
import { analysisNode, appRepo, FILES, PORTABLE } from './check-cache-structure-support.mjs';

type Judge = (session: Parameters<typeof judgeStructure>[0], input: JudgeInput, analyses: Parameters<typeof judgeStructure>[2]) => Promise<PassResult>;

/** One structure pass over `root` with the rules judged by `judge`; what it answered, what it asked to be kept and what the flush wrote. */
async function passWith(root: string, judge: Judge, extra: Partial<JudgeInput> = {}): Promise<{ pass: PassResult; records: Record<string, readonly CacheRecord[]>; reports: readonly FamilyReport[] }> {
  const tracked = trackedFiles(root);
  const session = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const input: JudgeInput = { repoRoot: root, tracked, hfs: true, secrets: true, presets: bundledPresets(), harness: { version: '0.0.0' }, execute: analysisNode(), ...extra };
  const pass = await judge(session, input, await analyseStructure(session, input));
  const records = { [HFS_FOLDER]: session.records(HFS_FOLDER), [SECRETS_FOLDER]: session.records(SECRETS_FOLDER) };
  assert.deepEqual(session.flush().warnings, []);
  return { pass, records, reports: session.reports };
}

/** Plain data, as a record file or the printed result holds it, without the time a pass took. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** An app with a finding of the rules, one of the machine and a secret. */
const FAULTY = {
  ...FILES,
  'fe/src/action.ts': "'use server';\n\nexport const act = async (): Promise<null> => null;\n",
  'be/.env.production': 'DATABASE_PASSWORD=hunter2hunter2\n',
};

test('the rules judged apart answer, report and record what they do in this process, on an empty cache and on a filled one', async (t) => {
  const [here, apart] = [appRepo(t, FAULTY), appRepo(t, FAULTY)];
  for (const round of ['no cache', 'cache held']) {
    const one = await passWith(here, judgeStructure);
    const other = await passWith(apart, judgeStructureApart);
    // The two apps differ in the name of their folder alone, which a path and the README rule name.
    const asHere = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replaceAll(path.basename(apart), path.basename(here)));
    assert.ok(one.pass.result.findings.length > 0, `${round}: the fixture has findings`);
    assert.deepEqual(asHere(other.pass), plain(one.pass), `${round}: the same answer, its findings in the same order`);
    assert.deepEqual(asHere(other.records), plain(one.records), `${round}: the same records`);
    assert.deepEqual(asHere(other.reports), plain(one.reports), `${round}: the same reports`);
  }
});

test('what lint reports itself is left out of the answer of the child too, and stays in the record', async (t) => {
  const root = appRepo(t, FAULTY);
  const all = await passWith(root, judgeStructureApart);
  const pinned = (pass: PassResult): number => pass.result.findings.filter((finding) => finding.code === 'FE_SERVER_ACTION_FORBIDDEN' && finding.path === 'fe/src/action.ts').length;
  assert.equal(pinned(all.pass), 1, 'the machine has a finding lint reports too');
  const nativeLint = new Map([['fe', new Set(['src/action.ts'])]]);
  const [apart, here] = [await passWith(root, judgeStructureApart, { nativeLint }), await passWith(root, judgeStructure, { nativeLint })];
  assert.deepEqual(plain(apart.pass.result.findings), plain(here.pass.result.findings));
  assert.equal(pinned(apart.pass), 0, 'lint reports it');
  assert.deepEqual(plain(apart.records[HFS_FOLDER]?.filter((record) => record.step === 'machine')), plain(all.records[HFS_FOLDER]?.filter((record) => record.step === 'machine')));
});

test('the child is one tsc of the pool that reads its job from disk; one that did not end leaves no verdict and no record', async (t) => {
  const root = appRepo(t);
  const asked: HeavyNodeRequest[] = [];
  const execute = (fail: boolean) => async (request: HeavyNodeRequest) => {
    if (!request.label.endsWith('rules')) return analysisNode()(request);
    asked.push(request);
    return fail ? { status: 134, signal: null, stdout: '', stderr: 'JavaScript heap out of memory\n' } : analysisNode()(request);
  };
  await passWith(root, judgeStructureApart, { execute: execute(false) });
  assert.deepEqual(asked.map(({ kind, cacheMode, label, cwd, args }) => [kind, cacheMode, label, cwd, path.basename(args[0] ?? ''), args.length]), [['tsc', 'no-cache', 'app check hfs rules', root, 'structure-judge-worker.mjs', 2]]);
  assert.ok(!fs.existsSync(path.dirname(asked[0]?.args[1] ?? '')), 'its job is gone afterwards');
  await assert.rejects(passWith(root, judgeStructureApart, { execute: execute(true) }), (error: NodeJS.ErrnoException) => error.code === 'HFS_NODE_INCOMPLETE' && /exit 134.*heap out of memory/su.test(error.message));
});

test('an error the rules throw in the child is the error of the step', async (t) => {
  const root = appRepo(t);
  const analysed = (judge: Judge): Judge => (session, input, analyses) => judge(session, input, { ...analyses, answers: sideAnswers([['machine be', { error: 'the machine broke' }]]) });
  const thrown = async (judge: Judge): Promise<string> => passWith(root, analysed(judge)).then(() => 'none', (error: Error) => error.message);
  const here = await thrown(judgeStructure);
  assert.notEqual(here, 'none');
  assert.equal(await thrown(judgeStructureApart), here);
});

