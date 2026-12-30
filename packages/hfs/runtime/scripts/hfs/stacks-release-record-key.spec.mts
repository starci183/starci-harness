// The record of a file's recurring work (unit:recurring-observations) is keyed by what its reader is handed of application-stacks.yaml: the manifest jobs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { withRuleMemo, type RuleMemo } from './rule-memo.mjs';
import { scheduleIssues } from './rules/stacks-release.mjs';

test('the record key moves with the manifest jobs and never with a memory figure', (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-record-key-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repoRoot, 'src'));
  fs.writeFileSync(path.join(repoRoot, 'src/a.ts'), 'export const a = 1\n');
  const keyOf = (doc: object): string[] => {
    const keys: string[] = [];
    const memo: RuleMemo = {
      files: () => [],
      keyed: (_root, _id, run) => run(),
      unit: (_root, _id, _file, extra, _empty, compute) => { keys.push(extra); return compute(); },
    };
    withRuleMemo(memo, () => scheduleIssues({ doc, repoRoot, files: ['src/a.ts'] }));
    return keys;
  };
  const jobs = { sweep: { cron: '0 * * * *' } };
  const measured = keyOf({ jobs, heavyMemoryMiB: { eslint: { be: { cache: 3100 } } } });
  assert.equal(measured.length, 1);
  assert.deepEqual(keyOf({ jobs, heavyMemoryMiB: { eslint: { be: { cache: 9000 } } } }), measured);
  assert.deepEqual(keyOf({ jobs }), measured);
  assert.notDeepEqual(keyOf({ jobs: { sweep: { cron: '5 * * * *' } } }), measured);
});
