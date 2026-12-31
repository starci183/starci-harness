// The child of the rules of the structure step (cache/structure-judge.mts): it is one tsc of the pool, the check's session stays the only one that decides and writes, and only a
// changed input puts one of its analyses back to work.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { judgeStructureApart, type StructureJob } from './structure-judge.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { appRepo, FILES } from '../test/helpers/check-cache-structure-support.mjs';
import { passWith } from '../test/helpers/structure-rest-judge.mjs';
import { analysisNodeParallel } from '../test/helpers/structure-rest-node.mjs';

test('the child is one tsc of the pool that reads its job from disk; one that did not end leaves no verdict and no record', async (t) => {
  const root = appRepo(t);
  const asked: HeavyNodeRequest[] = [];
  const execute = (fail: boolean) => async (request: HeavyNodeRequest) => {
    if (!request.label.endsWith('rules')) return analysisNodeParallel()(request);
    asked.push(request);
    return fail ? { status: 134, signal: null, stdout: '', stderr: 'JavaScript heap out of memory\n' } : analysisNodeParallel()(request);
  };
  await passWith(root, judgeStructureApart, { execute: execute(false) });
  assert.deepEqual(asked.map(({ kind, cacheMode, label, cwd, args }) => [kind, cacheMode, label, cwd, path.basename(args[0] ?? ''), args.length]), [['tsc', 'no-cache', 'app check hfs rules', root, 'structure-judge-worker.mjs', 2]]);
  assert.ok(!fs.existsSync(path.dirname(asked[0]?.args[1] ?? '')), 'its job is gone afterwards');
  await assert.rejects(passWith(root, judgeStructureApart, { execute: execute(true) }), (error: NodeJS.ErrnoException) => error.code === 'HFS_NODE_INCOMPLETE' && /exit 134.*heap out of memory/su.test(error.message));
});

test('the child is handed what judges its rules and which analyses their records answer, and only a changed input puts one back to work', async (t) => {
  const root = appRepo(t, { ...FILES, 'package.json': '{"name":"demo"}\n' });
  const round = async (): Promise<{ held: readonly string[]; judge: string; judged: number; ran: string[] }> => {
    let job: StructureJob | undefined;
    const ran: string[] = [];
    await passWith(root, judgeStructureApart, { execute: async (request) => {
      if (request.label.endsWith('rules')) job = JSON.parse(fs.readFileSync(request.args[1] ?? '', 'utf8')) as StructureJob; else ran.push(request.label.replace('app check hfs ', ''));
      return analysisNodeParallel()(request);
    } });
    assert.ok(job !== undefined);
    return { held: job.analyses.held, judge: job.rules.judge, judged: job.rules.fileJudges?.length ?? 0, ran: ran.filter((label) => /^(?:machine|unused-symbol) /u.test(label)).sort() };
  };
  const ALL = ['machine be', 'machine fe', 'unused-symbol be', 'unused-symbol fe'];
  const first = await round();
  assert.deepEqual([first.held, first.ran], [[], ALL]);
  assert.ok(first.judged > 0, 'each file rule has its digest');
  const second = await round();
  assert.deepEqual([[...second.held].sort(), second.ran, second.judge], [ALL, [], first.judge]);
  const source = Object.keys(FILES).find((file) => /^be\/src\/.*\.ts$/u.test(file)) ?? '';
  fs.appendFileSync(path.join(root, source), 'export const later = 1;\n');
  const third = await round();
  assert.deepEqual([[...third.held].sort(), third.ran], [ALL.filter((name) => name.endsWith(' fe')), ALL.filter((name) => name.endsWith(' be'))]);
});
