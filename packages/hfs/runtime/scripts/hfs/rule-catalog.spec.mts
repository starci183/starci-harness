import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRuleCatalog } from './rule-catalog.mjs';

const row = (id: string, code: string) => ({ id, topic: 'repo', law: 'One sentence.', codes: [code] });
const load = (...rows: unknown[]) => loadRuleCatalog({ text: JSON.stringify(rows) });

test('a rule is found by its name and by its code', () => {
  const catalog = load(row('a-rule', 'A_CODE'), row('b-rule', 'B_CODE'));
  assert.equal(catalog.rule('a-rule')?.topic, 'repo');
  assert.equal(catalog.byCode('B_CODE')?.id, 'b-rule');
  assert.equal(catalog.byCode('C_CODE'), null);
});

test('a catalog that breaks its shape is refused whole', () => {
  assert.throws(() => load(row('R999', 'A_CODE')), /kebab-case/u);
  assert.throws(() => load(row('a-rule', 'A_CODE'), row('b-rule', 'A_CODE')), /already owns/u);
  assert.throws(() => load({ ...row('a-rule', 'A_CODE'), covers: 'x' }), /unknown key covers/u);
  assert.throws(() => load({ ...row('a-rule', 'A_CODE'), codes: [] }), /non-empty list/u);
});
