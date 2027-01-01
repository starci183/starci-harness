// The `test` family on a real Jest with the built preset: every spec runs on every run, and the coverage of the run is the one a plain run of Jest measures and the one the
// shards of CI come to. What the family makes of a run that goes wrong is proved with a double in test-family.spec.mts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createFakeSession } from './fake-session.mjs';
import { runTestFamily, runTestShard, writeLcov, type JudgeCoverage } from './test-family.mjs';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import { nodeApart } from '../test/fixtures/node-apart.mts';
import { jestApp, jestAppMissing } from '../test/helpers/jest-app.mts';

const SPECS = ['be/src/modules/domain/alpha/alpha.service.spec.ts', 'be/src/modules/domain/beta/beta.service.spec.ts', 'be/src/modules/domain/gamma/gamma.service.spec.ts', 'packages/sdk/src/pick.spec.ts'];

/** What an lcov says of each source: how many lines, functions and branches it has, how many were reached, and which lines. */
function totalsOf(file: string): Record<string, string> {
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split('end_of_record').filter((block) => block.includes('SF:')).map((block) => {
    const name = /SF:(.*)/u.exec(block)?.[1]?.trim().replaceAll('\\', '/') ?? '';
    const covered = [...block.matchAll(/^DA:(\d+),(\d+)/gmu)].filter(([, , hits]) => hits !== '0').map(([, line]) => line);
    return [name, [...['LF', 'LH', 'FNF', 'FNH', 'BRF', 'BRH'].map((tag) => `${tag}=${String(new RegExp(`^${tag}:(\\d+)`, 'mu').exec(block)?.[1])}`), ...covered].join(' ')];
  }));
}

/** The lcov of a plain run of Jest over the whole unit project, without the family. */
function plainRun(app: string): string {
  const outDir = path.join(app, 'plain');
  const run = spawnSync(process.execPath, [path.join(app, 'node_modules/jest/bin/jest.js'), '--selectProjects', 'unit', '--coverage', '--ci', '--runInBand', '--coverageThreshold={}', '--coverageDirectory', outDir], { cwd: path.join(app, 'be'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return path.join(outDir, 'lcov.info');
}

test('every spec runs on every run, and its coverage equals a plain run and the merged shards of CI, file by file and line by line', { skip: jestAppMissing }, async (t) => {
  const app = jestApp(t);
  const judged: string[] = [];
  const judge: JudgeCoverage = (lcov) => { judged.push(lcov); return { ok: true, findings: [] }; };
  const run = async (session = createFakeSession({ root: app })) => runTestFamily({ session, execute: nodeApart, judge, expected: SPECS.length });
  const session = createFakeSession({ root: app }), first = await run(session);
  const counts = session.events.flatMap((event) => (event.kind === 'tick' && event.done !== undefined ? [event.done] : []));
  assert.ok(counts.length > 1 && counts.at(-1) === SPECS.length && counts.every((done, at) => done > (counts[at - 1] ?? 0)), `each finished spec is counted as Jest says it: ${counts.join(' ')}`);
  assert.deepEqual([first.ok, first.failed, first.died, first.report.checked], [true, [], undefined, SPECS.length]);
  const lcov = first.lcov as string;
  assert.deepEqual([path.relative(app, lcov).split(path.sep).join('/'), judged], ['be/coverage/lcov.info', [lcov]]);
  const totals = totalsOf(lcov);
  assert.match(totals['src/modules/domain/alpha/alpha.service.ts'] ?? '', /^LF=(\d+) LH=\1 /u, 'the specs of two modules cover it together');
  assert.match(totals['src/modules/domain/gamma/gamma.service.ts'] ?? '', /FNF=2 FNH=1 /u, 'a method no spec calls');
  assert.ok('packages/sdk/src/pick.ts' in totals, 'a root package is named from the repository root');
  assert.deepEqual(totals, totalsOf(plainRun(app)));

  const inputs: string[] = [];
  for (const shard of [1, 2]) {
    assert.equal(await runTestShard(app, shard, 2, nativeTestNode), 0);
    const kept = path.join(app, `shard-${String(shard)}`);
    fs.cpSync(path.join(app, 'be/coverage/coverage-final.json'), path.join(kept, 'coverage-final.json'));
    inputs.push(kept);
  }
  assert.deepEqual(totals, totalsOf(writeLcov({ appRoot: app, coverage: inputs, outDir: path.join(app, 'merged') })));

  assert.equal((await run()).report.checked, SPECS.length, 'nothing was kept of the first run');
  fs.writeFileSync(path.join(app, SPECS[2] as string), 'test("id", () => expect(1).toBe(2));\n');
  const red = await run();
  assert.deepEqual([red.ok, red.failed, red.report.checked], [false, [SPECS[2]], SPECS.length]);
  assert.equal(judged.length, 2, 'the coverage of a red run is not judged');
});
