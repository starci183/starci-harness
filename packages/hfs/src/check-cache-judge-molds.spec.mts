// contexts/lane/cache/invalidated-by.yaml: a changed mold judges again no file of the content rules, whose judge never calls a mold.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fileRuleJudge } from '../cache/judge-digest.mjs';

const HFS = fileURLToPath(new URL('..', import.meta.url));

test('the judge of the content rules moves with a rule it calls and not with a mold', (t) => {
  // inside the package, so its dependencies resolve, under the folder no run counts as content of the package
  const scratch = path.join(HFS, '.runtime');
  fs.mkdirSync(scratch, { recursive: true });
  const copy = fs.mkdtempSync(path.join(scratch, 'judge-copy-'));
  t.after(() => fs.rmSync(copy, { recursive: true, force: true }));
  for (const name of fs.readdirSync(HFS)) if (!name.startsWith('.') && name !== 'node_modules' && name !== 'src') fs.cpSync(path.join(HFS, name), path.join(copy, name), { recursive: true });
  const judge = (): string => {
    const found = fileRuleJudge(HFS, pathToFileURL(path.join(copy, 'runtime/scripts/hfs/check-structure.mjs')));
    assert.ok(found !== null, 'the judge is read');
    return found.code;
  };
  const change = (module: string): void => fs.appendFileSync(path.join(copy, 'runtime/scripts/hfs', module), '\nexport const changed = 1;\n');
  const before = judge();
  change('architecture/job-shape.mjs');
  assert.equal(judge(), before, 'a changed mold');
  change('rules/bypass-markers.mjs');
  assert.notEqual(judge(), before, 'a changed content rule');
});
