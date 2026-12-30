import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { loadRuleCatalog } from '../runtime/scripts/hfs/rule-catalog.mjs';
import { masterPlanProblems, MASTER_PLAN_LAYERS, MASTER_PLAN_SCHEMA } from '../runtime/scripts/hfs/rules/master-plan.mjs';

test('the catalog orders unique truth names and refuses numeric ids', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../runtime/knowledge/hfs/rules.json', import.meta.url), 'utf8'));
  const load = (...names: string[]) => loadRuleCatalog({ text: JSON.stringify({ ...data, rules: names.map((id, index) => ({ ...data.rules[index], id })) }) });
  assert.equal(load('a-rule', 'b-rule').rule('a-rule')?.id, 'a-rule');
  assert.throws(() => load('b-rule', 'a-rule'), /out of order/);
  assert.throws(() => load('a-rule', 'a-rule'), /out of order/);
  assert.throws(() => load('R999'), /id must be/);
  const rules = loadRuleCatalog().rules;
  assert.deepEqual(rules.map(({ id }) => id), rules.map(({ id }) => id).sort());
  assert.equal(loadRuleCatalog().byCode('HFS_CI_LINT_GATE_MISSING')?.id, 'ci-lint-gate-missing');
});

test('Master Plan enforcement names a catalog rule or review', () => {
  const check = (enforcedBy: string[]) => masterPlanProblems(JSON.stringify({
    schema: MASTER_PLAN_SCHEMA,
    layers: MASTER_PLAN_LAYERS.map((id, index) => ({ id, decisions: [], reason: '', rules: index ? [] : [{ id: 'entry', kind: 'always', text: 'Run lint', enforcedBy }] })),
  }));
  assert.deepEqual(check(['review', 'ci-lint-gate-missing']), { problems: [], hfsRules: ['ci-lint-gate-missing'] });
  for (const name of ['R999', 'missing-rule']) assert.match(check([name]).problems.join(' '), /enforcedBy/);
});
